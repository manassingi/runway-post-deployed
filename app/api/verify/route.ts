import { parseRepo } from "@/lib/engine/github";
import { verifyPullRequest, type VerifySpec } from "@/lib/engine/verify";
import { getSession } from "@/lib/session";

export const maxDuration = 30;

/** Polled by the fixes panel after a pull request opens. */
export async function POST(req: Request) {
  const token = getSession(req)?.token ?? (process.env.NODE_ENV === "development" ? process.env.GITHUB_TOKEN : null);
  if (!token) return Response.json({ error: "Sign in with GitHub to verify a pull request." }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { repo?: string; number?: number; spec?: VerifySpec; sha?: string };
  const repo = body.repo ? parseRepo(body.repo) : null;
  if (!repo || !Number.isInteger(body.number)) return Response.json({ error: "Missing repository or pull request." }, { status: 400 });
  try {
    const sha = process.env.NODE_ENV === "development" ? body.sha : undefined;
    return Response.json(await verifyPullRequest(token, repo, body.number!, body.spec ?? {}, sha));
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Verification failed." }, { status: 502 });
  }
}
