"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Report as R } from "@/lib/engine/types";
import sample from "@/lib/sample.json";
import { Report } from "./Report";
import { RunwayTag } from "./RunwayTag";
import { Button, fmtDate, SEV_COLOR } from "./ui";

type Stage = { name: string; done: boolean };
type Auth = { enabled: boolean; user: { login: string; avatar: string } | null; repos: { name: string; private: boolean; homepage: string | null }[] };
type State =
  | { kind: "idle"; error?: string }
  | { kind: "scanning"; stages: Stage[]; label: string }
  | { kind: "report"; report: R; passport: string | null };

const SAMPLE = sample as unknown as R;
/** The bundled example was recorded locally; point its watch workflow at whichever server is showing it. */
const sampleHere = () => JSON.parse(JSON.stringify(sample).replaceAll("http://localhost:3210", location.origin)) as R;

const QUESTIONS: [string, string][] = [
  ["Is it up, and do the journeys that matter still work?", "Live requests to your homepage, your own journeys, and every route your code declares"],
  ["What is it actually made of?", "Your repository's manifests, lockfiles, config and source"],
  ["What expires, and on which date?", "The TLS handshake, the domain registry (RDAP) and endoflife.date"],
  ["Is any key exposed?", "Your source files, committed env files, and the JavaScript your site sends to every visitor"],
  ["Which packages have known holes?", "Exact installed versions checked against the OSV vulnerability database"],
  ["Is production running the code you think it is?", "Routes in the main branch compared with what the live site answers"],
  ["Could someone else recover it?", "Documented settings, database migrations, lockfile, pinned runtime, tests and CI"],
];

function Wordmark() {
  return (
    <span className="wide inline-flex items-center gap-2 text-lg font-extrabold tracking-tight">
      <span className="tag-shape inline-block h-5 w-3.5 bg-tag" aria-hidden />
      Post Deployed
    </span>
  );
}

