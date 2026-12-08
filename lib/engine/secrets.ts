/** Credential patterns that are never safe to ship. Each maps to the service it unlocks. */
const PATTERNS: { re: RegExp; label: string; component: string }[] = [
  { re: /sk_live_[0-9a-zA-Z]{20,}/g, label: "Stripe live secret key", component: "payments" },
  { re: /rk_live_[0-9a-zA-Z]{20,}/g, label: "Stripe restricted key", component: "payments" },
  { re: /whsec_[0-9a-zA-Z]{24,}/g, label: "Stripe webhook secret", component: "payments" },
  { re: /AKIA[0-9A-Z]{16}/g, label: "AWS access key", component: "storage" },
  { re: /ghp_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{60,}/g, label: "GitHub token", component: "ci" },
  { re: /sk-ant-(?:api|admin)\d{2}-[A-Za-z0-9_-]{40,}/g, label: "Anthropic API key", component: "ai" },
  { re: /sk-proj-[A-Za-z0-9_-]{40,}|sk-[A-Za-z0-9]{48}/g, label: "OpenAI API key", component: "ai" },
  { re: /re_[A-Za-z0-9]{8}_[A-Za-z0-9]{20,}/g, label: "Resend API key", component: "email" },
  { re: /xox[baprs]-[A-Za-z0-9-]{20,}/g, label: "Slack token", component: "ci" },
  { re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g, label: "Private key", component: "hosting" },
  { re: /postgres(?:ql)?:\/\/[^:\s"'`]+:[^@\s"'`]{6,}@[^\s"'`]+/g, label: "Database URL with password", component: "database" },
];

const JWT = /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g;

export interface SecretHit {
  label: string;
  component: string;
  masked: string;
  line: number | null;
}

export const mask = (s: string) => (s.length <= 12 ? s.slice(0, 3) + "…" : `${s.slice(0, 8)}…${s.slice(-3)}`);

/** Placeholder values from docs and examples are not leaks. */
const PLACEHOLDER = /x{6,}|your[_-]|example|placeholder|dummy|<.*>|\*{4,}|0{10,}|1234567890/i;

export function findSecrets(text: string): SecretHit[] {
  const hits: SecretHit[] = [];
  const lineOf = (i: number) => text.slice(0, i).split("\n").length;
  for (const p of PATTERNS) {
    for (const m of text.matchAll(p.re)) {
      if (PLACEHOLDER.test(m[0])) continue;
      if (hits.some((h) => h.label === p.label)) break;
      hits.push({ label: p.label, component: p.component, masked: mask(m[0]), line: lineOf(m.index ?? 0) });
    }
  }
  // Supabase service-role keys bypass row-level security. Anon keys are meant to be public.
  for (const m of text.matchAll(JWT)) {
    try {
      const payload = JSON.parse(Buffer.from(m[0].split(".")[1], "base64url").toString());
      if (payload.role === "service_role") {
        hits.push({ label: "Supabase service-role key", component: "database", masked: mask(m[0]), line: lineOf(m.index ?? 0) });
        break;
      }
    } catch {}
  }
  return hits;
}
