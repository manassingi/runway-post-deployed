import { daysUntil } from "./http";
import { findSecrets } from "./secrets";
import type { Dna, Finding } from "./types";

/** What a new maintainer would trip over: the operational knowledge missing from the repo. */
export function handoverFindings(dna: Dna, paths: string[], sources: (readonly [string, string])[]): Finding[] {
  const out: Finding[] = [];
  const has = (kind: string) => dna.nodes.some((n) => n.kind === kind);

  for (const [file, text] of sources)
    for (const hit of findSecrets(text))
      out.push({
        id: `leak:repo:${hit.label.toLowerCase().replace(/\W+/g, "-")}:${file}`,
        kind: "secret",
        title: `${hit.label} is committed in ${file}`,
        detail: "Anyone with read access to the repository, and its full history, has this credential. Rotate it, then load it from an environment variable.",
        severity: dna.repo.url ? "critical" : "high",
        component: dna.nodes.find((n) => n.kind === hit.component)?.id ?? hit.component,
        evidence: [{ label: "Location", value: `${file}${hit.line ? `:${hit.line}` : ""}, ${hit.masked}`, source: "repository scan" }],
      });

  const envFiles = paths.filter((p) => /(^|\/)\.env(\.[\w-]+)?$/.test(p) && !/example|sample|template/.test(p));
  if (envFiles.length)
    out.push({
      id: "leak:envfile",
      kind: "secret",
      title: `${envFiles.length === 1 ? "An environment file is" : `${envFiles.length} environment files are`} committed to the repository`,
      detail: "Environment files usually hold live keys. Treat every value in them as exposed: rotate, delete the file, and ignore it in git.",
      severity: "high",
      component: "secrets",
      evidence: envFiles.slice(0, 4).map((f) => ({ label: "File", value: f, source: "repository tree" })),
    });

  const undocumented = dna.envVars.filter((v) => !v.documented && v.files.length);
  if (undocumented.length)
    out.push({
      id: "handover:env",
      kind: "handover",
      title: `${undocumented.length} ${undocumented.length === 1 ? "setting" : "settings"} the app needs ${undocumented.length === 1 ? "is" : "are"} not written down`,
      detail: "The code reads these environment variables, but no example file lists them. Redeploying to a new account, or handing over, means guessing.",
      severity: undocumented.length > 5 ? "medium" : "low",
      component: "config",
      evidence: undocumented.slice(0, 8).map((v) => ({ label: v.name, value: `read in ${v.files[0]}`, source: "source scan" })),
    });

  if ((has("database") || has("orm")) && !dna.migrations)
    out.push({
      id: "handover:migrations",
      kind: "recovery",
      title: "The database structure is not in version control",
      detail: "There are no migration files, so the tables exist only inside the live database. If it is lost or needs recreating, nobody can rebuild it from the repo.",
      severity: "medium",
      component: dna.nodes.find((n) => n.kind === "database" || n.kind === "orm")!.id,
      evidence: [{ label: "Looked for", value: "supabase/migrations, prisma/migrations, drizzle/, migrations/", source: "repository tree" }],
    });

  if (!dna.lockfile && dna.deps.some((d) => d.ecosystem === "npm"))
    out.push({
      id: "handover:lockfile",
      kind: "recovery",
      title: "No lockfile, so every build can install different code",
      detail: "Without a lockfile, a redeploy can silently pull newer package versions than the ones that last worked.",
      severity: "medium",
      component: "dependencies",
      evidence: [{ label: "Looked for", value: "package-lock.json, pnpm-lock.yaml, yarn.lock, bun.lock", source: "repository tree" }],
    });

  if (!dna.nodeVersion && dna.deps.some((d) => d.ecosystem === "npm"))
    out.push({
      id: "handover:runtime",
      kind: "recovery",
      title: "The Node.js version is not pinned",
      detail: "The host picks a version for you and may change it. A pinned version makes builds repeatable.",
      severity: "low",
      component: "runtime",
      evidence: [{ label: "Looked for", value: ".nvmrc, .node-version, engines.node", source: "repository tree" }],
    });

  if (!dna.hasTests)
    out.push({
      id: "handover:tests",
      kind: "recovery",
      title: "No automated tests",
      detail: "Every change, including a security upgrade, has to be checked by hand.",
      severity: "low",
      component: "ci",
      evidence: [{ label: "Looked for", value: "*.test.*, *.spec.*, tests/, e2e/", source: "repository tree" }],
    });

  if (!dna.ci)
    out.push({
      id: "handover:ci",
      kind: "recovery",
      title: "Nothing checks the app on a schedule",
      detail: "No CI workflow exists. Problems are found by users, not by you.",
      severity: "low",
      component: "ci",
      evidence: [{ label: "Looked for", value: ".github/workflows, .gitlab-ci.yml", source: "repository tree" }],
    });

  const idle = -daysUntil(dna.repo.pushedAt);
  if (idle > 180)
    out.push({
      id: "handover:idle",
      kind: "recovery",
      title: `No changes in ${idle} days`,
      detail: "Untouched apps still decay: dependencies age, certificates and runtimes reach end of life.",
      severity: "info",
      component: "ci",
      evidence: [{ label: "Last push", value: dna.repo.pushedAt.slice(0, 10), source: "GitHub" }],
    });

  return out;
}
