import { pool } from "./http";
import type { RepoSnapshot } from "./github";
import type { Dep, Dna, DnaNode, NodeKind, Route } from "./types";

type Sig = [RegExp, NodeKind, string];

/** Package name → what it tells us about the app. Order matters within a kind: first match wins. */
const PACKAGE_SIGNS: Sig[] = [
  [/^next$/, "framework", "Next.js"],
  [/^nuxt$/, "framework", "Nuxt"],
  [/^@sveltejs\/kit$/, "framework", "SvelteKit"],
  [/^@remix-run\/(react|node)$/, "framework", "Remix"],
  [/^astro$/, "framework", "Astro"],
  [/^gatsby$/, "framework", "Gatsby"],
  [/^@angular\/core$/, "framework", "Angular"],
  [/^@nestjs\/core$/, "framework", "NestJS"],
  [/^react-scripts$/, "framework", "Create React App"],
  [/^expo$/, "framework", "Expo"],
  [/^express$/, "framework", "Express"],
  [/^fastify$/, "framework", "Fastify"],
  [/^hono$/, "framework", "Hono"],
  [/^vue$/, "framework", "Vue"],
  [/^svelte$/, "framework", "Svelte"],
  [/^react$/, "framework", "React"],
  [/^django$/i, "framework", "Django"],
  [/^fastapi$/i, "framework", "FastAPI"],
  [/^flask$/i, "framework", "Flask"],
  [/^streamlit$/i, "framework", "Streamlit"],
  [/^vite$/, "framework", "Vite"],

  [/^@supabase\/(supabase-js|ssr|auth-helpers-nextjs)$/, "database", "Supabase"],
  [/^supabase$/i, "database", "Supabase"],
  [/^@neondatabase\/serverless$/, "database", "Neon"],
  [/^@vercel\/postgres$/, "database", "Vercel Postgres"],
  [/^@planetscale\/database$/, "database", "PlanetScale"],
  [/^(firebase|firebase-admin)$/, "database", "Firebase"],
  [/^@libsql\/client$/, "database", "Turso"],
  [/^convex$/, "database", "Convex"],
  [/^(mongoose|mongodb|pymongo)$/, "database", "MongoDB"],
  [/^mysql2$/, "database", "MySQL"],
  [/^(pg|postgres|psycopg2|psycopg2-binary|asyncpg)$/, "database", "PostgreSQL"],
  [/^(@upstash\/redis|ioredis|redis|@vercel\/kv)$/, "database", "Redis"],

  [/^(@prisma\/client|prisma)$/, "orm", "Prisma"],
  [/^drizzle-orm$/, "orm", "Drizzle"],
  [/^typeorm$/, "orm", "TypeORM"],
  [/^sequelize$/, "orm", "Sequelize"],
  [/^kysely$/, "orm", "Kysely"],
  [/^sqlalchemy$/i, "orm", "SQLAlchemy"],

  [/^@clerk\//, "auth", "Clerk"],
  [/^(next-auth|@auth\/core)$/, "auth", "Auth.js"],
  [/^better-auth$/, "auth", "Better Auth"],
  [/^lucia$/, "auth", "Lucia"],
  [/^@kinde-oss\//, "auth", "Kinde"],
  [/^@supabase\/(ssr|auth-helpers-nextjs)$/, "auth", "Supabase Auth"],
  [/^passport$/, "auth", "Passport"],

  [/^(stripe|@stripe\/stripe-js)$/, "payments", "Stripe"],
  [/^razorpay$/, "payments", "Razorpay"],
  [/^@lemonsqueezy\//, "payments", "Lemon Squeezy"],
  [/^@paypal\//, "payments", "PayPal"],

  [/^@anthropic-ai\/sdk$|^anthropic$/, "ai", "Anthropic"],
  [/^openai$/, "ai", "OpenAI"],
  [/^(@google\/generative-ai|@google\/genai|google-generativeai)$/, "ai", "Gemini"],
  [/^ai$/, "ai", "Vercel AI SDK"],
  [/^(langchain|@langchain\/core)$/, "ai", "LangChain"],
  [/^groq-sdk$/, "ai", "Groq"],
  [/^replicate$/, "ai", "Replicate"],

  [/^resend$/, "email", "Resend"],
  [/^@sendgrid\/mail$/, "email", "SendGrid"],
  [/^postmark$/, "email", "Postmark"],
  [/^nodemailer$/, "email", "Nodemailer"],

  [/^@aws-sdk\/client-s3$|^boto3$/, "storage", "AWS S3"],
  [/^@vercel\/blob$/, "storage", "Vercel Blob"],
  [/^uploadthing$/, "storage", "UploadThing"],
  [/^cloudinary$/, "storage", "Cloudinary"],

  [/^@sentry\//, "monitoring", "Sentry"],
  [/^logrocket$/, "monitoring", "LogRocket"],
  [/^@vercel\/analytics$/, "analytics", "Vercel Analytics"],
  [/^posthog-js$/, "analytics", "PostHog"],
  [/^mixpanel-browser$/, "analytics", "Mixpanel"],

  [/^tailwindcss$/, "styling", "Tailwind CSS"],
  [/^styled-components$/, "styling", "styled-components"],
  [/^@mui\/material$/, "styling", "Material UI"],
  [/^@chakra-ui\/react$/, "styling", "Chakra UI"],
];

const FILE_SIGNS: [RegExp, NodeKind, string][] = [
  [/^vercel\.json$/, "hosting", "Vercel"],
  [/^netlify\.toml$/, "hosting", "Netlify"],
  [/^render\.yaml$/, "hosting", "Render"],
  [/^fly\.toml$/, "hosting", "Fly.io"],
  [/^railway\.(json|toml)$/, "hosting", "Railway"],
  [/^wrangler\.(toml|jsonc?)$/, "hosting", "Cloudflare"],
  [/^firebase\.json$/, "hosting", "Firebase Hosting"],
  [/^Procfile$/, "hosting", "Heroku"],
  [/^amplify\.yml$/, "hosting", "AWS Amplify"],
  [/^(.*\/)?Dockerfile$/, "hosting", "Docker"],
  [/^supabase\/config\.toml$/, "database", "Supabase"],
  [/^prisma\/schema\.prisma$|\/prisma\/schema\.prisma$/, "orm", "Prisma"],
  [/^\.github\/workflows\/.+\.ya?ml$/, "ci", "GitHub Actions"],
  [/^\.gitlab-ci\.yml$/, "ci", "GitLab CI"],
  [/^\.circleci\/config\.yml$/, "ci", "CircleCI"],
];

const SKIP = /(^|\/)(node_modules|\.next|dist|build|out|vendor|\.git|coverage|\.venv|venv)\//;
const SOURCE = /\.(tsx?|jsx?|mjs|cjs|py|svelte|vue|astro)$/;

function stripRange(range: string) {
  const m = range.match(/(\d+)(?:\.(\d+|x|\*))?(?:\.(\d+|x|\*))?([-+][\w.]+)?/);
  if (!m) return null;
  const n = (s?: string) => (s && /^\d+$/.test(s) ? s : "0");
  return `${m[1]}.${n(m[2])}.${n(m[3])}${m[4] ?? ""}`;
}

/** Exact installed versions from lockfiles, when present. */
async function lockVersions(snap: RepoSnapshot, dir: string): Promise<{ file: string | null; map: Map<string, string> }> {
  const map = new Map<string, string>();
  const at = (f: string) => (dir ? `${dir}/${f}` : f);
  const has = (f: string) => snap.paths.includes(at(f)) || snap.paths.includes(f);
  const pick = (f: string) => (snap.paths.includes(at(f)) ? at(f) : f);

  if (has("package-lock.json")) {
    const file = pick("package-lock.json");
    const text = await snap.read(file);
    try {
      const lock = JSON.parse(text ?? "{}");
      for (const [k, v] of Object.entries<{ version?: string }>(lock.packages ?? {})) {
        const m = k.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)$/);
        if (m && v.version) map.set(m[1], v.version);
      }
      for (const [k, v] of Object.entries<{ version?: string }>(lock.dependencies ?? {}))
        if (!map.has(k) && v.version) map.set(k, v.version);
    } catch {}
    return { file, map };
  }
  if (has("pnpm-lock.yaml")) {
    const file = pick("pnpm-lock.yaml");
    const text = (await snap.read(file)) ?? "";
    for (const m of text.matchAll(/^\s{6}'?((?:@[\w.-]+\/)?[\w.-]+)'?:\n\s{8}specifier: .+\n\s{8}version: ([\d][^\s(]*)/gm))
      map.set(m[1], m[2]);
    return { file, map };
  }
  if (has("yarn.lock")) {
    const file = pick("yarn.lock");
    const text = (await snap.read(file)) ?? "";
    for (const m of text.matchAll(/^"?((?:@[\w.-]+\/)?[\w.-]+)@[^\n]*:\n\s+version:? "?([\d][^"\s]*)/gm))
      if (!map.has(m[1])) map.set(m[1], m[2]);
    return { file, map };
  }
  for (const f of ["bun.lockb", "bun.lock"]) if (has(f)) return { file: pick(f), map };
  return { file: null, map };
}

function routeFromFile(path: string): Route | null {
  let m = path.match(/^(?:src\/)?app\/(.*?)(?:\/)?(page|route)\.(tsx?|jsx?|mdx)$/);
  if (m) {
    const segs = m[1]
      .split("/")
      .filter((s) => s && !/^\(.*\)$/.test(s) && !s.startsWith("@") && !s.startsWith("_"));
    return { path: "/" + segs.join("/"), kind: m[2] === "route" ? "api" : "page", file: path };
  }
  m = path.match(/^(?:src\/)?pages\/(.*)\.(tsx?|jsx?|mdx?|astro|vue|svelte)$/);
  if (m && !/(^|\/)_(app|document|error)$/.test(m[1])) {
    const p = "/" + m[1].replace(/(^|\/)index$/, "");
    return { path: p.replace(/\/$/, "") || "/", kind: p.startsWith("/api") ? "api" : "page", file: path };
  }
  m = path.match(/^src\/routes\/(.*?)\/?\+(page|server)\.(svelte|ts|js)$/);
  if (m) {
    const segs = m[1].split("/").filter((s) => s && !/^\(.*\)$/.test(s));
    return { path: "/" + segs.join("/"), kind: m[2] === "server" ? "api" : "page", file: path };
  }
  return null;
}

function pythonDeps(text: string, manifest: string): Dep[] {
  const out: Dep[] = [];
  for (const line of text.split("\n")) {
    const m = line.trim().match(/^([A-Za-z0-9_.-]+)(?:\[[^\]]*\])?\s*(==|>=|~=)\s*([\w.]+)/);
    if (m) out.push({ name: m[1].toLowerCase(), version: m[3], exact: m[2] === "==", ecosystem: "PyPI", dev: false, manifest });
  }
  return out;
}

export async function buildDna(snap: RepoSnapshot): Promise<{ dna: Dna; sources: (readonly [string, string])[] }> {
  const paths = snap.paths.filter((p) => !SKIP.test(p));
  const nodes: DnaNode[] = [];
  const addNode = (kind: NodeKind, name: string, proof: string, version?: string) => {
    if (nodes.some((n) => n.kind === kind && n.name === name)) return;
    nodes.push({ id: `${kind}:${name.toLowerCase().replace(/\W+/g, "-")}`, kind, name, proof, version });
  };

  // Manifests: root first, then workspace packages, capped.
  const manifests = paths
    .filter((p) => /(^|\/)package\.json$/.test(p) && p.split("/").length <= 3)
    .sort((a, b) => a.split("/").length - b.split("/").length)
    .slice(0, 5);

  const deps: Dep[] = [];
  let lockfile: string | null = null;
  let nodeVersion: Dna["nodeVersion"] = null;

  for (const manifest of manifests) {
    const text = await snap.read(manifest);
    let pkg: Record<string, Record<string, string> | undefined> & { engines?: { node?: string } };
    try {
      pkg = JSON.parse(text ?? "");
    } catch {
      continue;
    }
    const dir = manifest.includes("/") ? manifest.slice(0, manifest.lastIndexOf("/")) : "";
    const lock = await lockVersions(snap, dir);
    lockfile ??= lock.file;
    if (!nodeVersion && pkg.engines?.node) nodeVersion = { value: pkg.engines.node, source: `${manifest} engines.node` };
    for (const [group, dev] of [["dependencies", false], ["devDependencies", true]] as const) {
      for (const [name, range] of Object.entries(pkg[group] ?? {})) {
        if (/^(workspace|file|link|git|github|https?):/.test(range)) continue;
        if (deps.some((d) => d.name === name && d.ecosystem === "npm")) continue;
        const locked = lock.map.get(name);
        const version = locked ?? stripRange(range);
        if (version) deps.push({ name, version, exact: !!locked, ecosystem: "npm", dev, manifest });
      }
    }
  }

  for (const f of paths.filter((p) => /(^|\/)requirements[\w-]*\.txt$/.test(p)).slice(0, 2)) {
    for (const d of pythonDeps((await snap.read(f)) ?? "", f))
      if (!deps.some((x) => x.name === d.name)) deps.push(d);
  }

  // What the app is made of
  for (const d of deps) {
    for (const [re, kind, name] of PACKAGE_SIGNS) {
      if (!re.test(d.name)) continue;
      if (kind === "framework" && nodes.some((n) => n.kind === "framework")) break;
      addNode(kind, name, `${d.manifest} → ${d.name}@${d.version}`, kind === "framework" ? d.version : undefined);
      break;
    }
  }
  for (const p of paths) for (const [re, kind, name] of FILE_SIGNS) if (re.test(p)) addNode(kind, name, p);

  const ts = deps.some((d) => d.name === "typescript") || paths.some((p) => p === "tsconfig.json");
  const py = deps.some((d) => d.ecosystem === "PyPI") || paths.some((p) => /\.py$/.test(p));
  if (ts) addNode("language", "TypeScript", "tsconfig.json");
  else if (deps.some((d) => d.ecosystem === "npm")) addNode("language", "JavaScript", "package.json");
  if (py) addNode("language", "Python", "*.py");

  // Runtime version
  for (const f of [".nvmrc", ".node-version"]) {
    if (!nodeVersion && paths.includes(f)) {
      const v = (await snap.read(f))?.trim();
      if (v) nodeVersion = { value: v, source: f };
    }
  }
  const dockerfile = paths.find((p) => /(^|\/)Dockerfile$/.test(p));
  if (!nodeVersion && dockerfile) {
    const m = (await snap.read(dockerfile))?.match(/FROM\s+node:(\d+)/i);
    if (m) nodeVersion = { value: m[1], source: `${dockerfile} FROM` };
  }
  if (nodeVersion) addNode("runtime", "Node.js", nodeVersion.source, nodeVersion.value);
  else if (deps.some((d) => d.ecosystem === "npm")) addNode("runtime", "Node.js", "package.json");

  // Read the files that reveal configuration and secrets
  const envExamples = paths.filter((p) => /(^|\/)\.env[\w.-]*\.(example|sample|template|dist)$|(^|\/)\.env\.example/.test(p));
  const priority = (p: string) =>
    (/(env|config|auth|stripe|supabase|db|prisma|middleware|server|api|lib|utils)/i.test(p) ? 0 : 1) +
    (/(test|spec|stories|__mocks__)/i.test(p) ? 5 : 0) +
    p.split("/").length * 0.1;
  const sources = paths
    .filter((p) => SOURCE.test(p) && !/\.d\.ts$/.test(p))
    .sort((a, b) => priority(a) - priority(b))
    .slice(0, 70);
  const contents = await pool([...envExamples, ...sources], 16, async (p) => [p, (await snap.read(p)) ?? ""] as const);
  const text = new Map(contents);

  const documented = new Set<string>();
  for (const f of envExamples)
    for (const m of (text.get(f) ?? "").matchAll(/^\s*(?:export\s+)?([A-Z][A-Z0-9_]+)\s*=/gm)) documented.add(m[1]);

  const used = new Map<string, Set<string>>();
  const ENV_RE =
    /(?:process\.env\.|import\.meta\.env\.|process\.env\[["']|os\.environ(?:\.get)?\(?\[?["']|os\.getenv\(["']|Deno\.env\.get\(["'])([A-Z][A-Z0-9_]{2,})/g;
  for (const f of sources)
    for (const m of (text.get(f) ?? "").matchAll(ENV_RE)) {
      if (["NODE_ENV", "VERCEL_ENV", "VERCEL_URL", "PORT", "CI"].includes(m[1])) continue;
      if (!used.has(m[1])) used.set(m[1], new Set());
      used.get(m[1])!.add(f);
    }
  const envVars = [...new Set([...used.keys(), ...documented])]
    .sort()
    .map((name) => ({ name, documented: documented.has(name), files: [...(used.get(name) ?? [])].slice(0, 3) }));

  // Services implied by env var names when no package said so
  const envSigns: [RegExp, NodeKind, string][] = [
    [/^STRIPE_/, "payments", "Stripe"],
    [/SUPABASE/, "database", "Supabase"],
    [/^DATABASE_URL$|^POSTGRES_/, "database", "PostgreSQL"],
    [/^OPENAI_/, "ai", "OpenAI"],
    [/^ANTHROPIC_/, "ai", "Anthropic"],
    [/^RESEND_/, "email", "Resend"],
    [/^CLERK_|_CLERK_/, "auth", "Clerk"],
    [/^SENTRY_/, "monitoring", "Sentry"],
  ];
  for (const v of envVars)
    for (const [re, kind, name] of envSigns)
      if (re.test(v.name) && !nodes.some((n) => n.kind === kind)) addNode(kind, name, `env ${v.name}`);

  const routes = paths
    .map(routeFromFile)
    .filter((r): r is Route => !!r)
    .sort((a, b) => a.path.localeCompare(b.path))
    .slice(0, 200);

  const migrations =
    paths.find((p) => /^(.*\/)?(supabase\/migrations|prisma\/migrations|drizzle|migrations|alembic\/versions)\//.test(p))?.replace(
      /\/[^/]+$/,
      "",
    ) ?? null;

  const dna: Dna = {
    repo: {
      owner: snap.owner,
      name: snap.name,
      branch: snap.branch,
      url: `https://github.com/${snap.owner}/${snap.name}`,
      description: snap.description,
      homepage: snap.homepage,
      stars: snap.stars,
      pushedAt: snap.pushedAt,
      archived: snap.archived,
    },
    nodes,
    envVars,
    routes,
    deps,
    commits: snap.commits,
    fileCount: paths.length,
    lockfile,
    hasTests: paths.some((p) => /(\.|\/)(test|spec)\.[jt]sx?$|(^|\/)(__tests__|tests?|e2e|cypress|playwright)\//.test(p)),
    ci: nodes.find((n) => n.kind === "ci")?.name ?? null,
    migrations,
    nodeVersion,
  };
  return { dna, sources: contents.filter(([p]) => !envExamples.includes(p)) };
}
