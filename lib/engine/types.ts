export type Severity = "critical" | "high" | "medium" | "low" | "info";

export const SEVERITY_RANK: Record<Severity, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
  info: 0,
};

/** One piece of proof: what we saw, and where we saw it. */
export interface Evidence {
  label: string;
  value: string;
  source: string;
  url?: string;
}

export interface Finding {
  /** Stable across scans so changes can be diffed: kind:key */
  id: string;
  kind: string;
  title: string;
  detail: string;
  severity: Severity;
  /** DNA node id this finding belongs to */
  component: string;
  evidence: Evidence[];
  /** ISO date this becomes (or became) a failure, when known */
  due?: string;
  repairIds?: string[];
  meta?: Record<string, string>;
}

export type NodeKind =
  | "framework"
  | "language"
  | "runtime"
  | "hosting"
  | "database"
  | "orm"
  | "auth"
  | "payments"
  | "ai"
  | "email"
  | "storage"
  | "analytics"
  | "monitoring"
  | "styling"
  | "domain"
  | "ci";

export interface DnaNode {
  id: string;
  kind: NodeKind;
  name: string;
  version?: string;
  /** File or signal that proves this node exists */
  proof: string;
}

export interface Dep {
  name: string;
  version: string;
  exact: boolean;
  ecosystem: "npm" | "PyPI";
  dev: boolean;
  manifest: string;
}

export interface Route {
  path: string;
  kind: "page" | "api";
  file: string;
}

export interface Commit {
  sha: string;
  message: string;
  date: string;
  author: string;
}

export interface Dna {
  repo: {
    owner: string;
    name: string;
    branch: string;
    url: string;
    description: string | null;
    homepage: string | null;
    stars: number;
    pushedAt: string;
    archived: boolean;
  };
  nodes: DnaNode[];
  envVars: { name: string; documented: boolean; files: string[] }[];
  routes: Route[];
  deps: Dep[];
  commits: Commit[];
  fileCount: number;
  lockfile: string | null;
  hasTests: boolean;
  ci: string | null;
  migrations: string | null;
  nodeVersion: { value: string; source: string } | null;
}

export interface Journey {
  name: string;
  path: string;
  expect?: string;
  status: number | null;
  ms: number | null;
  ok: boolean;
  note: string;
  origin: "user" | "code";
}

export interface Vitals {
  url: string;
  finalUrl: string;
  status: number | null;
  ms: number | null;
  redirects: string[];
  title: string | null;
  host: string | null;
  httpsRedirect: boolean | null;
  tls: { validTo: string; issuer: string; daysLeft: number } | null;
  domain: { name: string; expires: string; registrar: string | null; daysLeft: number } | null;
  domainNote: string | null;
  headers: { name: string; present: boolean; value: string | null }[];
  /** A route meant to be framed by other sites; framing protection is skipped when set */
  embedRoute: string | null;
  links: { url: string; status: number | null }[];
  journeys: Journey[];
  bundles: { url: string; bytes: number }[];
  error: string | null;
}

export interface Workflow {
  name: string;
  file: string;
  state: string;
  schedule: string[];
  lastRun: { at: string; conclusion: string; event: string; url: string } | null;
  lastSuccess: string | null;
  failingRuns: number;
  failingSince: string | null;
}

export interface Incident {
  id: string;
  title: string;
  severity: Severity;
  component: string;
  /** Plain-language account built only from evidence */
  summary: string;
  findingIds: string[];
  blast: string[];
  known: string[];
  unknown: string[];
  next: string[];
}

export interface Repair {
  id: string;
  title: string;
  file: string;
  isNew: boolean;
  diff: string;
  content: string;
  rationale: string;
  findingIds: string[];
  /** Pre-filled GitHub "new file" link, for new files only */
  githubUrl?: string;
  /** What to check on the pull request's preview deployment */
  verify: { headers?: string[]; paths: string[] };
}

export interface TimelineEvent {
  date: string;
  days: number;
  title: string;
  severity: Severity;
  findingId: string;
  source: string;
}

export interface Report {
  version: 1;
  scannedAt: string;
  durationMs: number;
  input: { repo: string | null; url: string | null };
  dna: Dna | null;
  vitals: Vitals | null;
  workflows: Workflow[];
  findings: Finding[];
  incidents: Incident[];
  timeline: TimelineEvent[];
  runway: { days: number; date: string; title: string; findingId: string } | null;
  repairs: Repair[];
  checks: { name: string; passed: boolean; detail: string }[];
  limits: string[];
}
