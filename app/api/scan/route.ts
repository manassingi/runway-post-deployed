import { scan, ScanError } from "@/lib/engine/scan";
import { issue, passportsEnabled } from "@/lib/passport";
import { getSession } from "@/lib/session";

export const maxDuration = 60;

/** Streams newline-delimited JSON: stage events while the scan runs, then the report. */
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const token = getSession(req)?.token ?? null;
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (o: object) => controller.enqueue(enc.encode(JSON.stringify(o) + "\n"));
      try {
        const report = await scan({
          repo: body.repo || null,
          url: body.url || null,
          journeys: Array.isArray(body.journeys) ? body.journeys : [],
          origin: new URL(req.url).origin,
          token,
          onStage: (stage, state) => send({ stage, state }),
        });
        send({ report, passport: passportsEnabled() ? issue(report) : null });
      } catch (e) {
        if (!(e instanceof ScanError)) console.error(e);
        send({ error: e instanceof ScanError ? e.message : "The scan stopped unexpectedly. Try again in a minute." });
      }
      controller.close();
    },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson", "cache-control": "no-store" } });
}
