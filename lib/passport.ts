import { createHmac, timingSafeEqual } from "node:crypto";
import type { Report } from "./engine/types";
import { toPassport, type Passport } from "./passport-data";

export type { Passport };

const secret = () => process.env.PASSPORT_SECRET ?? "";
export const passportsEnabled = () => secret().length >= 16;

const sign = (body: string) => createHmac("sha256", secret()).update(body).digest("base64url").slice(0, 22);

export function issue(report: Report): string {
  const body = Buffer.from(JSON.stringify(toPassport(report))).toString("base64url");
  return `${body}.${sign(body)}`;
}

export function verify(token: string): { passport: Passport; valid: boolean } | null {
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  try {
    const passport = JSON.parse(Buffer.from(body, "base64url").toString()) as Passport;
    const expected = Buffer.from(sign(body));
    const given = Buffer.from(sig);
    const valid = passportsEnabled() && expected.length === given.length && timingSafeEqual(expected, given);
    return { passport, valid };
  } catch {
    return null;
  }
}
