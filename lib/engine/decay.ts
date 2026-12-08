import { daysUntil, getJson, pool } from "./http";
import type { Dep, Dna, Finding, Severity } from "./types";

const major = (v: string) => parseInt(v.split(".")[0], 10);

function cmp(a: string, b: string) {
  const pa = a.split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const pb = b.split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
}

/** Which DNA node a package belongs to, so a dependency failure lands on the right part of the app. */
export function componentFor(dep: string, dna: Dna): string {
  const byName: [RegExp, string][] = [
    [/stripe|razorpay|lemonsqueezy|paypal/, "payments"],
    [/prisma|drizzle|kysely|typeorm|sequelize/, "orm"],
    [/supabase|^pg$|postgres|mongo|mysql|redis|neon|firebase|libsql/, "database"],
    [/clerk|next-auth|@auth\/|lucia|better-auth|passport|jsonwebtoken|bcrypt/, "auth"],
    [/openai|anthropic|@google\/gen|langchain|^ai$|groq|replicate/, "ai"],
    [/resend|sendgrid|postmark|nodemailer/, "email"],
    [/aws-sdk|@vercel\/blob|uploadthing|cloudinary/, "storage"],
  ];
  for (const [re, kind] of byName)
    // An ORM without its own node belongs with the database; everything else keeps its own kind.
    if (re.test(dep)) return (dna.nodes.find((n) => n.kind === kind) ?? (kind === "orm" ? dna.nodes.find((n) => n.kind === "database") : undefined))?.id ?? kind;
  return "dependencies";
}

interface OsvVuln {
  id: string;
  summary?: string;
  aliases?: string[];
  published?: string;
  database_specific?: { severity?: string };
  affected?: { package?: { name: string; ecosystem: string }; ranges?: { events: { fixed?: string }[] }[] }[];
}

const OSV_SEV: Record<string, Severity> = { CRITICAL: "critical", HIGH: "high", MODERATE: "medium", MEDIUM: "medium", LOW: "low" };

export async function vulnerabilities(dna: Dna): Promise<Finding[]> {
  const deps = dna.deps.slice(0, 400);
  if (!deps.length) return [];
  const batch = await fetch("https://api.osv.dev/v1/querybatch", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      queries: deps.map((d) => ({ package: { name: d.name, ecosystem: d.ecosystem }, version: d.version })),
    }),
    signal: AbortSignal.timeout(15_000),
  })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  if (!batch?.results) return [];

  const affected: { dep: Dep; ids: string[] }[] = [];
  batch.results.forEach((r: { vulns?: { id: string }[] }, i: number) => {
    if (r.vulns?.length) affected.push({ dep: deps[i], ids: r.vulns.map((v) => v.id) });
  });

  const ids = [...new Set(affected.flatMap((a) => a.ids))].slice(0, 60);
  const details = new Map<string, OsvVuln>();
  await pool(ids, 12, async (id) => {
    const v = await getJson<OsvVuln>(`https://api.osv.dev/v1/vulns/${id}`);
    if (v) details.set(id, v);
  });

  return affected.map(({ dep, ids }) => {
    const vulns = ids.map((id) => details.get(id)).filter((v): v is OsvVuln => !!v);
    let severity: Severity = "medium";
    let fixed: string | null = null;
    for (const v of vulns) {
      const s = OSV_SEV[(v.database_specific?.severity ?? "").toUpperCase()];
      if (s && (s === "critical" || (s === "high" && severity !== "critical"))) severity = s;
      // Smallest fix above the installed version, same major line when one exists
      const candidates = (v.affected ?? [])
        .filter((a) => a.package?.name === dep.name)
        .flatMap((a) => (a.ranges ?? []).flatMap((r) => r.events.map((e) => e.fixed)))
        .filter((f): f is string => !!f && cmp(f, dep.version) > 0)
        .sort(cmp);
      const pick = candidates.find((f) => major(f) === major(dep.version)) ?? candidates[0];
      if (pick && (!fixed || cmp(pick, fixed) > 0)) fixed = pick;
    }
    if (dep.dev && severity !== "critical") severity = severity === "high" ? "medium" : "low";
    const named = vulns.slice(0, 4).map((v) => {
      const cve = v.aliases?.find((a) => a.startsWith("CVE-"));
      return {
        label: cve ?? v.id,
        value: v.summary ?? "No summary published",
        source: "osv.dev",
        url: `https://osv.dev/vulnerability/${v.id}`,
      };
    });
    return {
      id: `vuln:${dep.ecosystem}:${dep.name}`,
      kind: "vulnerability",
      title: `${dep.name}@${dep.version} has ${ids.length} known ${ids.length === 1 ? "vulnerability" : "vulnerabilities"}`,
      detail: fixed
        ? `Fixed in ${dep.name}@${fixed}. ${dep.exact ? "Version read from the lockfile." : "Version inferred from the manifest range; the installed version may be newer."}`
        : `No fixed version published yet. ${dep.dev ? "Only used in development, so production exposure is lower." : ""}`,
      severity,
      component: componentFor(dep.name, dna),
      evidence: [{ label: "Installed", value: `${dep.name}@${dep.version}`, source: dep.manifest }, ...named],
      meta: fixed ? { fixedIn: fixed, package: dep.name, manifest: dep.manifest } : undefined,
    } satisfies Finding;
  });
}

interface NpmManifest {
  version: string;
  deprecated?: string;
}

