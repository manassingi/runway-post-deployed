import { daysUntil } from "./http";
import { SEVERITY_RANK, type Dna, type Finding, type Incident, type Report, type Severity, type TimelineEvent, type Vitals, type Workflow } from "./types";

const top = (fs: Finding[]): Severity =>
  fs.reduce<Severity>((s, f) => (SEVERITY_RANK[f.severity] > SEVERITY_RANK[s] ? f.severity : s), "info");

const NODE_LABEL: Record<string, string> = {
  hosting: "Hosting",
  domain: "Domain and HTTPS",
  frontend: "Pages",
  api: "API",
  dependencies: "Third-party packages",
  config: "Configuration",
  secrets: "Credentials",
  ci: "Maintenance",
  runtime: "Runtime",
  database: "Database",
  payments: "Payments",
  auth: "Sign-in",
  ai: "AI provider",
  email: "Email",
  storage: "File storage",
  framework: "Framework",
};

export function label(component: string, dna: Dna | null): string {
  const node = dna?.nodes.find((n) => n.id === component);
  if (node) return node.name;
  return NODE_LABEL[component] ?? NODE_LABEL[component.split(":")[0]] ?? component;
}

/** Which parts of the app and which routes go down with a component. */
function blastRadius(component: string, dna: Dna | null): string[] {
  const kind = dna?.nodes.find((n) => n.id === component)?.kind ?? component.split(":")[0];
  const routes = dna?.routes ?? [];
  const match = (re: RegExp) => routes.filter((r) => re.test(r.path)).map((r) => r.path);
  const named = (k: string) => dna?.nodes.filter((n) => n.kind === k).map((n) => n.name) ?? [];
  let out: string[];
  switch (kind) {
    case "hosting":
    case "domain":
    case "runtime":
    case "framework":
      out = ["Every page and API route"];
      break;
    case "database":
    case "orm":
      out = [...named("auth"), ...named("payments"), ...match(/api|dashboard|account|admin/)];
      if (!out.length) out = ["Anything that reads or saves data"];
      break;
    case "payments":
      out = match(/checkout|billing|pay|subscri|stripe|webhook|pricing/);
      if (!out.length) out = ["Checkout and billing"];
      break;
    case "auth":
      out = match(/login|sign|auth|account|dashboard|settings/);
      if (!out.length) out = ["Sign-in and anything behind it"];
      break;
    case "ai":
      out = [...match(/chat|ai|generate|completion|assistant/), "AI provider bill"];
      break;
    default:
      out = [];
  }
  return [...new Set(out)].slice(0, 6);
}

function recentCommit(dna: Dna | null, scannedAt: number) {
  const c = dna?.commits[0];
  if (!c) return null;
  const hours = Math.round((scannedAt - new Date(c.date).getTime()) / 3_600_000);
  return { ...c, hours };
}

