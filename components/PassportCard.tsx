import type { Passport } from "@/lib/passport-data";
import type { Severity } from "@/lib/engine/types";
import { RunwayTag } from "./RunwayTag";
import { SEV_COLOR, fmtDate } from "@/lib/format";

/** The shareable record: what was checked, what passed, signed by the server that checked it. */
export function PassportCard({ p, valid }: { p: Passport; valid: boolean | null }) {
  const passed = p.checks.filter((c) => c[1]).length;
  return (
    <article className="relative border border-ink bg-sheet">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-ink px-6 py-5">
        <div>
          <p className="text-sm text-muted">Survival passport</p>
          <h3 className="wide mt-1 text-2xl font-bold break-all">{p.repo ?? p.url}</h3>
          {p.repo && p.url && <p className="font-mono text-sm break-all text-muted">{p.url}</p>}
          <p className="mt-2 text-sm">Checked {fmtDate(p.at)}</p>
        </div>
        <div
          className="rotate-[-4deg] border-2 px-3 py-1.5 text-center text-sm leading-tight font-bold"
          style={{ borderColor: valid ? "var(--color-pass)" : "var(--color-critical)", color: valid ? "var(--color-pass)" : "var(--color-critical)" }}
        >
          {valid === null ? "Preview" : valid ? "Signature verified" : "Signature invalid"}
          <span className="block text-[0.7rem] font-medium">{valid ? "issued by Post Deployed" : valid === null ? "share to sign" : "do not trust this record"}</span>
        </div>
      </header>
      <div className="grid gap-8 px-6 py-6 md:grid-cols-[auto_1fr]">
        <div className="-mt-6 flex flex-col items-center gap-3">
          <RunwayTag runway={p.runway} compact />
          <p className="text-center text-sm">
            <span className="wide text-2xl font-bold" style={{ color: p.failing ? "var(--color-critical)" : "var(--color-pass)" }}>
              {p.failing}
            </span>{" "}
            failing now
          </p>
        </div>
        <div className="min-w-0">
          <p className="font-semibold">
            {passed} of {p.checks.length} checks passed
          </p>
          <ul className="mt-2 grid gap-x-6 sm:grid-cols-2">
            {p.checks.map(([name, ok, detail]) => (
              <li key={name} className="flex items-baseline gap-2 border-b border-rule py-1 text-sm" title={detail}>
                <span className="w-9 shrink-0 text-xs font-semibold" style={{ color: ok ? "var(--color-pass)" : "var(--color-critical)" }}>
                  {ok ? "Pass" : "Fail"}
                </span>
                {name}
              </li>
            ))}
          </ul>
          {p.incidents.length > 0 && (
            <>
              <p className="mt-5 font-semibold">Open incidents</p>
              <ul className="mt-1 text-sm">
                {p.incidents.map(([s, t]) => (
                  <li key={t} className="flex items-center gap-2 py-0.5">
                    <span className="size-2 shrink-0 rounded-full" style={{ background: SEV_COLOR[s as Severity] }} />
                    {t}
                  </li>
                ))}
              </ul>
            </>
          )}
          {p.stack.length > 0 && <p className="mt-5 text-sm text-muted">Built with {p.stack.join(", ")}.</p>}
        </div>
      </div>
    </article>
  );
}
