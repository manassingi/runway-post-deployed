import { randomBytes } from "node:crypto";
import { authEnabled, cookie } from "@/lib/session";

export async function GET(req: Request) {
  if (!authEnabled()) return new Response("GitHub sign-in is not configured on this deployment.", { status: 503 });
  const state = randomBytes(16).toString("hex");
  const params = new URLSearchParams({
    client_id: process.env.GITHUB_CLIENT_ID!,
    redirect_uri: `${new URL(req.url).origin}/api/auth/callback`,
    scope: "repo workflow read:user",
    state,
  });
  return new Response(null, {
    status: 302,
    headers: { location: `https://github.com/login/oauth/authorize?${params}`, "set-cookie": cookie("pd_state", state, 600) },
  });
}