export function correlate(findings: Finding[], dna: Dna | null, vitals: Vitals | null, scannedAt: number): Incident[] {
  const used = new Set<string>();
  const incidents: Incident[] = [];
  const take = (pred: (f: Finding) => boolean) => findings.filter((f) => !used.has(f.id) && pred(f));
  const commit = recentCommit(dna, scannedAt);
  const commitLine = commit
    ? `Latest commit ${commit.sha} "${commit.message}" landed ${commit.hours < 48 ? `${commit.hours} hours` : `${Math.round(commit.hours / 24)} days`} before this scan.`
    : null;

  const push = (inc: Omit<Incident, "id" | "severity" | "findingIds"> & { findings: Finding[]; id: string }) => {
    if (!inc.findings.length) return;
    inc.findings.forEach((f) => used.add(f.id));
    const { findings: fs, ...rest } = inc;
    incidents.push({ ...rest, severity: top(fs), findingIds: fs.map((f) => f.id) });
  };

  // 1. Users are hitting failures right now.
  const failing = take((f) => (f.kind === "availability" || f.kind === "journey") && SEVERITY_RANK[f.severity] >= 3);
  push({
    id: "inc:failing",
    title: failing.some((f) => f.kind === "availability") ? "The live site is failing" : "A journey that must work is failing",
    component: failing[0]?.component ?? "hosting",
    summary: `${failing.length} live ${failing.length === 1 ? "check fails" : "checks fail"}. ${
      commit && commit.hours < 72
        ? "A commit landed shortly before, which makes a bad deploy the first thing to rule out."
        : "No recent commit explains it, so look at the host, the database and third-party services first."
    }`,
    findings: failing,
    blast: blastRadius("hosting", dna),
    known: [...failing.map((f) => f.evidence[0] && `${f.evidence[0].label}: ${f.evidence[0].value}`).filter(Boolean), ...(commitLine ? [commitLine] : [])] as string[],
    unknown: ["Server logs from the host. Connect the host to read them.", "Whether the failure started at a deploy or at a provider outage."],
    next: [
      commit && commit.hours < 72 ? `Roll back to the deployment before ${commit.sha} and re-run this scan.` : "Open the host's runtime logs for the failing path.",
      "Re-run the failing journey after the change to confirm recovery.",
    ],
  });

  // 2. Credentials anyone can use.
  const leaks = take((f) => f.kind === "secret");
  push({
    id: "inc:secrets",
    title: "Credentials are exposed",
    component: "secrets",
    summary: `${leaks.length} ${leaks.length === 1 ? "credential is" : "credentials are"} readable outside your servers. Whoever finds ${leaks.length === 1 ? "it" : "them"} can act as your app: spend on your accounts, read your data, or both.`,
    findings: leaks,
    blast: [...new Set(leaks.flatMap((f) => [label(f.component, dna), ...blastRadius(f.component, dna)]))].slice(0, 6),
    known: leaks.map((f) => `${f.evidence[0].value} (${f.evidence[0].source})`),
    unknown: ["Whether anyone has already used them. Check usage in each provider's dashboard."],
    next: [
      "Rotate each key in its provider dashboard first. Removing it from code does not revoke it.",
      "Store the new key as a server-only environment variable on the host.",
      "Redeploy, then re-run this scan to confirm nothing is shipped to the browser.",
    ],
  });

  // 3. Production is not running what the code says.
  const drift = take((f) => f.kind === "drift");
  push({
    id: "inc:drift",
    title: "Production does not match the code",
    component: "frontend",
    summary: `${drift.length} ${drift.length === 1 ? "route that exists" : "routes that exist"} in the ${dna?.repo.branch ?? "main"} branch ${drift.length === 1 ? "is" : "are"} missing on the live site. Either the latest code was never deployed, or part of it failed to build.`,
    findings: drift,
    blast: drift.map((f) => f.id.replace("journey:", "")).slice(0, 6),
    known: [...drift.slice(0, 5).map((f) => `${f.evidence[0].label}: ${f.evidence[0].value}`), ...(commitLine ? [commitLine] : [])],
    unknown: ["When production was last deployed. The host's deployment list will say.", "Whether these routes are meant to be private."],
    next: ["Check the host's latest deployment and its build log.", "Redeploy the main branch, then re-run this scan."],
  });

  // 3b. Jobs that keep the app's data and backups fresh.
  const jobs = take((f) => f.kind === "automation");
  push({
    id: "inc:automation",
    title: jobs.some((f) => f.id.startsWith("automation:failing") || f.id.startsWith("automation:disabled")) ? "A scheduled job has stopped doing its work" : "Scheduled jobs are at risk",
    component: "ci",
    summary: `${jobs.length} ${jobs.length === 1 ? "problem" : "problems"} with the automation that runs between deploys. Nothing looks broken on the site, but whatever these jobs refresh is going stale.`,
    findings: jobs,
    blast: ["Data the jobs refresh", "Anything published on a schedule"],
    known: jobs.map((f) => f.evidence.map((e) => `${e.label}: ${e.value}`).join("; ")),
    unknown: ["Why the run failed. Open the run log linked in the evidence."],
    next: ["Open the latest failed run and read the first error.", "Re-run the job after the fix, then re-run this scan."],
  });

  // 4. Dated failures: certificate, domain, runtime and framework support.
  const clock = take((f) => (f.kind === "expiry" || f.kind === "tls" || f.kind === "eol") && SEVERITY_RANK[f.severity] >= 2);
  const nearest = clock.filter((f) => f.due).sort((a, b) => a.due!.localeCompare(b.due!))[0];
  push({
    id: "inc:clock",
    title: nearest ? "Something has an end date coming" : "HTTPS is not fully in place",
    component: nearest?.component ?? "domain",
    summary: nearest
      ? `${clock.length} dated ${clock.length === 1 ? "failure is" : "failures are"} on the calendar. The nearest: ${nearest.title}.`
      : "Visitors can reach the site without encryption.",
    findings: clock,
    blast: ["Every page and API route"],
    known: clock.map((f) => f.evidence.map((e) => `${e.label}: ${e.value} (${e.source})`).join("; ")),
    unknown: ["Whether auto-renewal is switched on at the registrar."],
    next: clock.map((f) => (f.kind === "eol" ? `Plan the upgrade: ${f.detail}` : f.detail)).slice(0, 3),
  });

  // 5. Decaying third-party code, grouped by the part of the app it sits under.
  const decayKinds = new Set(["vulnerability", "deprecated", "outdated"]);
  const decayByComponent = new Map<string, Finding[]>();
  for (const f of take((f) => decayKinds.has(f.kind)))
    decayByComponent.set(f.component, [...(decayByComponent.get(f.component) ?? []), f]);
  for (const [component, fs] of [...decayByComponent].sort((a, b) => SEVERITY_RANK[top(b[1])] - SEVERITY_RANK[top(a[1])])) {
    const vulns = fs.filter((f) => f.kind === "vulnerability");
    const name = label(component, dna);
    const generic = component === "dependencies";
    push({
      id: `inc:decay:${component}`,
      title: generic
        ? vulns.length
          ? "Third-party code has known holes"
          : "Third-party code is aging"
        : `${name} depends on ${vulns.length ? "vulnerable" : "aging"} code`,
      component,
      summary: `${vulns.length ? `${vulns.length} ${vulns.length === 1 ? "package has" : "packages have"} published vulnerabilities` : ""}${
        vulns.length && fs.length > vulns.length ? ", and " : ""
      }${fs.length > vulns.length ? `${fs.length - vulns.length} more ${fs.length - vulns.length === 1 ? "is" : "are"} deprecated or far behind` : ""}.`,
      findings: fs,
      blast: generic ? [] : [name, ...blastRadius(component, dna)].slice(0, 6),
      known: fs.slice(0, 6).map((f) => f.title),
      unknown: ["Whether the vulnerable code paths are reachable in this app. Upgrading removes the question."],
      next: [
        vulns.some((v) => v.repairIds?.length) ? "Apply the prepared upgrade patch, reinstall, and run the app once." : "Upgrade the listed packages one at a time.",
        "Re-run this scan to confirm the vulnerabilities are gone.",
      ],
    });
  }

  // 6. Browser protections.
  const shields = take((f) => f.kind === "headers");
  push({
    id: "inc:shields",
    title: "Browser protections are switched off",
    component: "hosting",
    summary: "These cost nothing to turn on and block whole classes of attack, such as clickjacking and protocol downgrades.",
    findings: shields,
    blast: ["Every page"],
    known: shields.flatMap((f) => f.evidence.map((e) => `${e.label}: ${e.value}`)),
    unknown: [],
    next: ["Apply the prepared headers patch and redeploy.", "Re-run this scan to see them take effect."],
  });

  // 7. Could anyone else recover this app?
  const recovery = take((f) => f.kind === "handover" || f.kind === "recovery");
  push({
    id: "inc:recovery",
    title: recovery.length >= 3 ? "Nobody else could recover this app" : "Recovery has gaps",
    component: "ci",
    summary: `${recovery.length} ${recovery.length === 1 ? "gap stands" : "gaps stand"} between this app and a clean rebuild by someone who didn't write it.`,
    findings: recovery,
    blast: [],
    known: recovery.map((f) => f.title),
    unknown: ["Whether backups exist outside the repository. Check the database provider's backup settings."],
    next: ["Work through the prepared patches, starting with the settings file.", "Read the generated handover runbook and keep it in the repo."],
  });

  // 8. Whatever is left.
  const rest = take(() => true).filter((f) => SEVERITY_RANK[f.severity] >= 1);
  push({
    id: "inc:experience",
    title: "Visitors hit rough edges",
    component: "frontend",
    summary: `${rest.length} smaller ${rest.length === 1 ? "problem" : "problems"} that visitors notice.`,
    findings: rest,
    blast: [],
    known: rest.map((f) => f.title),
    unknown: [],
    next: rest.map((f) => f.detail).slice(0, 3),
  });

  return incidents.sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity]);
}

