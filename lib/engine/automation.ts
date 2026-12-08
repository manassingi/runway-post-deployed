import { api, type RepoSnapshot } from "./github";
import { daysUntil, pool } from "./http";
import type { Finding, Workflow } from "./types";

type Run = { status: string; conclusion: string | null; created_at: string; html_url: string; event: string };

const FAILED = new Set(["failure", "timed_out", "startup_failure"]);

/** Rough cadence of a cron line, in days, for deciding when a scheduled job has gone quiet. */
function cadenceDays(cron: string): number {
  const [, , dom, , dow] = cron.trim().split(/\s+/);
  if (dom && dom !== "*" && !dom.includes("/")) return 31;
  if (dow && dow !== "*") return 7;
  return 1;
}

/**
 * The jobs that keep an app alive between deploys: data refreshes, backups, cron tasks.
 * When one fails or stops, nothing visibly breaks until the data is stale.
 */
export async function automation(snap: RepoSnapshot): Promise<{ workflows: Workflow[]; findings: Finding[] }> {
  const files = snap.paths.filter((p) => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(p));
  if (!files.length) return { workflows: [], findings: [] };

  const base = `/repos/${snap.owner}/${snap.name}`;
  const list = await api<{ workflows: { id: number; name: string; path: string; state: string }[] }>(
    `${base}/actions/workflows?per_page=30`,
    snap.token,
  ).catch(() => null);
  if (!list) return { workflows: [], findings: [] };

  const workflows = await pool(list.workflows.filter((w) => files.includes(w.path)).slice(0, 10), 5, async (w): Promise<Workflow> => {
    const [runs, source] = await Promise.all([
      api<{ workflow_runs: Run[] }>(`${base}/actions/workflows/${w.id}/runs?per_page=10&exclude_pull_requests=true`, snap.token)
        .then((r) => r.workflow_runs)
        .catch(() => [] as Run[]),
      snap.read(w.path),
    ]);
    const schedule = [...(source ?? "").matchAll(/cron:\s*["']([^"']+)["']/g)].map((m) => m[1]);
    const completed = runs.filter((r) => r.status === "completed");
    let failing = 0;
    for (const r of completed) {
      if (FAILED.has(r.conclusion ?? "")) failing++;
      else break;
    }
    const last = runs[0] ?? null;
    return {
      name: w.name,
      file: w.path,
      state: w.state,
      schedule,
      lastRun: last && { at: last.created_at, conclusion: last.conclusion ?? last.status, event: last.event, url: last.html_url },
      lastSuccess: completed.find((r) => r.conclusion === "success")?.created_at ?? null,
      failingRuns: failing,
      failingSince: failing ? completed[failing - 1].created_at : null,
    };
  });

  const findings: Finding[] = [];
  for (const w of workflows) {
    const evidence = [
      { label: "Workflow", value: w.file, source: "repository" },
      ...(w.lastRun ? [{ label: "Last run", value: `${w.lastRun.conclusion}, ${w.lastRun.at.slice(0, 16).replace("T", " ")} UTC (${w.lastRun.event})`, source: "GitHub Actions", url: w.lastRun.url }] : []),
    ];
    if (w.state === "disabled_inactivity")
      findings.push({
        id: `automation:disabled:${w.file}`,
        kind: "automation",
        title: `GitHub switched off "${w.name}" for inactivity`,
        detail: "Scheduled runs stopped. Whatever this job refreshes has been going stale since. Re-enable it in the repository's Actions tab.",
        severity: "high",
        component: "ci",
        evidence,
      });
    else if (w.failingRuns)
      findings.push({
        id: `automation:failing:${w.file}`,
        kind: "automation",
        title: `"${w.name}" has failed ${w.failingRuns === 1 ? "its last run" : `${w.failingRuns} runs in a row`}`,
        detail: `${w.schedule.length ? "It runs on a schedule, so the work it does has not happened since it started failing." : "It has not succeeded since."}${w.lastSuccess ? ` Last success: ${w.lastSuccess.slice(0, 10)}.` : ""}`,
        severity: w.schedule.length || w.failingRuns > 1 ? "high" : "medium",
        component: "ci",
        evidence: [...evidence, { label: "Failing since", value: w.failingSince!.slice(0, 16).replace("T", " ") + " UTC", source: "GitHub Actions" }],
      });
    else if (w.schedule.length && w.lastRun) {
      const quiet = -daysUntil(w.lastRun.at);
      const limit = Math.max(3, Math.min(...w.schedule.map(cadenceDays)) * 2);
      if (quiet > limit)
        findings.push({
          id: `automation:quiet:${w.file}`,
          kind: "automation",
          title: `"${w.name}" should run on a schedule but hasn't run in ${quiet} days`,
          detail: "Scheduled jobs can be skipped, paused or disabled without any visible error.",
          severity: "medium",
          component: "ci",
          evidence: [...evidence, { label: "Schedule", value: w.schedule.join(", "), source: w.file }],
        });
    }
  }

  // In public repositories GitHub pauses scheduled workflows after 60 days without activity.
  const scheduled = workflows.filter((w) => w.schedule.length && w.state === "active");
  if (!snap.private && scheduled.length) {
    const due = new Date(new Date(snap.pushedAt).getTime() + 60 * 86_400_000).toISOString();
    const days = daysUntil(due);
    if (days < 45)
      findings.push({
        id: "automation:inactivity",
        kind: "automation",
        title: days < 0 ? "GitHub may have paused this repo's scheduled jobs" : `GitHub pauses this repo's scheduled jobs in ${days} days`,
        detail: `In public repositories, GitHub disables scheduled workflows after 60 days without repository activity. ${scheduled.length} scheduled ${scheduled.length === 1 ? "job" : "jobs"} would stop: ${scheduled.map((w) => w.name).join(", ")}.`,
        severity: days < 7 ? "high" : days < 21 ? "medium" : "low",
        component: "ci",
        due,
        evidence: [
          { label: "Last push", value: snap.pushedAt.slice(0, 10), source: "GitHub" },
          { label: "Rule", value: "60 days without activity", source: "GitHub Actions documentation", url: "https://docs.github.com/actions/managing-workflow-runs/disabling-and-enabling-a-workflow" },
        ],
      });
  }
  return { workflows, findings };
}
