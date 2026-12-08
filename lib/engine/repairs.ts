import { unifiedDiff } from "./diff";
import type { RepoSnapshot } from "./github";
import type { Dna, Finding, Repair, Vitals } from "./types";

const HEADER_VALUES: Record<string, string> = {
  "strict-transport-security": "max-age=31536000",
  "content-security-policy": "frame-ancestors 'self'; base-uri 'self'; object-src 'none'; upgrade-insecure-requests",
  "x-content-type-options": "nosniff",
  "x-frame-options": "SAMEORIGIN",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
};

const title = (h: string) => h.replace(/(^|-)\w/g, (s) => s.toUpperCase());

export async function buildRepairs(
  snap: RepoSnapshot,
  dna: Dna,
  vitals: Vitals | null,
  findings: Finding[],
  nodeLts: string | null,
  watchOrigin: string,
  liveUrl: string | null,
): Promise<Repair[]> {
  const repairs: Repair[] = [];
  // Smoke paths for the preview: the homepage and a few static pages the code declares.
  const smoke = ["/", ...dna.routes.filter((r) => r.kind === "page" && !r.path.includes("[") && r.path !== "/" && !/^\/(404|500)$/.test(r.path) && !/\.[a-z0-9]+$/i.test(r.path)).slice(0, 3).map((r) => r.path)];
  const add = (r: Omit<Repair, "diff" | "isNew" | "githubUrl" | "verify"> & { verify?: Repair["verify"] }, before: string | null) => {
    if (before !== null && before === r.content) return;
    repairs.push({
      verify: { paths: smoke },
      ...r,
      isNew: before === null,
      diff: unifiedDiff(r.file, before, r.content),
      githubUrl:
        before === null && r.content.length < 6000
          ? `https://github.com/${dna.repo.owner}/${dna.repo.name}/new/${dna.repo.branch}?filename=${encodeURIComponent(r.file)}&value=${encodeURIComponent(r.content)}`
          : undefined,
    });
    for (const f of findings) if (r.findingIds.includes(f.id)) (f.repairIds ??= []).push(r.id);
  };

  // 1. Upgrade vulnerable packages to their first fixed release, keeping the range style.
  const byManifest = new Map<string, Finding[]>();
  for (const f of findings)
    if (f.meta?.fixedIn && f.meta.manifest?.endsWith("package.json"))
      byManifest.set(f.meta.manifest, [...(byManifest.get(f.meta.manifest) ?? []), f]);
  const eolNode = findings.find((f) => f.id === "eol:nodejs");
  for (const [manifest, fs] of byManifest) {
    const before = await snap.read(manifest);
    if (!before) continue;
    let after = before;
    const bumped: string[] = [];
    for (const f of fs) {
      const name = f.meta!.package.replace(/[/@.]/g, (c) => `\\${c}`);
      const re = new RegExp(`("${name}"\\s*:\\s*")([\\^~]?)[^"]+(")`);
      if (re.test(after)) {
        after = after.replace(re, `$1$2${f.meta!.fixedIn}$3`);
        bumped.push(`${f.meta!.package} → ${f.meta!.fixedIn}`);
      }
    }
    const touchesEngines = eolNode && dna.nodeVersion?.source.startsWith(manifest) && nodeLts;
    if (touchesEngines) after = after.replace(/("node"\s*:\s*")[^"]+(")/, `$1>=${nodeLts}$2`);
    add(
      {
        id: `repair:deps:${manifest}`,
        title: `Upgrade ${bumped.length} vulnerable ${bumped.length === 1 ? "package" : "packages"}${touchesEngines ? " and the Node.js engine" : ""}`,
        file: manifest,
        content: after,
        rationale: `Moves each package to the first release that fixes its published vulnerabilities: ${bumped.join(", ")}. Run your install command afterwards so the lockfile follows, then run the app once before deploying.`,
        findingIds: [...fs.map((f) => f.id), ...(touchesEngines ? [eolNode.id] : [])],
      },
      before,
    );
  }

  // 2. Pin a supported Node.js release.
  const nodeFinding = eolNode ?? findings.find((f) => f.id === "handover:runtime");
  if (nodeFinding && nodeLts && !dna.nodeVersion?.source.includes("engines")) {
    const file = dna.nodeVersion?.source === ".node-version" ? ".node-version" : ".nvmrc";
    const before = snap.paths.includes(file) ? await snap.read(file) : null;
    add(
      {
        id: "repair:runtime",
        title: `Pin Node.js ${nodeLts}`,
        file,
        content: `${nodeLts}\n`,
        rationale: `Node.js ${nodeLts} is a long-term-support release with more than a year of security fixes left. Most hosts, including Vercel and Netlify, read this file.`,
        findingIds: [nodeFinding.id],
      },
      before,
    );
  }

  // 3. Switch on browser protections where the host lets a file do it.
  const headerFinding = findings.find((f) => f.id === "headers:missing");
  const host = vitals?.host ?? dna.nodes.find((n) => n.kind === "hosting")?.name ?? null;
  if (headerFinding && vitals) {
    const missing = vitals.headers.filter((h) => !h.present).map((h) => h.name);
    const value = (h: string) =>
      h === "content-security-policy" && vitals.embedRoute ? "base-uri 'self'; object-src 'none'; upgrade-insecure-requests" : HEADER_VALUES[h];
    const embedNote = vitals.embedRoute
      ? ` Your app has embeddable pages (${vitals.embedRoute}), so nothing here blocks other sites from framing them.`
      : "";
    if (host === "Vercel") {
      const before = snap.paths.includes("vercel.json") ? await snap.read("vercel.json") : null;
      let config: { headers?: { source: string; headers: { key: string; value: string }[] }[] } = {};
      try {
        config = before ? JSON.parse(before) : {};
      } catch {}
      config.headers = [
        ...(config.headers ?? []),
        { source: "/(.*)", headers: missing.map((h) => ({ key: title(h), value: value(h) })) },
      ];
      add(
        {
          id: "repair:headers",
          title: `Switch on ${missing.length} browser protections`,
          verify: { headers: missing, paths: smoke },
          file: "vercel.json",
          content: JSON.stringify(config, null, 2) + "\n",
          rationale:
            "Vercel applies these headers to every response. The content policy chosen here blocks plugin content without restricting your scripts, so it cannot break the app; tighten script-src later." + embedNote,
          findingIds: [headerFinding.id],
        },
        before,
      );
    } else if (host === "Netlify" || host === "Cloudflare") {
      const file = "public/_headers";
      const before = snap.paths.includes(file) ? await snap.read(file) : null;
      const lines = missing.map((h) => `  ${title(h)}: ${value(h)}`);
      // Add to an existing catch-all rule when there is one, so headers stay in one place.
      const existing = before?.split("\n") ?? [];
      const start = existing.findIndex((l) => l.trim() === "/*");
      let content: string;
      if (start >= 0) {
        let end = start + 1;
        while (end < existing.length && /^\s+\S/.test(existing[end])) end++;
        content = [...existing.slice(0, end), ...lines, ...existing.slice(end)].join("\n");
      } else content = (before ? before.trimEnd() + "\n\n" : "") + `/*\n${lines.join("\n")}\n`;
      add(
        {
          id: "repair:headers",
          title: `Switch on ${missing.length} browser protections`,
          verify: { headers: missing, paths: smoke },
          file,
          content,
          rationale: `${host} reads _headers from the published folder and adds these to every page. The content policy restricts plugins and insecure requests without touching your scripts, so it cannot break the app.${embedNote}`,
          findingIds: [headerFinding.id],
        },
        before,
      );
    }
  }

  // 4. Write down every setting the code reads.
  const envFinding = findings.find((f) => f.id === "handover:env");
  if (envFinding) {
    const file = snap.paths.find((p) => /^\.env\.(example|sample|template)$/.test(p)) ?? ".env.example";
    const before = snap.paths.includes(file) ? await snap.read(file) : null;
    const missing = dna.envVars.filter((v) => !v.documented && v.files.length);
    const lines = missing.map((v) => `# Read in ${v.files[0]}\n${v.name}=`).join("\n");
    add(
      {
        id: "repair:env",
        title: `Document ${missing.length} required ${missing.length === 1 ? "setting" : "settings"}`,
        file,
        content: (before ? before.trimEnd() + "\n\n" : "# Copy to .env.local and fill in. Never commit real values.\n\n") + lines + "\n",
        rationale: "Names only, no values. The next person to deploy this app, including you in six months, knows exactly what to provide.",
        findingIds: [envFinding.id],
      },
      before,
    );
  }

  // 5. Stop committing environment files.
  const envFileFinding = findings.find((f) => f.id === "leak:envfile");
  if (envFileFinding) {
    const before = snap.paths.includes(".gitignore") ? await snap.read(".gitignore") : null;
    add(
      {
        id: "repair:gitignore",
        title: "Keep environment files out of git",
        file: ".gitignore",
        content: (before ? before.trimEnd() + "\n\n" : "") + "# Local secrets\n.env\n.env.*\n!.env.example\n",
        rationale:
          "This stops new commits, but the values are already in history. Rotate every key in those files first, then run `git rm --cached` on them.",
        findingIds: [envFileFinding.id],
      },
      before,
    );
  }

  // 6. Keep watching after today: a scheduled check in the repo's own CI.
  const file = ".github/workflows/post-deployed.yml";
  const before = snap.paths.includes(file) ? await snap.read(file) : null;
  const params = new URLSearchParams({ repo: `${dna.repo.owner}/${dna.repo.name}` });
  if (liveUrl) params.set("url", liveUrl);
  add(
    {
      id: "repair:watch",
      title: "Run these checks every morning",
      file,
      content: `# Post Deployed survival check. Fails the run, and emails you, when something is breaking.
name: Post Deployed

on:
  schedule:
    - cron: "30 3 * * *"
  workflow_dispatch:
  push:
    branches: [${dna.repo.branch}]

jobs:
  survival-check:
    runs-on: ubuntu-latest
${snap.private ? "    permissions:\n      contents: read\n      actions: read\n" : ""}    steps:
      - name: Check the live app and repository
        run: |
          curl --silent --show-error --fail-with-body --max-time 90 \\
${snap.private ? '            -H "Authorization: Bearer ${{ secrets.GITHUB_TOKEN }}" \\\n' : ""}            "${watchOrigin}/api/check?${params.toString()}&fail=high"
`,
      rationale:
        "GitHub runs this daily and on every push to the main branch. The run fails, and GitHub notifies you, when a high or critical problem appears or a dated failure is less than two weeks away.",
      findingIds: findings.filter((f) => f.id === "handover:ci").map((f) => f.id),
    },
    before,
  );

  return repairs;
}