export function timeline(findings: Finding[], scannedAt: number): TimelineEvent[] {
  return findings
    .filter((f) => f.due)
    .map((f) => ({
      date: f.due!,
      days: daysUntil(f.due!, scannedAt),
      title: f.title,
      severity: f.severity,
      findingId: f.id,
      source: f.evidence[f.evidence.length - 1]?.source ?? "",
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** The nearest dated failure that hasn't happened yet. Auto-renewing certificates don't count. */
export function runway(events: TimelineEvent[]): Report["runway"] {
  const next = events.find((e) => e.days >= 0 && e.severity !== "info");
  return next ? { days: next.days, date: next.date, title: next.title, findingId: next.findingId } : null;
}

export function checks(findings: Finding[], dna: Dna | null, vitals: Vitals | null, workflows: Workflow[] = []): Report["checks"] {
  const none = (pred: (f: Finding) => boolean) => !findings.some(pred);
  const out: Report["checks"] = [];
  if (vitals) {
    out.push(
      { name: "Homepage answers", passed: none((f) => f.kind === "availability"), detail: vitals.status ? `${vitals.status} in ${vitals.ms} ms` : vitals.error ?? "" },
      { name: "Valid HTTPS certificate", passed: !!vitals.tls && vitals.tls.daysLeft >= 0, detail: vitals.tls ? `until ${vitals.tls.validTo.slice(0, 10)}` : "none presented" },
      { name: "HTTP upgrades to HTTPS", passed: vitals.httpsRedirect !== false, detail: vitals.httpsRedirect === null ? "not testable" : vitals.httpsRedirect ? "redirects" : "no redirect" },
      { name: "No credentials in the browser", passed: none((f) => f.id.startsWith("leak:bundle")), detail: `${vitals.bundles.length} scripts scanned` },
      { name: "Browser protections on", passed: vitals.headers.every((h) => h.present), detail: `${vitals.headers.filter((h) => h.present).length} of ${vitals.headers.length}` },
      { name: "Code routes live in production", passed: none((f) => f.kind === "drift"), detail: `${vitals.journeys.filter((j) => j.origin === "code").length} routes checked` },
    );
    if (vitals.journeys.some((j) => j.origin === "user"))
      out.push({ name: "Your journeys pass", passed: vitals.journeys.filter((j) => j.origin === "user").every((j) => j.ok), detail: `${vitals.journeys.filter((j) => j.origin === "user" && j.ok).length} of ${vitals.journeys.filter((j) => j.origin === "user").length}` });
  }
  if (dna) {
    out.push(
      { name: "No credentials in the repository", passed: none((f) => f.id.startsWith("leak:repo") || f.id === "leak:envfile"), detail: "source and tree scanned" },
      { name: "No known vulnerable packages", passed: none((f) => f.kind === "vulnerability"), detail: `${dna.deps.length} packages checked against OSV` },
      { name: "No end of life within 180 days", passed: none((f) => f.kind === "eol" && f.severity !== "low"), detail: "runtime and framework, from endoflife.date" },
      { name: "Settings documented", passed: none((f) => f.id === "handover:env"), detail: `${dna.envVars.length} variables found` },
      { name: "Database structure versioned", passed: none((f) => f.id === "handover:migrations"), detail: dna.migrations ?? "no database" },
      { name: "Repeatable installs", passed: !!dna.lockfile, detail: dna.lockfile ?? "no lockfile" },
      { name: "Automated tests", passed: dna.hasTests, detail: dna.hasTests ? "present" : "none found" },
    );
    if (workflows.length)
      out.push({ name: "Scheduled jobs succeeding", passed: none((f) => f.kind === "automation" && f.severity !== "low"), detail: `${workflows.length} workflows checked` });
  }
  return out;
}
