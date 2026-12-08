import tls from "node:tls";
import { daysUntil, get, getJson, pool } from "./http";
import { findSecrets } from "./secrets";
import type { Finding, Journey, Route, Severity, Vitals } from "./types";

const PROTECTIVE_HEADERS: { name: string; why: string }[] = [
  { name: "strict-transport-security", why: "forces browsers to stay on HTTPS" },
  { name: "content-security-policy", why: "limits which scripts may run, the main defence against injected code" },
  { name: "x-content-type-options", why: "stops browsers guessing file types" },
  { name: "x-frame-options", why: "stops other sites framing yours for clickjacking" },
  { name: "referrer-policy", why: "keeps full URLs from leaking to other sites" },
  { name: "permissions-policy", why: "switches off camera, mic and location access you don't use" },
];

const PLATFORM_DOMAINS =
  /\.(vercel\.app|netlify\.app|onrender\.com|fly\.dev|pages\.dev|workers\.dev|github\.io|herokuapp\.com|web\.app|firebaseapp\.com|railway\.app|replit\.app|lovable\.app|amplifyapp\.com|azurewebsites\.net|vercel\.sh|surge\.sh|glitch\.me)$/;
const TWO_LEVEL = /\.(co|com|org|net|ac|gov|edu)\.(uk|in|au|jp|br|nz|za|sg)$/;