export async function staleness(dna: Dna): Promise<Finding[]> {
  const prod = dna.deps.filter((d) => d.ecosystem === "npm" && !d.dev).slice(0, 40);
  const out: Finding[] = [];
  await pool(prod, 12, async (d) => {
    const enc = d.name.replace("/", "%2F");
    const [current, latest] = await Promise.all([
      getJson<NpmManifest>(`https://registry.npmjs.org/${enc}/${d.version}`, { timeout: 8000 }),
      getJson<NpmManifest>(`https://registry.npmjs.org/${enc}/latest`, { timeout: 8000 }),
    ]);
    if (current?.deprecated)
      out.push({
        id: `deprecated:${d.name}`,
        kind: "deprecated",
        title: `${d.name} is deprecated by its maintainers`,
        detail: "Deprecated packages stop receiving fixes. Plan a replacement before the next vulnerability lands.",
        severity: "medium",
        component: componentFor(d.name, dna),
        evidence: [
          { label: "Installed", value: `${d.name}@${d.version}`, source: d.manifest },
          { label: "Maintainer notice", value: current.deprecated.slice(0, 200), source: "registry.npmjs.org" },
        ],
      });
    if (latest && major(latest.version) - major(d.version) >= 2) {
      const behind = major(latest.version) - major(d.version);
      out.push({
        id: `behind:${d.name}`,
        kind: "outdated",
        title: `${d.name} is ${behind} major versions behind`,
        detail: `Installed ${d.version}, latest ${latest.version}. Each skipped major makes the eventual upgrade harder and riskier.`,
        severity: behind >= 3 ? "medium" : "low",
        component: componentFor(d.name, dna),
        evidence: [
          { label: "Installed", value: d.version, source: d.manifest },
          { label: "Latest", value: latest.version, source: "registry.npmjs.org" },
        ],
      });
    }
  });
  return out;
}

interface EolCycle {
  cycle: string;
  eol: string | boolean;
  lts?: boolean | string;
  latest?: string;
}

/** End-of-life dates for the runtime and framework, from endoflife.date. */
export async function endOfLife(dna: Dna): Promise<{ findings: Finding[]; nodeLts: string | null }> {
  const findings: Finding[] = [];
  let nodeLts: string | null = null;

  const check = async (product: string, label: string, version: string, source: string, component: string) => {
    const cycles = await getJson<EolCycle[]>(`https://endoflife.date/api/${product}.json`);
    if (!cycles) return null;
    const v = version.replace(/^[^\d]*/, "");
    const c =
      cycles.find((c) => v === c.cycle || v.startsWith(c.cycle + ".")) ??
      cycles.find((c) => String(major(v)) === c.cycle);
    if (!c || typeof c.eol !== "string") return cycles;
    const days = daysUntil(c.eol);
    if (days > 540) return cycles;
    // The smallest safe move: the oldest release (LTS when the product has them) with over a year of fixes left.
    const ok = (x: EolCycle) => (typeof x.eol === "string" ? daysUntil(x.eol) > 365 : x.eol === false);
    const supported = [...cycles].reverse().find((x) => ok(x) && (x.lts !== undefined ? !!x.lts : true)) ?? cycles.find(ok);
    findings.push({
      id: `eol:${product}`,
      kind: "eol",
      title:
        days < 0
          ? `${label} ${c.cycle} stopped receiving security fixes ${-days} days ago`
          : `${label} ${c.cycle} stops receiving security fixes in ${days} days`,
      detail: `After end of life, newly found security holes in ${label} ${c.cycle} are not patched.${
        supported ? ` Move to ${label} ${supported.cycle}.` : ""
      }`,
      severity: days < 0 ? "high" : days < 90 ? "high" : days < 180 ? "medium" : "low",
      component,
      due: c.eol,
      evidence: [
        { label: "In use", value: `${label} ${v}`, source },
        { label: "End of life", value: c.eol, source: "endoflife.date", url: `https://endoflife.date/${product}` },
      ],
    });
    return cycles;
  };

  const jobs: Promise<unknown>[] = [];
  const runtime = dna.nodes.find((n) => n.kind === "runtime");
  if (dna.nodeVersion) {
    jobs.push(
      check("nodejs", "Node.js", dna.nodeVersion.value.match(/\d+/)?.[0] ?? "", dna.nodeVersion.source, runtime?.id ?? "runtime").then(
        (cycles) => {
          // The oldest LTS with over a year of fixes left: the smallest safe upgrade.
          const lts = [...((cycles as EolCycle[] | null) ?? [])].reverse().find((c) => c.lts && typeof c.eol === "string" && daysUntil(c.eol) > 365);
          nodeLts = lts?.cycle ?? null;
        },
      ),
    );
  } else {
    jobs.push(
      getJson<EolCycle[]>("https://endoflife.date/api/nodejs.json").then((cycles) => {
        nodeLts = [...(cycles ?? [])].reverse().find((c) => c.lts && typeof c.eol === "string" && daysUntil(c.eol) > 365)?.cycle ?? null;
      }),
    );
  }
  const products: Record<string, string> = {
    next: "nextjs",
    nuxt: "nuxt",
    "@angular/core": "angular",
    vue: "vue",
    react: "react",
    svelte: "svelte",
    django: "django",
  };
  const fw = dna.nodes.find((n) => n.kind === "framework");
  for (const d of dna.deps) {
    const product = products[d.name];
    if (!product || d.dev) continue;
    if (product === "react" && fw && fw.name !== "React") continue;
    jobs.push(check(product, d.name === "next" ? "Next.js" : d.name, d.version, d.manifest, fw?.id ?? "framework"));
  }
  await Promise.all(jobs);
  return { findings, nodeLts };
}
