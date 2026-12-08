import Anthropic from "@anthropic-ai/sdk";
import type { Report } from "@/lib/engine/types";

export const maxDuration = 60;

const SYSTEM = `You are the analyst inside Post Deployed, a tool that keeps deployed software alive after its builder has moved on. Many users built their app with an AI coding tool and have little operations experience.

You receive one scan report as JSON: the app's stack ("dna"), live checks ("vitals"), findings with evidence, correlated incidents, a dated failure timeline, prepared repair patches, and the scan's stated limits.

Rules:
- Answer only from the report. Every factual claim cites the finding id it comes from in square brackets, like [vuln:npm:next].
- If the report cannot answer the question, say exactly what is missing and which connection or check would provide it. Never guess at logs, traffic, costs or causes the report does not show.
- When you suggest a cause, say how confident you are and what would confirm it.
- Prefer the prepared repairs (by title) when one fits.
- Plain words, short paragraphs, at most 180 words. No headings. Use a short numbered list only for ordered steps.`;

function compact(r: Report) {
  return {
    scannedAt: r.scannedAt,
    input: r.input,
    stack: r.dna?.nodes.map((n) => `${n.kind}: ${n.name}${n.version ? " " + n.version : ""}`),
    envVars: r.dna?.envVars.map((v) => v.name + (v.documented ? "" : " (undocumented)")),
    routes: r.dna?.routes.slice(0, 40).map((x) => `${x.kind} ${x.path}`),
    recentCommits: r.dna?.commits.slice(0, 5),
    packageCount: r.dna?.deps.length,
    vitals: r.vitals && {
      status: r.vitals.status,
      ms: r.vitals.ms,
      host: r.vitals.host,
      tls: r.vitals.tls,
      domain: r.vitals.domain,
      journeys: r.vitals.journeys,
    },
    findings: r.findings.map(({ id, title, detail, severity, component, evidence, due }) => ({ id, title, detail, severity, component, evidence, due })),
    incidents: r.incidents.map(({ id, title, severity, summary, findingIds, unknown }) => ({ id, title, severity, summary, findingIds, unknown })),
    timeline: r.timeline,
    runway: r.runway,
    repairs: r.repairs.map(({ title, file, rationale }) => ({ title, file, rationale })),
    limits: r.limits,
  };
}

/**
 * Claude directly with an Anthropic key, or through Vercel AI Gateway with the deployment's own
 * OIDC token (or a gateway key), so the analyst works without a separate Anthropic account.
 */
function analyst(req: Request): { client: Anthropic; model: string; direct: boolean } | null {
  if (process.env.ANTHROPIC_API_KEY) return { client: new Anthropic(), model: "claude-opus-5-5", direct: true };
  const token = process.env.AI_GATEWAY_API_KEY ?? req.headers.get("x-vercel-oidc-token") ?? process.env.VERCEL_OIDC_TOKEN;
  if (!token) return null;
  return {
    client: new Anthropic({ apiKey: null, authToken: token, baseURL: "https://ai-gateway.vercel.sh" }),
    model: "anthropic/claude-opus-5.5",
    direct: false,
  };
}

export async function POST(req: Request) {
  const ai = analyst(req);
  if (!ai) return Response.json({ answer: null, reason: "not-configured" });
  const { report, question, history = [] } = (await req.json().catch(() => ({}))) as {
    report?: Report;
    question?: string;
    history?: { role: "user" | "assistant"; content: string }[];
  };
  if (!report || !question?.trim()) return Response.json({ error: "Ask a question about a scan." }, { status: 400 });

  try {
    const res = await ai.client.beta.messages.create({
      model: ai.model,
      max_tokens: 4000,
      // Server-side fallback is an Anthropic API feature; the gateway does its own routing.
      ...(ai.direct ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
      output_config: { effort: "low" },
      system: SYSTEM,
      messages: [
        { role: "user", content: `Scan report:\n${JSON.stringify(compact(report))}` },
        { role: "assistant", content: "I have the report. What would you like to know?" },
        ...history.slice(-6),
        { role: "user", content: question.slice(0, 800) },
      ],
    });
    if (res.stop_reason === "refusal") return Response.json({ answer: "I can't help with that question. Ask about this app's health instead." });
    const answer = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n").trim();
    return Response.json({ answer });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return Response.json({ error: "The AI analyst is busy. Try again in a moment." }, { status: 429 });
    // Gateway credit not activated yet: answer from the evidence instead of failing.
    if (e instanceof Anthropic.PermissionDeniedError && !ai.direct) return Response.json({ answer: null, reason: "not-configured" });
    if (e instanceof Anthropic.APIError) {
      console.error("ask", e.status, e.message);
      return Response.json({ error: "The AI analyst is unavailable right now." }, { status: 502 });
    }
    throw e;
  }
}