export function normalizeUrl(input: string): string | null {
  try {
    const u = new URL(/^https?:\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`);
    if (!u.hostname.includes(".")) return null;
    return u.origin + (u.pathname === "/" ? "" : u.pathname.replace(/\/$/, ""));
  } catch {
    return null;
  }
}

function detectHost(h: Headers): string | null {
  const server = (h.get("server") ?? "").toLowerCase();
  if (h.get("x-vercel-id") || server === "vercel") return "Vercel";
  if (h.get("x-nf-request-id") || server.includes("netlify")) return "Netlify";
  if (h.get("rndr-id") || h.get("x-render-origin-server")) return "Render";
  if (h.get("fly-request-id")) return "Fly.io";
  if (server.includes("railway") || h.get("x-railway-request-id")) return "Railway";
  if (server.includes("github.com")) return "GitHub Pages";
  if (h.get("x-firebase-hosting") || server.includes("google frontend")) return "Google Cloud";
  if (h.get("x-amz-cf-id")) return "AWS CloudFront";
  if (h.get("cf-ray")) return "Cloudflare";
  return server ? server.split("/")[0] : null;
}

function certificate(host: string): Promise<Vitals["tls"]> {
  return new Promise((resolve) => {
    const socket = tls.connect({ host, port: 443, servername: host, timeout: 8000 }, () => {
      const c = socket.getPeerCertificate();
      socket.end();
      if (!c?.valid_to) return resolve(null);
      const validTo = new Date(c.valid_to).toISOString();
      const issuer = (Array.isArray(c.issuer?.O) ? c.issuer.O[0] : c.issuer?.O) ?? (c.issuer?.CN as string) ?? "Unknown";
      resolve({ validTo, issuer, daysLeft: daysUntil(validTo) });
    });
    socket.on("error", () => resolve(null));
    socket.on("timeout", () => {
      socket.destroy();
      resolve(null);
    });
  });
}

interface Rdap {
  events?: { eventAction: string; eventDate: string }[];
  entities?: { roles?: string[]; vcardArray?: [string, [string, object, string, string][]] }[];
}

async function domainExpiry(host: string): Promise<{ domain: Vitals["domain"]; note: string | null }> {
  if (PLATFORM_DOMAINS.test(host))
    return { domain: null, note: `Runs on a platform subdomain (${host.split(".").slice(-2).join(".")}). The platform owns the domain renewal.` };
  const labels = host.split(".");
  const name = labels.slice(TWO_LEVEL.test(host) ? -3 : -2).join(".");
  const data = await getJson<Rdap>(`https://rdap.org/domain/${name}`, { timeout: 8000 });
  const exp = data?.events?.find((e) => e.eventAction === "expiration")?.eventDate;
  if (!exp) return { domain: null, note: `The registry for ${name} does not publish an expiry date. Check it with your registrar.` };
  const registrar =
    data?.entities
      ?.find((e) => e.roles?.includes("registrar"))
      ?.vcardArray?.[1]?.find((f) => f[0] === "fn")?.[3] ?? null;
  return { domain: { name, expires: exp, registrar, daysLeft: daysUntil(exp) }, note: null };
}

async function status(url: string, method: "HEAD" | "GET" = "HEAD"): Promise<{ status: number | null; ms: number; body?: string }> {
  const t = Date.now();
  try {
    const res = await get(url, { method, redirect: "follow", timeout: 8000 });
    if (method === "HEAD" && (res.status === 405 || res.status === 501)) return status(url, "GET");
    const body = method === "GET" ? (await res.text()).slice(0, 400_000) : undefined;
    return { status: res.status, ms: Date.now() - t, body };
  } catch {
    return { status: null, ms: Date.now() - t };
  }
}

const expiryDue = (days: number): Severity => (days < 0 ? "critical" : days <= 7 ? "critical" : days <= 21 ? "high" : days <= 45 ? "medium" : "info");

export async function probe(
  url: string,
  codeRoutes: Route[],
  userJourneys: { name: string; path: string; expect?: string }[],
): Promise<{ vitals: Vitals; findings: Finding[] }> {
  const findings: Finding[] = [];
  const origin = new URL(url).origin;
  const host = new URL(url).hostname;
  const vitals: Vitals = {
    url,
    finalUrl: url,
    status: null,
    ms: null,
    redirects: [],
    title: null,
    host: null,
    httpsRedirect: null,
    tls: null,
    domain: null,
    domainNote: null,
    headers: [],
    embedRoute: codeRoutes.find((r) => /\/(embed|widget|iframe)(\/|$)/i.test(r.path))?.path ?? null,
    links: [],
    journeys: [],
    bundles: [],
    error: null,
  };

  // Front door: follow redirects by hand so the chain is on record.
  const t0 = Date.now();
  let res: Response | null = null;
  let current = url;
  try {
    for (let hop = 0; hop < 6; hop++) {
      res = await get(current, { redirect: "manual", timeout: 12_000 });
      const loc = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && loc) {
        vitals.redirects.push(`${res.status} ${current}`);
        current = new URL(loc, current).toString();
        continue;
      }
      break;
    }
  } catch (e) {
    vitals.error = e instanceof Error && e.name === "TimeoutError" ? "No response within 12 seconds" : "Could not connect";
  }
  vitals.ms = Date.now() - t0;
  vitals.finalUrl = current;

  const [cert, dom, plain] = await Promise.all([
    certificate(host),
    domainExpiry(host),
    get(`http://${host}/`, { redirect: "manual", timeout: 6000 }).catch(() => null),
  ]);
  vitals.tls = cert;
  vitals.domain = dom.domain;
  vitals.domainNote = dom.note;
  vitals.httpsRedirect = plain ? (plain.headers.get("location") ?? "").startsWith("https://") : null;

  if (!res || vitals.error) {
    findings.push({
      id: "live:down",
      kind: "availability",
      title: `${host} is not answering`,
      detail: "The live site did not respond. Visitors see an error or a blank page.",
      severity: "critical",
      component: "hosting",
      evidence: [{ label: "Request", value: `GET ${url}: ${vitals.error ?? "no response"}`, source: "live probe" }],
    });
  } else {
    vitals.status = res.status;
    vitals.host = detectHost(res.headers);
    const html = res.ok ? (await res.text()).slice(0, 2_000_000) : "";
    vitals.title = html.match(/<title[^>]*>([^<]{0,140})/i)?.[1]?.trim() ?? null;

    if (res.status >= 500)
      findings.push({
        id: "live:5xx",
        kind: "availability",
        title: `The homepage returns a server error (${res.status})`,
        detail: "The server is up but crashing on the first page visitors see.",
        severity: "critical",
        component: "hosting",
        evidence: [{ label: "Response", value: `GET ${current} → ${res.status} in ${vitals.ms} ms`, source: "live probe" }],
      });
    else if (res.status >= 400)
      findings.push({
        id: "live:4xx",
        kind: "availability",
        title: `The homepage returns ${res.status}`,
        detail: "Visitors are turned away at the front door.",
        severity: "high",
        component: "hosting",
        evidence: [{ label: "Response", value: `GET ${current} → ${res.status}`, source: "live probe" }],
      });

    if (vitals.ms > 3000 && res.ok)
      findings.push({
        id: "live:slow",
        kind: "performance",
        title: `The homepage took ${(vitals.ms / 1000).toFixed(1)} s to answer`,
        detail: "Slow first responses usually mean cold serverless starts, a slow database call during render, or a distant region.",
        severity: vitals.ms > 6000 ? "high" : "medium",
        component: "hosting",
        evidence: [{ label: "Time to response", value: `${vitals.ms} ms`, source: "live probe" }],
      });

    // Protective headers
    // Pages built to be embedded elsewhere must stay frameable, so don't demand framing protection there.
    const wanted = vitals.embedRoute ? PROTECTIVE_HEADERS.filter((h) => h.name !== "x-frame-options") : PROTECTIVE_HEADERS;
    vitals.headers = wanted.map(({ name }) => ({
      name,
      present: res!.headers.has(name) || (name === "x-frame-options" && /frame-ancestors/.test(res!.headers.get("content-security-policy") ?? "")),
      value: res!.headers.get(name),
    }));
    const missing = wanted.filter((h) => !vitals.headers.find((x) => x.name === h.name)?.present);
    if (missing.length)
      findings.push({
        id: "headers:missing",
        kind: "headers",
        title: `${missing.length} of ${wanted.length} browser protections are switched off`,
        detail:
          missing.map((m) => `${m.name} ${m.why}`).join("; ") +
          "." +
          (vitals.embedRoute ? ` Framing protection is not expected because the code has embeddable pages (${vitals.embedRoute}).` : ""),
        severity: missing.some((m) => m.name === "content-security-policy" || m.name === "strict-transport-security") ? "medium" : "low",
        component: "hosting",
        evidence: missing.map((m) => ({ label: m.name, value: "absent", source: `response headers of ${current}` })),
      });

    // Secrets shipped to the browser: HTML first, then the app's own scripts.
    const scripts = [...html.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)]
      .map((m) => new URL(m[1], current).toString())
      .filter((s) => s.startsWith(origin))
      .slice(0, 10);
    const leaks: { where: string; label: string; masked: string; component: string }[] = [];
    for (const h of findSecrets(html)) leaks.push({ where: current, ...h });
    await pool(scripts, 5, async (s) => {
      try {
        const r = await get(s, { timeout: 8000 });
        const body = await r.text();
        vitals.bundles.push({ url: s, bytes: body.length });
        for (const h of findSecrets(body.slice(0, 4_000_000))) leaks.push({ where: s, ...h });
      } catch {}
    });
    for (const l of leaks)
      findings.push({
        id: `leak:bundle:${l.label.toLowerCase().replace(/\W+/g, "-")}`,
        kind: "secret",
        title: `${l.label} is readable by anyone who opens the site`,
        detail: "It ships inside the JavaScript sent to every visitor. Rotate it now, then move it to a server-only variable.",
        severity: "critical",
        component: l.component,
        evidence: [{ label: "Found in", value: `${l.masked} in ${l.where.replace(origin, "")}`, source: "live bundle scan" }],
      });

    // Links on the homepage
    const links = [
      ...new Set(
        [...html.matchAll(/<a[^>]+href=["']([^"'#]+)["']/gi)]
          .map((m) => {
            try {
              return new URL(m[1], current).toString();
            } catch {
              return "";
            }
          })
          .filter((h) => h.startsWith(origin)),
      ),
    ].slice(0, 20);
    vitals.links = await pool(links, 6, async (l) => ({ url: l, status: (await status(l)).status }));
    const broken = vitals.links.filter((l) => l.status === null || l.status >= 400);
    if (broken.length)
      findings.push({
        id: "links:broken",
        kind: "links",
        title: `${broken.length} ${broken.length === 1 ? "link" : "links"} on the homepage lead nowhere`,
        detail: "Visitors clicking these get an error page.",
        severity: broken.some((b) => (b.status ?? 500) >= 500) ? "high" : "medium",
        component: "frontend",
        evidence: broken.slice(0, 6).map((b) => ({ label: b.url.replace(origin, "") || "/", value: String(b.status ?? "no response"), source: "live probe" })),
      });
  }

  // Journeys: what the user said must work, then every static route the code declares.
  if (res && !vitals.error) {
    const fromCode = codeRoutes
      .filter((r) => !r.path.includes("[") && r.path !== "/" && !r.path.includes("*") && !userJourneys.some((u) => u.path === r.path))
      .filter((r) => !/\.(png|jpe?g|gif|ico|svg|webp|webmanifest|txt|xml|ics)$/i.test(r.path) && !/^\/(404|500)$/.test(r.path))
      .slice(0, 14)
      .map((r) => ({ name: `${r.kind === "api" ? "API" : "Page"} ${r.path}`, path: r.path, origin: "code" as const, kind: r.kind, file: r.file }));
    const fromUser = userJourneys.map((j) => ({ ...j, origin: "user" as const, kind: "page" as const, file: "" }));
    vitals.journeys = await pool([...fromUser, ...fromCode], 6, async (j): Promise<Journey> => {
      const target = new URL(j.path, origin).toString();
      const r = await status(target, "GET");
      const expect = "expect" in j ? j.expect : undefined;
      let ok: boolean;
      let note: string;
      if (r.status === null) [ok, note] = [false, "No response"];
      else if (r.status >= 500) [ok, note] = [false, "Server error"];
      else if (j.kind === "api") [ok, note] = [r.status !== 404, r.status === 404 ? "Declared in code, missing in production" : "Reachable"];
      else if (r.status === 404) [ok, note] = [false, j.origin === "code" ? "Declared in code, missing in production" : "Not found"];
      else if (r.status >= 400) [ok, note] = [j.origin === "code", "Needs sign-in or blocked"];
      else if (expect && !(r.body ?? "").toLowerCase().includes(expect.toLowerCase())) [ok, note] = [false, `Loaded, but "${expect}" is not on the page`];
      else [ok, note] = [true, expect ? `Found "${expect}"` : "Loaded"];
      return { name: j.name, path: j.path, expect, status: r.status, ms: r.ms, ok, note, origin: j.origin };
    });

    for (const j of vitals.journeys.filter((j) => !j.ok)) {
      const drift = j.note.startsWith("Declared in code");
      findings.push({
        id: `journey:${j.path}`,
        kind: drift ? "drift" : "journey",
        title: drift ? `${j.path} exists in the code but not on the live site` : `Journey "${j.name}" fails`,
        detail: drift
          ? "Production is running a different build from the main branch, or the route fails to build."
          : j.note,
        severity: (j.status ?? 500) >= 500 || j.status === null ? "high" : drift ? "medium" : "high",
        component: j.path.startsWith("/api") ? "api" : "frontend",
        evidence: [{ label: `GET ${j.path}`, value: `${j.status ?? "no response"}, ${j.note.toLowerCase()}`, source: "live probe" }],
      });
    }
  }

  if (vitals.httpsRedirect === false)
    findings.push({
      id: "tls:no-redirect",
      kind: "tls",
      title: "Plain http:// visits are not sent to https://",
      detail: "Anyone typing the address without https gets an unencrypted page.",
      severity: "medium",
      component: "domain",
      evidence: [{ label: `GET http://${host}/`, value: `no redirect to https`, source: "live probe" }],
    });

  if (cert)
    findings.push({
      id: "tls:expiry",
      kind: "expiry",
      title:
        cert.daysLeft < 0 ? "The HTTPS certificate has expired" : `The HTTPS certificate expires in ${cert.daysLeft} days`,
      detail:
        cert.daysLeft < 0
          ? "Browsers are showing visitors a full-page security warning."
          : `Issued by ${cert.issuer}. ${/let's encrypt|google trust|amazon|cloudflare/i.test(cert.issuer) ? "This issuer renews automatically on most platforms; the date matters only if renewal fails." : "Check that renewal is automated."}`,
      severity: expiryDue(cert.daysLeft),
      component: "domain",
      due: cert.validTo,
      evidence: [
        { label: "Valid until", value: cert.validTo.slice(0, 10), source: `TLS handshake with ${host}` },
        { label: "Issuer", value: cert.issuer, source: `TLS handshake with ${host}` },
      ],
    });
  else if (!vitals.error)
    findings.push({
      id: "tls:none",
      kind: "tls",
      title: "No valid HTTPS certificate was presented",
      detail: "Browsers will warn visitors or refuse to load the site.",
      severity: "critical",
      component: "domain",
      evidence: [{ label: "TLS handshake", value: "failed", source: `${host}:443` }],
    });

  if (vitals.domain)
    findings.push({
      id: "domain:expiry",
      kind: "expiry",
      title:
        vitals.domain.daysLeft < 0
          ? `${vitals.domain.name} registration has lapsed`
          : `${vitals.domain.name} registration ends in ${vitals.domain.daysLeft} days`,
      detail: "If the domain lapses, the whole app disappears and someone else can buy the name. Turn on auto-renew with the registrar.",
      severity: expiryDue(vitals.domain.daysLeft),
      component: "domain",
      due: vitals.domain.expires,
      evidence: [
        { label: "Expires", value: vitals.domain.expires.slice(0, 10), source: `RDAP registry record for ${vitals.domain.name}` },
        ...(vitals.domain.registrar ? [{ label: "Registrar", value: vitals.domain.registrar, source: "RDAP" }] : []),
      ],
    });

  return { vitals, findings };
}
