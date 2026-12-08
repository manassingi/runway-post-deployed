import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/** The signed-in GitHub user, kept in an encrypted, http-only cookie. Nothing is stored server-side. */
export interface Session {
  token: string;
  login: string;
  avatar: string;
}

const COOKIE = "pd_session";
const key = () => createHash("sha256").update(process.env.AUTH_SECRET ?? process.env.PASSPORT_SECRET ?? "").digest();
export const authEnabled = () => !!(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET && (process.env.AUTH_SECRET ?? process.env.PASSPORT_SECRET));

export function readCookie(req: Request, name: string): string | null {
  const m = (req.headers.get("cookie") ?? "").match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : null;
}

export function cookie(name: string, value: string, maxAge: number): string {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;
}

export function sealSession(s: Session): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([c.update(JSON.stringify(s)), c.final()]);
  return cookie(COOKIE, Buffer.concat([iv, c.getAuthTag(), body]).toString("base64url"), 8 * 3600);
}

export const clearSession = () => cookie(COOKIE, "", 0);

export function getSession(req: Request): Session | null {
  const raw = readCookie(req, COOKIE);
  if (!raw || !authEnabled()) return null;
  try {
    const buf = Buffer.from(raw, "base64url");
    const d = createDecipheriv("aes-256-gcm", key(), buf.subarray(0, 12));
    d.setAuthTag(buf.subarray(12, 28));
    return JSON.parse(Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString());
  } catch {
    return null;
  }
}
