import type { Report } from "@/lib/engine/types";
import { fmtDate } from "@/lib/format";

const Mark = ({ ok }: { ok: boolean | null }) => (
  <span
    className="inline-block w-12 shrink-0 text-xs font-semibold"
    style={{ color: ok === null ? "var(--color-info)" : ok ? "var(--color-pass)" : "var(--color-critical)" }}
  >
    {ok === null ? "n/a" : ok ? "Pass" : "Fail"}
  </span>
);

function Jobs({ report }: { report: Report }) {
  const jobs = report.workflows ?? [];
  if (!jobs.length) return null;
  const ago = (iso: string) => {
    const h = Math.round((Date.now() - new Date(iso).getTime()) / 3_600_000);
    return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
  };
  return (
    <div className="mt-8">
      <h3 className="mb-2 font-semibold">Scheduled jobs and pipelines</h3>
      <ul className="border-t border-rule">
        {jobs.map((j) => {
          const ok = j.state === "active" && !j.failingRuns;
          return (
            <li key={j.file} className="flex items-baseline gap-3 border-b border-rule py-2 text-sm">
              <Mark ok={ok} />
              <span className="min-w-0 flex-1">
                <span className="font-medium">{j.name}</span>
                <span className="block text-xs text-muted">
                  {j.schedule.length ? `On a schedule (${j.schedule[0]})` : "On push or by hand"}
                  {j.state !== "active" && `, ${j.state.replace("_", " ")}`}
                </span>
              </span>
              <span className="shrink-0 text-right text-xs text-muted">
                {j.lastRun ? (
                  <a className="underline decoration-rule underline-offset-2" href={j.lastRun.url} target="_blank" rel="noreferrer">
                    {j.lastRun.conclusion}, {ago(j.lastRun.at)}
                  </a>
                ) : (
                  "never ran"
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function Vitals({ report }: { report: Report }) {
  const v = report.vitals;
  if (!v)
    return (
      <div>
        <p className="text-muted">No live URL was checked. Add one to see uptime, HTTPS, domain expiry and journeys.</p>
        <Jobs report={report} />
      </div>
    );

  const rows: [string, string, boolean | null][] = [
    ["Homepage", v.status ? `${v.status} in ${v.ms} ms${v.redirects.length ? `, after ${v.redirects.length} redirect${v.redirects.length > 1 ? "s" : ""}` : ""}` : v.error ?? "no answer", v.status ? v.status < 400 : false],
    ["Host", v.host ?? "not identified", null],
    ["HTTPS certificate", v.tls ? `${v.tls.issuer}, valid until ${fmtDate(v.tls.validTo)}` : "none presented", v.tls ? v.tls.daysLeft >= 0 : false],
    ["Domain registration", v.domain ? `${v.domain.name} until ${fmtDate(v.domain.expires)}${v.domain.registrar ? `, ${v.domain.registrar}` : ""}` : v.domainNote ?? "unknown", v.domain ? v.domain.daysLeft > 30 : null],
    ["http:// upgrades to https://", v.httpsRedirect === null ? "could not test" : v.httpsRedirect ? "yes" : "no", v.httpsRedirect],
    ["Scripts scanned for credentials", `${v.bundles.length} files, ${Math.round(v.bundles.reduce((a, b) => a + b.bytes, 0) / 1024)} KB`, !report.findings.some((f) => f.id.startsWith("leak:bundle"))],
  ];

  return (
    <div className="grid gap-10 lg:grid-cols-2">
      <div>
        <h3 className="mb-2 font-semibold">The front door</h3>
        <ul className="border-t border-rule">
          {rows.map(([k, val, ok]) => (
            <li key={k} className="flex items-baseline gap-3 border-b border-rule py-2 text-sm">
              <Mark ok={ok} />
              <span className="w-44 shrink-0 text-muted">{k}</span>
              <span className="min-w-0 break-words">{val}</span>
            </li>
          ))}
        </ul>
        <h3 className="mt-8 mb-2 font-semibold">Browser protections</h3>
        <ul className="border-t border-rule">
          {v.headers.map((h) => (
            <li key={h.name} className="flex items-baseline gap-3 border-b border-rule py-1.5 text-sm">
              <Mark ok={h.present} />
              <span className="font-mono text-[0.8rem]">{h.name}</span>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <h3 className="mb-2 font-semibold">Journeys</h3>
        {v.journeys.length ? (
          <ul className="border-t border-rule">
            {v.journeys.map((j) => (
              <li key={j.origin + j.path} className="flex items-baseline gap-3 border-b border-rule py-2 text-sm">
                <Mark ok={j.ok} />
                <span className="min-w-0 flex-1">
                  <span className="font-mono text-[0.8rem] break-all">{j.path}</span>
                  <span className="block text-xs text-muted">
                    {j.origin === "user" ? `Your journey: ${j.name}. ` : j.note.startsWith("Declared") ? "" : "Declared in the code. "}
                    {j.note}
                  </span>
                </span>
                <span className="shrink-0 text-xs text-muted tabular-nums">
                  {j.status ?? "none"}
                  {j.ms !== null && `, ${j.ms} ms`}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">No journeys ran. Add one to the scan, such as &quot;/pricing must show Pro plan&quot;.</p>
        )}
        <Jobs report={report} />
        {v.links.length > 0 && (
          <p className="mt-4 text-sm text-muted">
            {v.links.filter((l) => l.status && l.status < 400).length} of {v.links.length} links on the homepage resolve.
          </p>
        )}
      </div>
    </div>
  );
}
