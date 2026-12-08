import { api } from "./github";
import { get } from "./http";

/**
 * Verifies a proposed repair after its pull request opens, in two isolated places:
 * the repository's own CI runners, and a targeted check against the pull request's preview deployment.
 * Each level is reported separately, because a passing build and a passing browser check mean different things.
 */

export type CheckStatus = "passed" | "failed" | "running" | "skipped" | "not configured";
export type Level = "Build" | "Unit tests" | "Lint and types" | "Page and browser checks" | "Preview deployment" | "Other checks" | "Targeted check";

export interface VerifyCheck {
  level: Level;
  name: string;
  status: CheckStatus;
  detail?: string;
  url?: string;
}

export interface Verification {
  state: "running" | "done";
  pr: { number: number; url: string; merged: boolean };
  preview: string | null;
  checks: VerifyCheck[];
  verdict: { label: "Verifying" | "Verified at these levels" | "Not verified" | "Not configured"; detail: string };
}

export interface VerifySpec {
  headers?: string[];
  paths?: string[];
}

type CheckRun = {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  html_url: string;
  details_url: string | null;
  app: { slug: string; name: string } | null;
  output: { title: string | null; summary: string | null; text: string | null } | null;
};
type Step = { name: string; status: string; conclusion: string | null };

const SETUP = /^(set up job|complete job|post |run actions\/|checkout|actions\/|setup|cache|install|(run )?(npm ci|npm install|pnpm install|yarn install|bun install)|use node)/i;

function levelOf(step: string): Level {
  if (/\b(test|tests|spec|jest|vitest|pytest|mocha)\b/i.test(step)) return "Unit tests";
  if (/(lint|eslint|prettier|format|typecheck|type-check|tsc)/i.test(step)) return "Lint and types";
  if (/(page|e2e|playwright|cypress|axe|lighthouse|browser|a11y|accessib)/i.test(step)) return "Page and browser checks";
  if (/(build|compile|bundle)/i.test(step)) return "Build";
  return "Other checks";
}

const statusOf = (status: string, conclusion: string | null): CheckStatus =>
  status !== "completed"
    ? "running"
    : conclusion === "success" || conclusion === "neutral"
      ? "passed"
      : conclusion === "skipped"
        ? "skipped"
        : "failed";

// Preview hosts appear as full URLs (Cloudflare) or bare hostnames inside other links (Vercel's feedback link).
const PREVIEW_HOST = /(?:https?:\/\/)?((?:[a-z0-9-]+\.)+(?:pages\.dev|vercel\.app|netlify\.app|onrender\.com|fly\.dev))\b/i;
const findPreview = (text: string) => {
  const m = text.match(PREVIEW_HOST);
  return m ? `https://${m[1]}` : null;
};

async function targetedCheck(preview: string, spec: VerifySpec): Promise<VerifyCheck[]> {
  const out: VerifyCheck[] = [];
  const paths = spec.paths?.length ? spec.paths.slice(0, 6) : ["/"];
  for (const p of paths) {
    const url = new URL(p, preview).toString();
    try {
      const res = await get(url, { redirect: "follow", timeout: 12_000 });
      if (/^https:\/\/(vercel\.com|.*\.vercel\.com)\//.test(res.url) || res.url.includes("/sso-api")) {
        out.push({ level: "Targeted check", name: "Check on the preview", status: "skipped", detail: "The preview requires a Vercel login, so it can't be checked from outside. Turn off Vercel Authentication for previews, or check after merging.", url });
        break;
      }
      const missing = p === paths[0] ? (spec.headers ?? []).filter((h) => !res.headers.has(h)) : [];
      out.push({
        level: "Targeted check",
        name: spec.headers?.length && p === paths[0] ? `Headers present on the preview` : `GET ${p} on the preview`,
        status: res.status >= 400 || missing.length ? "failed" : "passed",
        detail: missing.length ? `Still missing: ${missing.join(", ")}` : `${res.status}${spec.headers?.length && p === paths[0] ? `, found ${spec.headers.join(", ")}` : ""}`,
        url,
      });
    } catch {
      out.push({ level: "Targeted check", name: `GET ${p} on the preview`, status: "failed", detail: "No response", url });
    }
  }
  return out;
}