export function App() {
  const [state, setState] = useState<State>({ kind: "idle" });
  const [repo, setRepo] = useState("");
  const [url, setUrl] = useState("");
  const [journey, setJourney] = useState({ path: "", expect: "" });
  const [showJourney, setShowJourney] = useState(false);
  const [auth, setAuth] = useState<Auth>({ enabled: false, user: null, repos: [] });

  useEffect(() => {
    fetch("/api/auth/me?repos=1")
      .then((r) => r.json())
      .then(setAuth)
      .catch(() => {});
  }, []);

  const signOut = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setAuth((a) => ({ ...a, user: null, repos: [] }));
  };

  const pickRepo = (value: string) => {
    setRepo(value);
    const hit = auth.repos.find((r) => r.name === value);
    if (hit?.homepage && !url) setUrl(hit.homepage);
  };
  const started = useRef(false);

  async function run(r: string, u: string, j = journey) {
    if (!r.trim() && !u.trim()) {
      setState({ kind: "idle", error: "Add a GitHub repository, a live URL, or both." });
      return;
    }
    const label = r.trim() || u.trim();
    setState({ kind: "scanning", stages: [], label });
    const params = new URLSearchParams();
    if (r.trim()) params.set("repo", r.trim());
    if (u.trim()) params.set("url", u.trim());
    history.replaceState(null, "", `?${params}`);
    window.scrollTo({ top: 0 });

    try {
      const res = await fetch("/api/scan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          repo: r,
          url: u,
          journeys: j.path.trim() ? [{ name: j.expect ? `${j.path} shows "${j.expect}"` : `${j.path} loads`, path: j.path.trim().startsWith("/") ? j.path.trim() : `/${j.path.trim()}`, expect: j.expect.trim() || undefined }] : [],
        }),
      });
      const reader = res.body!.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        for (const line of lines) {
          if (!line) continue;
          const msg = JSON.parse(line);
          if (msg.stage)
            setState((s) => {
              if (s.kind !== "scanning") return s;
              const stages = s.stages.some((x) => x.name === msg.stage)
                ? s.stages.map((x) => (x.name === msg.stage ? { ...x, done: msg.state === "done" } : x))
                : [...s.stages, { name: msg.stage, done: msg.state === "done" }];
              return { ...s, stages };
            });
          else if (msg.report) setState({ kind: "report", report: msg.report, passport: msg.passport });
          else if (msg.error) setState({ kind: "idle", error: msg.error });
        }
      }
    } catch {
      setState({ kind: "idle", error: "The scan could not reach the server. Check your connection and try again." });
    }
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const q = new URLSearchParams(location.search);
    const r = q.get("repo") ?? "";
    const u = q.get("url") ?? "";
    if (r || u) {
      setRepo(r);
      setUrl(u);
      run(r, u, { path: "", expect: "" });
    }
    // run is stable enough for a one-time start
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const reset = () => {
    history.replaceState(null, "", "/");
    setState({ kind: "idle" });
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(repo, url);
  };

  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex max-w-[1280px] items-center justify-between px-5 py-5 sm:px-8">
        <button onClick={reset} aria-label="Post Deployed home">
          <Wordmark />
        </button>
        <nav className="flex gap-5 text-sm">
          <button className="hover:underline" onClick={() => setState({ kind: "report", report: sampleHere(), passport: null })}>
            Example report
          </button>
          <a className="hidden hover:underline sm:inline" href="/#keep-watching" onClick={() => state.kind !== "idle" && reset()}>
            Keep watching
          </a>
          {auth.user ? (
            <span className="flex items-center gap-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={auth.user.avatar} alt="" className="size-5 rounded-full" />
              <span className="hidden sm:inline">{auth.user.login}</span>
              <button className="text-muted hover:underline" onClick={signOut}>
                Sign out
              </button>
            </span>
          ) : (
            auth.enabled && (
              <a className="font-semibold hover:underline" href="/api/auth/github">
                Sign in with GitHub
              </a>
            )
          )}
        </nav>
      </header>

      {state.kind === "report" && <Report report={state.report} passport={state.passport} onReset={reset} signedIn={auth.enabled ? !!auth.user : null} />}

      {state.kind === "scanning" && (
        <main className="mx-auto max-w-[1280px] px-5 pt-10 pb-24 sm:px-8">
          <p className="text-sm text-muted">Scanning</p>
          <h1 className="wide mt-1 text-3xl font-bold break-all sm:text-5xl">{state.label}</h1>
          <ul className="mt-10 max-w-xl border-t border-ink">
            {state.stages.map((s) => (
              <li key={s.name} className="flex items-center gap-3 border-b border-rule py-3">
                <span className={`size-2.5 rounded-full ${s.done ? "bg-pass" : "pulse-dot bg-tag-deep"}`} aria-hidden />
                <span className={s.done ? "text-muted" : "font-semibold"}>{s.name}</span>
                <span className="ml-auto text-xs text-muted">{s.done ? "done" : "running"}</span>
              </li>
            ))}
            {!state.stages.length && <li className="pulse-dot border-b border-rule py-3 text-muted">Connecting</li>}
          </ul>
          <p className="mt-6 max-w-xl text-sm text-muted">Every check talks to the real source: GitHub, your live site, the domain registry, OSV and endoflife.date. Most scans finish in under 30 seconds.</p>
        </main>
      )}

      {state.kind === "idle" && (
        <main>
          <section className="mx-auto grid max-w-[1280px] gap-14 px-5 pt-10 pb-20 sm:px-8 lg:grid-cols-[1fr_380px] lg:pt-16">
            <div>
              <h1 className="wide max-w-[16ch] text-[2.6rem] leading-[1.02] font-extrabold sm:text-[4.2rem]">You shipped it. Now it&apos;s quietly decaying.</h1>
              <p className="mt-6 max-w-[58ch] text-lg leading-relaxed">
                Certificates lapse. Runtimes reach end of life. Keys slip into the browser. The live site drifts from the code. Post Deployed reads your repository and your
                live site, shows what is failing now and what breaks next, on which date, and hands you the fixes as patches.
              </p>

              <form onSubmit={submit} className="mt-10 max-w-[640px] border border-ink bg-sheet p-5 sm:p-6">
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block">
                    <span className="text-sm font-semibold">GitHub repository</span>
                    <input
                      value={repo}
                      onChange={(e) => pickRepo(e.target.value)}
                      placeholder={auth.user ? "Pick or type owner/name" : "owner/name"}
                      list="my-repos"
                      autoComplete="off"
                      spellCheck={false}
                      className="mt-1 w-full rounded-[3px] border border-rule bg-fog/40 px-3 py-2.5 font-mono text-sm outline-none focus:border-ink"
                    />
                  </label>
                  <label className="block">
                    <span className="text-sm font-semibold">Live URL</span>
                    <input
                      value={url}
                      onChange={(e) => setUrl(e.target.value)}
                      placeholder="myapp.vercel.app"
                      autoComplete="off"
                      spellCheck={false}
                      inputMode="url"
                      className="mt-1 w-full rounded-[3px] border border-rule bg-fog/40 px-3 py-2.5 font-mono text-sm outline-none focus:border-ink"
                    />
                  </label>
                </div>
                {showJourney ? (
                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <label className="block">
                      <span className="text-sm font-semibold">A page that must work</span>
                      <input
                        value={journey.path}
                        onChange={(e) => setJourney({ ...journey, path: e.target.value })}
                        placeholder="/pricing"
                        className="mt-1 w-full rounded-[3px] border border-rule bg-fog/40 px-3 py-2.5 font-mono text-sm outline-none focus:border-ink"
                      />
                    </label>
                    <label className="block">
                      <span className="text-sm font-semibold">Must show this text</span>
                      <input
                        value={journey.expect}
                        onChange={(e) => setJourney({ ...journey, expect: e.target.value })}
                        placeholder="Pro plan"
                        className="mt-1 w-full rounded-[3px] border border-rule bg-fog/40 px-3 py-2.5 text-sm outline-none focus:border-ink"
                      />
                    </label>
                  </div>
                ) : (
                  <button type="button" onClick={() => setShowJourney(true)} className="mt-3 text-sm underline decoration-rule underline-offset-4 hover:decoration-ink">
                    Add a journey that must keep working
                  </button>
                )}
                <div className="mt-5 flex flex-wrap items-center gap-4">
                  <Button variant="solid" type="submit">
                    Scan my app
                  </Button>
                  <span className="text-sm text-muted">
                    {auth.user
                      ? `Signed in as ${auth.user.login}: your private repositories work too.`
                      : auth.enabled
                        ? "Public repositories need no sign-up. Sign in with GitHub for private ones."
                        : "Public repositories, no sign-up."}{" "}
                    Leave the URL empty to use the repo's homepage.
                  </span>
                  <datalist id="my-repos">
                    {auth.repos.map((r) => (
                      <option key={r.name} value={r.name}>
                        {r.private ? "private" : "public"}
                      </option>
                    ))}
                  </datalist>
                </div>
                {state.error && (
                  <p role="alert" className="mt-4 border-l-2 border-critical pl-3 text-sm text-critical">
                    {state.error}
                  </p>
                )}
              </form>
              <p className="mt-4 text-sm text-muted">
                Try{" "}
                <button className="font-mono text-ink underline decoration-rule underline-offset-4 hover:decoration-ink" onClick={() => { setRepo("shadcn-ui/taxonomy"); setUrl(""); run("shadcn-ui/taxonomy", ""); }}>
                  shadcn-ui/taxonomy
                </button>{" "}
                or{" "}
                <button className="font-mono text-ink underline decoration-rule underline-offset-4 hover:decoration-ink" onClick={() => { setRepo("vercel/commerce"); setUrl("demo.vercel.store"); run("vercel/commerce", "demo.vercel.store"); }}>
                  vercel/commerce
                </button>
                .
              </p>
            </div>

            <aside className="lg:pt-2">
              <div className="flex justify-center lg:justify-start">
                <RunwayTag runway={SAMPLE.runway} />
              </div>
              <ol className="mt-8 border-t border-ink text-sm">
                {SAMPLE.timeline.slice(0, 3).map((e) => (
                  <li key={e.findingId} className="flex gap-3 border-b border-rule py-2">
                    <span className="wide w-14 shrink-0 font-bold tabular-nums" style={{ color: SEV_COLOR[e.severity] }}>
                      {e.days}d
                    </span>
                    <span>{e.title.replace(/ in \d+ days$/, "")}</span>
                  </li>
                ))}
              </ol>
              <p className="mt-3 text-xs text-muted">
                From a real scan of {SAMPLE.input.repo} on {fmtDate(SAMPLE.scannedAt)}.{" "}
                <button className="underline underline-offset-2" onClick={() => setState({ kind: "report", report: sampleHere(), passport: null })}>
                  Open the full report
                </button>
              </p>
            </aside>
          </section>

          <section className="border-t border-ink bg-sheet">
            <div className="mx-auto max-w-[1280px] px-5 py-16 sm:px-8">
              <h2 className="wide max-w-[24ch] text-3xl font-bold">Seven questions every deployed app has to answer</h2>
              <p className="mt-3 max-w-[60ch] text-muted">Each answer comes from a source you can check. When a source can&apos;t be reached, the report says so instead of guessing.</p>
              <dl className="mt-10 border-t border-rule">
                {QUESTIONS.map(([q, a]) => (
                  <div key={q} className="grid gap-1 border-b border-rule py-4 md:grid-cols-[1fr_1fr] md:gap-8">
                    <dt className="text-lg font-semibold">{q}</dt>
                    <dd className="text-muted">{a}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </section>

          <section className="mx-auto grid max-w-[1280px] gap-12 px-5 py-16 sm:px-8 lg:grid-cols-2">
            <div>
              <h2 className="wide text-3xl font-bold">Why another tool?</h2>
              <p className="mt-4 max-w-[58ch] leading-relaxed">
                Uptime checkers, error trackers and vulnerability scanners each watch one layer, and each assumes someone on the team knows how the layers fit. An app
                built in an afternoon with an AI coding tool usually has no such person.
              </p>
              <p className="mt-4 max-w-[58ch] leading-relaxed">
                Post Deployed starts from the app itself. It maps what the app is made of, so a vulnerable payments library is filed under payments and the checkout
                routes it puts at risk. It puts dates on decay instead of scores. It writes the handover runbook nobody wrote, and it proves its claims with evidence and
                a signed passport.
              </p>
            </div>
            <div id="keep-watching" className="scroll-mt-6">
              <h2 className="wide text-3xl font-bold">Keep watching, for free</h2>
              <p className="mt-4 max-w-[58ch] leading-relaxed">
                Every report includes a GitHub Actions workflow. Commit it once and your own CI re-runs the scan every morning. The run fails, and GitHub emails you, when
                something breaks or a dated failure is two weeks out. No account, no agent on your servers.
              </p>
              <pre className="mt-5 overflow-x-auto bg-ink p-4 font-mono text-[0.78rem] leading-relaxed text-[#d8dcd3]">{`on:
  schedule:
    - cron: "30 3 * * *"
jobs:
  survival-check:
    runs-on: ubuntu-latest
    steps:
      - run: curl --fail-with-body \\
          "$POST_DEPLOYED/api/check?repo=you/app&fail=high"`}</pre>
            </div>
          </section>

          <footer className="border-t border-ink">
            <div className="mx-auto flex max-w-[1280px] flex-wrap justify-between gap-4 px-5 py-8 text-sm text-muted sm:px-8">
              <Wordmark />
              <p>Every claim links to its evidence. Nothing is estimated without saying so.</p>
            </div>
          </footer>
        </main>
      )}
    </div>
  );
}
