import { openPullRequest, parseRepo } from "@/lib/engine/github";
import { getSession } from "@/lib/session";

export const maxDuration = 30;

/** Turn one prepared fix into a pull request. Only on the signed-in owner's click; never merges. */
export async function POST(req: Request) {
  const s = getSession(req);
  if (!s) return Response.json({ error: "Sign in with GitHub to open a pull request." }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as {
    repo?: string;
    repair?: { id: string; title: string; file: string; content: string; rationale: string };
    evidence?: string[];
  };
  const repo = body.repo ? parseRepo(body.repo) : null;
  const r = body.repair;
  if (!repo || !r?.file || typeof r.content !== "string") return Response.json({ error: "Missing repository or fix." }, { status: 400 });
  if (r.file.includes("..") || r.file.startsWith("/")) return Response.json({ error: "Invalid file path." }, { status: 400 });

  const lines = [
    r.rationale,
    "",
    ...(body.evidence?.length ? ["**What the scan found**", "", ...body.evidence.slice(0, 10).map((e) => `- ${e}`), ""] : []),
    "Opened by Post Deployed from a survival scan. Review before merging; nothing was changed on your default branch.",
  ];
  try {
    const pr = await openPullRequest(s.token, repo, {
      file: r.file,
      content: r.content,
      title: `Post Deployed: ${r.title}`,
      body: lines.join("\n"),
      slug: r.id.replace(/^repair:/, "").replace(/[^a-z0-9]+/gi, "-").slice(0, 30),
    });
    return Response.json(pr);
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "GitHub refused the pull request." }, { status: 502 });
  }
}
