import type { Report } from "./engine/types";

/** A compact, tamper-evident record of one scan. Anyone can read it; only this server can issue it. */
export interface Passport {
  v: 1;
  repo: string | null;
  url: string | null;
  at: string;
  runway: { days: number; date: string; title: string } | null;
  failing: number;
  counts: Record<string, number>;
  checks: [string, boolean, string][];
  stack: string[];
  incidents: [string, string][];
}

export function toPassport(report: Report): Passport {
  const counts: Record<string, number> = {};
  for (const f of report.findings) counts[f.severity] = (counts[f.severity] ?? 0) + 1;
  return {
    v: 1,
    repo: report.input.repo,
    url: report.input.url,
    at: report.scannedAt,
    runway: report.runway && { days: report.runway.days, date: report.runway.date, title: report.runway.title },
    failing: report.findings.filter((f) => (f.severity === "critical" || f.severity === "high") && !f.due).length,
    counts,
    checks: report.checks.map((c) => [c.name, c.passed, c.detail]),
    stack: report.dna?.nodes.filter((n) => n.kind !== "ci" && n.kind !== "styling").map((n) => n.name).slice(0, 10) ?? [],
    incidents: report.incidents.slice(0, 6).map((i) => [i.severity, i.title]),
  };
}

export const decodePassport = (token: string): Passport | null => {
  try {
    const b64 = token.split(".")[0].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))));
  } catch {
    return null;
  }
};
