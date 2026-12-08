import { scan, ScanError } from "@/lib/engine/scan";
import { SEVERITY_RANK, type Severity } from "@/lib/engine/types";

export const maxDuration = 60;

/**
 * CI gate. Returns 200 when the app is healthy enough, 422 when it isn't,
 * so `curl --fail-with-body` fails the workflow and GitHub notifies the owner.
 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const fail = (q.get("fail") ?? "high") as Severity;
  const threshold = SEVERITY_RANK[fail] ?? 3;
  try {
    const token = req.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/)?.[1] ?? null;
    const r = await scan({ repo: q.get("repo"), url: q.get("url"), origin: new URL(req.url).origin, token });
    const blocking = r.findings.filter((f) => SEVERITY_RANK[f.severity] >= threshold && (!f.due || new Date(f.due) < new Date()));
    const soon = r.runway && r.runway.days <= 14 ? r.runway : null;
    const ok = !blocking.length && !soon;
    const lines = [
      `Post Deployed: ${ok ? "PASS" : "FAIL"} for ${r.input.repo ?? r.input.url}`,
      r.runway ? `Runway: ${r.runway.days} days until "${r.runway.title}"` : "Runway: no dated failures found",
      ...blocking.map((f) => `[${f.severity}] ${f.title}`),
      ...(soon ? [`[soon] ${soon.title}`] : []),
      `Full report: ${new URL(req.url).origin}/?repo=${encodeURIComponent(r.input.repo ?? "")}&url=${encodeURIComponent(r.input.url ?? "")}`,
    ];
    return new Response(lines.join("\n") + "\n", { status: ok ? 200 : 422, headers: { "content-type": "text/plain; charset=utf-8" } });
  } catch (e) {
    const msg = e instanceof ScanError ? e.message : "Scan failed";
    return new Response(`Post Deployed: ERROR ${msg}\n`, { status: e instanceof ScanError ? 400 : 500 });
  }
}