export async function verifyPullRequest(
  token: string,
  repo: { owner: string; name: string },
  number: number,
  spec: VerifySpec,
  /** Verify a commit directly instead of a pull request's head (used for testing). */
  shaOverride?: string,
): Promise<Verification> {
  const base = `/repos/${repo.owner}/${repo.name}`;
  const pr = shaOverride
    ? { html_url: `https://github.com/${repo.owner}/${repo.name}/commit/${shaOverride}`, merged: false, head: { sha: shaOverride }, created_at: "2000-01-01T00:00:00Z" }
    : await api<{ html_url: string; merged: boolean; head: { sha: string }; created_at: string }>(`${base}/pulls/${number}`, token);
  const sha = pr.head.sha;

  const [runs, statuses, deployments] = await Promise.all([
    api<{ check_runs: CheckRun[] }>(`${base}/commits/${sha}/check-runs?per_page=50`, token).then((r) => r.check_runs).catch(() => [] as CheckRun[]),
    api<{ statuses: { context: string; state: string; target_url: string | null; description: string | null }[] }>(`${base}/commits/${sha}/status`, token)
      .then((r) => r.statuses)
      .catch(() => []),
    api<{ id: number }[]>(`${base}/deployments?sha=${sha}&per_page=5`, token).catch(() => []),
  ]);

  const checks: VerifyCheck[] = [];
  let preview: string | null = null;

  for (const run of runs) {
    if (run.app?.slug === "github-actions") {
      // A check run from Actions is a job; its steps tell us which levels actually ran.
      const job = await api<{ steps?: Step[] }>(`${base}/actions/jobs/${run.id}`, token).catch(() => null);
      const steps = (job?.steps ?? []).filter((s) => !SETUP.test(s.name));
      if (!steps.length) checks.push({ level: "Other checks", name: run.name, status: statusOf(run.status, run.conclusion), url: run.html_url });
      for (const s of steps)
        checks.push({ level: levelOf(s.name), name: `${run.name}: ${s.name}`, status: statusOf(s.status, s.conclusion), url: run.html_url });
    } else {
      const text = `${run.output?.summary ?? ""} ${run.output?.text ?? ""} ${run.details_url ?? ""}`;
      preview ??= findPreview(text);
      checks.push({ level: "Preview deployment", name: run.app?.name ?? run.name, status: statusOf(run.status, run.conclusion), url: run.details_url ?? run.html_url });
    }
  }
  for (const s of statuses) {
    // Vercel reports the same deployment as a check run and a commit status; list it once.
    if (checks.some((c) => c.name.toLowerCase() === s.context.toLowerCase())) {
      if (s.target_url) preview ??= findPreview(s.target_url);
      continue;
    }
    if (s.target_url) preview ??= findPreview(s.target_url);
    checks.push({
      level: /vercel|netlify|pages|deploy/i.test(s.context) ? "Preview deployment" : levelOf(s.context),
      name: s.context,
      status: s.state === "pending" ? "running" : s.state === "success" ? "passed" : "failed",
      detail: s.description ?? undefined,
      url: s.target_url ?? undefined,
    });
  }
  if (!preview)
    for (const d of deployments) {
      const st = await api<{ environment_url?: string; state: string }[]>(`${base}/deployments/${d.id}/statuses?per_page=1`, token).catch(() => []);
      if (st[0]?.environment_url && st[0].state === "success") {
        preview = st[0].environment_url;
        break;
      }
    }

  const previewReady = checks.filter((c) => c.level === "Preview deployment").every((c) => c.status !== "running");
  if (preview && previewReady) checks.push(...(await targetedCheck(preview.replace(/\/$/, ""), spec)));
  else if (!preview && checks.every((c) => c.status !== "running"))
    checks.push({ level: "Targeted check", name: "Check on a preview deployment", status: "skipped", detail: "No preview deployment found for this pull request. The check runs on production after you merge and rescan." });

  // CI and preview builds take a minute to register on a new pull request.
  const justOpened = Date.now() - new Date(pr.created_at).getTime() < 120_000 && runs.length + statuses.length === 0;
  if (justOpened) checks.length = 0;
  const running = justOpened || checks.some((c) => c.status === "running") || (!!preview && !previewReady);
  const failed = checks.filter((c) => c.status === "failed");
  const passedLevels = [...new Set(checks.filter((c) => c.status === "passed").map((c) => c.level))];
  const ci = checks.filter((c) => c.level !== "Targeted check" && c.level !== "Preview deployment");

  const verdict: Verification["verdict"] = running
    ? { label: "Verifying", detail: "Your CI and preview deployment are still running." }
    : failed.length
      ? { label: "Not verified", detail: `${failed.length} ${failed.length === 1 ? "check" : "checks"} failed: ${failed.slice(0, 3).map((f) => f.name).join("; ")}. Don't merge until it passes.` }
      : !ci.length && !preview
        ? { label: "Not configured", detail: "This repository runs no checks on pull requests and has no preview deployments, so nothing could execute the change. Review the diff by hand." }
        : {
            label: "Verified at these levels",
            detail: `Passed: ${passedLevels.join(", ")}. ${!ci.length ? "No CI ran on this pull request. " : ""}Passing checks raise confidence; they don't prove the change is safe. Review the diff before merging.`,
          };

  return { state: running ? "running" : "done", pr: { number, url: pr.html_url, merged: pr.merged }, preview, checks, verdict };
}
