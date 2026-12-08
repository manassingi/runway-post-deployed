import { authEnabled, cookie, readCookie, sealSession } from "@/lib/session";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const home = (q = "") => new Response(null, { status: 302, headers: [["location", `${url.origin}/${q}`], ["set-cookie", cookie("pd_state", "", 0)]] });
  const state = readCookie(req, "pd_state");
  if (!authEnabled() || !state || state !== url.searchParams.get("state")) return home("?signin=failed");

  const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({
      client_id: process.env.GITHUB_CLIENT_ID,
      client_secret: process.env.GITHUB_CLIENT_SECRET,
      code: url.searchParams.get("code"),
      redirect_uri: `${url.origin}/api/auth/callback`,
    }),
  }).then((r) => r.json() as Promise<{ access_token?: string }>);
  if (!tokenRes.access_token) return home("?signin=failed");

  const user = await fetch("https://api.github.com/user", {
    headers: { authorization: `Bearer ${tokenRes.access_token}`, accept: "application/vnd.github+json", "user-agent": "PostDeployed" },
  }).then((r) => r.json() as Promise<{ login: string; avatar_url: string }>);

  const res = home();
  res.headers.append("set-cookie", sealSession({ token: tokenRes.access_token, login: user.login, avatar: user.avatar_url }));
  return res;
}
