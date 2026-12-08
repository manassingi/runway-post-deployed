import { checks, correlate, runway, timeline } from "./brain";
import { endOfLife, staleness, vulnerabilities } from "./decay";
import { automation } from "./automation";
import { buildDna } from "./dna";
import { parseRepo, snapshot, type RepoSnapshot } from "./github";
import { handoverFindings } from "./handover";
import { normalizeUrl, probe } from "./live";
import { buildRepairs } from "./repairs";
import { SEVERITY_RANK, type Dna, type Finding, type Report, type Vitals, type Workflow } from "./types";

export interface ScanInput {
  repo?: string | null;
  url?: string | null;
  journeys?: { name: string; path: string; expect?: string }[];
  origin: string;
  /** The signed-in user's GitHub token, for private repositories and pull requests */
  token?: string | null;
  onStage?: (stage: string, state: "start" | "done") => void;
}

export class ScanError extends Error {}

export async function scan(input: ScanInput): Promise<Report> {
  const started = Date.now();
  const limits: string[] = [];
  const stage = async <T,>(name: string, work: Promise<T>): Promise<T> => {
    input.onStage?.(name, "start");
    try {
      return await work;
    } finally {
      input.onStage?.(name, "done");
    }
  };
  const repoRef = input.repo ? parseRepo(input.repo) : null;
  if (input.repo && !repoRef) throw new ScanError("That doesn't look like a GitHub repository. Use owner/name or a github.com link.");

  let url = input.url ? normalizeUrl(input.url) : null;
  if (input.url && !url) throw new ScanError("That doesn't look like a web address. Use something like myapp.vercel.app.");
  if (!repoRef && !url) throw new ScanError("Add a GitHub repository, a live URL, or both.");

  let snap: RepoSnapshot | null = null;
  let dna: Dna | null = null;
  let sources: (readonly [string, string])[] = [];
  const findings: Finding[] = [];
  let nodeLts: string | null = null;

  if (repoRef) {
    try {
      snap = await stage("Reading the repository", snapshot(repoRef.owner, repoRef.name, input.token ?? null));
    } catch (e) {
      throw new ScanError(e instanceof Error ? e.message : "GitHub could not be reached.");
    }
    ({ dna, sources } = await stage("Mapping what the app is made of", buildDna(snap)));
    if (!url && dna.repo.homepage) url = normalizeUrl(dna.repo.homepage);
  } else limits.push("No repository connected: dependencies, secrets in code, and recovery readiness were not checked.");
  if (!url) limits.push("No live URL: uptime, HTTPS, domain expiry, journeys and browser-bundle leaks were not checked.");

  const journeys = (input.journeys ?? []).filter((j) => j.path?.startsWith("/")).slice(0, 8);
  const [live, vulns, stale, eol, jobs] = await Promise.all([
    url ? stage("Checking the live site, certificate and domain", probe(url, dna?.routes ?? [], journeys)) : null,
    dna ? stage("Checking packages against the OSV vulnerability database", vulnerabilities(dna)) : [],
    dna ? stage("Checking for deprecated and outdated packages", staleness(dna)) : [],
    dna ? stage("Looking up end-of-life dates", endOfLife(dna)) : null,
    snap ? stage("Checking scheduled jobs and pipelines", automation(snap)) : null,
  ]);
  const vitals: Vitals | null = live?.vitals ?? null;
  nodeLts = eol?.nodeLts ?? null;

  if (live) findings.push(...live.findings);
  if (dna && snap) {
    findings.push(...vulns, ...stale, ...(eol?.findings ?? []), ...(jobs?.findings ?? []), ...handoverFindings(dna, snap.paths, sources));
    if (vitals?.host && !dna.nodes.some((n) => n.kind === "hosting"))
      dna.nodes.push({ id: `hosting:${vitals.host.toLowerCase().replace(/\W+/g, "-")}`, kind: "hosting", name: vitals.host, proof: "live response headers" });
    if (dna.deps.length > 400) limits.push(`Only the first 400 of ${dna.deps.length} packages were checked for vulnerabilities.`);
  }
  if (vitals?.domain === null && vitals.domainNote) limits.push(vitals.domainNote);
  limits.push("Billing and usage were not read. Connect a host or provider account to see real spend.");

  // Land findings on DNA node ids where a node of that kind exists.
  for (const f of findings) {
    const node = dna?.nodes.find((n) => n.kind === f.component);
    if (node) f.component = node.id;
  }
  findings.sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity]);

  const repairs = dna && snap ? await stage("Preparing repairs", buildRepairs(snap, dna, vitals, findings, nodeLts, input.origin, url)) : [];
  const events = timeline(findings, started);

  return {
    version: 1,
    scannedAt: new Date(started).toISOString(),
    durationMs: Date.now() - started,
    input: { repo: dna ? `${dna.repo.owner}/${dna.repo.name}` : null, url },
    dna,
    vitals,
    workflows: jobs?.workflows ?? ([] as Workflow[]),
    findings,
    incidents: correlate(findings, dna, vitals, started),
    timeline: events,
    runway: runway(events),
    repairs,
    checks: checks(findings, dna, vitals, jobs?.workflows ?? []),
    limits,
  };
}
