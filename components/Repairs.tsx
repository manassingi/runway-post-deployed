"use client";

import { useEffect, useState } from "react";
import type { Report } from "@/lib/engine/types";
import { Button, CopyButton, download } from "./ui";
import { VerifyPanel } from "./VerifyPanel";

function Diff({ text }: { text: string }) {
  return (
    <pre className="max-h-[440px] overflow-auto bg-ink py-3 font-mono text-[0.78rem] leading-relaxed text-[#d8dcd3]">
      {text.split("\n").map((l, i) => {
        const head = /^(diff --git|---|\+\+\+|new file mode)/.test(l);
        const color = head ? "text-[#8b938c]" : l.startsWith("@@") ? "text-tag" : l.startsWith("+") ? "text-[#8fd9a8] bg-[#23704a33]" : l.startsWith("-") ? "text-[#ff9d8f] bg-[#b4231a33]" : "";
        return (
          <span key={i} className={`block px-4 whitespace-pre ${color}`}>
            {l || " "}
          </span>
        );
      })}
    </pre>
  );
}

type PrState = { busy?: boolean; url?: string; number?: number; error?: string };

export function Repairs({ report, active, setActive, signedIn }: { report: Report; active: string | null; setActive: (id: string) => void; signedIn: boolean | null }) {
  const [prs, setPrs] = useState<Record<string, PrState>>({});
  const ids = report.repairs.map((r) => r.id).join(",");
  useEffect(() => {
    if (!signedIn || !report.input.repo || !ids) return;
    fetch(`/api/pr?repo=${encodeURIComponent(report.input.repo)}&ids=${encodeURIComponent(ids)}`)
      .then((r) => r.json())
      .then((found: Record<string, { url: string; number: number }>) => setPrs((p) => ({ ...found, ...p })))
      .catch(() => {});
  }, [signedIn, report.input.repo, ids]);
  const repairs = report.repairs;
  if (!repairs.length)
    return <p className="text-muted">No file-level fixes apply. Connect a repository to get patches.</p>;
  const current = repairs.find((r) => r.id === active) ?? repairs[0];
  const all = repairs.map((r) => r.diff).join("");
  const name = (report.input.repo ?? "app").replace("/", "-");
  const pr = prs[current.id] ?? {};

  async function openPr() {
    setPrs((p) => ({ ...p, [current.id]: { busy: true } }));
    const evidence = report.findings
      .filter((f) => current.findingIds.includes(f.id))
      .map((f) => `${f.title} (${f.evidence[0]?.source ?? "scan"})`);
    const res = await fetch("/api/pr", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ repo: report.input.repo, repair: current, evidence }),
    });
    const data = await res.json().catch(() => ({ error: "No answer from the server." }));
    setPrs((p) => ({ ...p, [current.id]: res.ok ? { url: data.url, number: data.number } : { error: data.error } }));
  }

  return (
    <div>
      <div className="grid gap-6 lg:grid-cols-[300px_1fr]">
        <ol className="border-y border-rule">
          {repairs.map((r) => (
            <li key={r.id} className="border-b border-rule last:border-b-0">
              <button
                onClick={() => setActive(r.id)}
                className={`w-full px-3 py-3 text-left ${r.id === current.id ? "bg-sheet shadow-[inset_3px_0_0_var(--color-tag)]" : "hover:bg-sheet/60"}`}
                aria-current={r.id === current.id}
              >
                <span className="block font-semibold leading-snug">{r.title}</span>
                <span className="mt-0.5 block font-mono text-[0.75rem] text-muted">
                  {r.isNew ? "new " : ""}
                  {r.file}
                </span>
              </button>
            </li>
          ))}
        </ol>
        <div id="repair-view" className="min-w-0 scroll-mt-24">
          <p className="max-w-[72ch] text-sm">{current.rationale}</p>
          <div className="mt-3 mb-3 flex flex-wrap items-center gap-2">
            {pr.url ? (
              <Button variant="tag" href={pr.url}>
                Pull request #{pr.number} open
              </Button>
            ) : signedIn ? (
              <Button variant="solid" onClick={openPr} disabled={pr.busy}>
                {pr.busy ? "Opening pull request" : "Open pull request"}
              </Button>
            ) : signedIn === false ? (
              <a className="rounded-[3px] border border-ink px-3.5 py-2 text-sm font-semibold hover:bg-ink hover:text-sheet" href="/api/auth/github">
                Sign in to open a pull request
              </a>
            ) : null}
            <CopyButton text={current.diff} label="Copy this patch" />
            {current.githubUrl && <Button href={current.githubUrl}>Create this file on GitHub</Button>}
            {!current.isNew && report.dna && (
              <Button href={`${report.dna.repo.url}/edit/${report.dna.repo.branch}/${current.file}`}>Edit on GitHub</Button>
            )}
          </div>
          {pr.error && <p role="alert" className="mb-3 border-l-2 border-critical pl-3 text-sm text-critical">{pr.error}</p>}
          {pr.number && report.input.repo && <VerifyPanel repo={report.input.repo} number={pr.number} spec={current.verify ?? { paths: ["/"] }} />}
          <Diff text={current.diff} />
        </div>
      </div>
      <div className="mt-6 flex flex-wrap items-center gap-3 border border-rule bg-sheet p-4">
        <Button variant="solid" onClick={() => download(`${name}-post-deployed.patch`, all, "text/x-diff")}>
          Download all {repairs.length} as one patch
        </Button>
        <span className="text-sm text-muted">
          Then, in your repository: <code className="font-mono text-ink">git apply {name}-post-deployed.patch</code>. Every patch is a proposal; nothing is changed until you apply it.
        </span>
      </div>
    </div>
  );
}
