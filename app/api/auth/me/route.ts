import { api } from "@/lib/engine/github";
import { authEnabled, getSession } from "@/lib/session";

/** Who is signed in, and (with ?repos=1) the repositories they can scan. */
export async function GET(req: Request) {
  const s = getSession(req);
  if (!s) return Response.json({ enabled: authEnabled(), user: null, repos: [] });
  let repos: { name: string; private: boolean; homepage: string | null }[] = [];
  if (new URL(req.url).searchParams.get("repos")) {
    const list = await api<{ full_name: string; private: boolean; homepage: string | null }[]>(
      "/user/repos?sort=pushed&per_page=60&affiliation=owner,collaborator,organization_member",
      s.token,
    ).catch(() => []);
    repos = list.map((r) => ({ name: r.full_name, private: r.private, homepage: r.homepage || null }));
  }
  return Response.json({ enabled: true, user: { login: s.login, avatar: s.avatar }, repos });
}
