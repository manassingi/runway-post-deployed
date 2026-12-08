"use client";

import type { Finding, Incident, Report } from "@/lib/engine/types";
import { SEV_COLOR, Sev, fmtDate } from "./ui";

function FindingRow({ f, onRepair }: { f: Finding; onRepair: (id: string) => void }) {
  return (
    <li id={`f-${f.id}`} className="scroll-mt-24 border-t border-rule py-3 first:border-t-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="font-semibold">{f.title}</p>
        <Sev s={f.severity} />
      </div>
      <p className="mt-1 max-w-[70ch] text-sm text-muted">{f.detail}</p>
      <table className="mt-2 w-full text-left text-[0.8rem]">
        <tbody>
          {f.evidence.map((e, i) => (
            <tr key={i} className="align-top">
              <th className="w-[30%] py-0.5 pr-3 font-medium text-muted">{e.label}</th>
              <td className="py-0.5 pr-3 font-mono break-all">
                {e.url ? (
                  <a className="underline decoration-rule underline-offset-2 hover:decoration-ink" href={e.url} target="_blank" rel="noreferrer">
                    {e.value}
                  </a>
                ) : (
                  e.value
                )}
              </td>
              <td className="hidden py-0.5 text-right text-muted sm:table-cell">{e.source}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {(f.due || f.repairIds?.length) && (
        <div className="mt-2 flex flex-wrap gap-3 text-sm">
          {f.due && <span className="text-muted">Due {fmtDate(f.due)}</span>}
          {f.repairIds?.map((r) => (
            <button key={r} onClick={() => onRepair(r)} className="font-semibold underline decoration-tag decoration-2 underline-offset-4 hover:decoration-ink">
              See the prepared fix
            </button>
          ))}
        </div>
      )}
    </li>
  );
}

export function Incidents({
  report,
  open,
  setOpen,
  onRepair,
  onAsk,
}: {
  report: Report;
  open: string | null;
  setOpen: (id: string | null) => void;
  onRepair: (id: string) => void;
  onAsk: (q: string) => void;
}) {
  const byId = new Map(report.findings.map((f) => [f.id, f]));
  if (!report.incidents.length)
    return <p className="text-muted">Nothing needs attention. Every check passed, and the scan&apos;s limits are listed at the end.</p>;

  return (
    <ol className="divide-y divide-rule border-y border-rule">
      {report.incidents.map((inc: Incident) => {
        const isOpen = open === inc.id;
        return (
          <li key={inc.id} className="relative">
            <span className="absolute inset-y-0 left-0 w-1" style={{ background: SEV_COLOR[inc.severity] }} aria-hidden />
            <button
              className="flex w-full items-start gap-4 py-4 pr-2 pl-5 text-left hover:bg-sheet/70"
              aria-expanded={isOpen}
              onClick={() => setOpen(isOpen ? null : inc.id)}
            >
              <span className="flex-1">
                <span className="block text-lg leading-snug font-semibold">{inc.title}</span>
                <span className="mt-0.5 block max-w-[72ch] text-sm text-muted">{inc.summary}</span>
              </span>
              <span className="mt-1 flex shrink-0 flex-col items-end gap-1 text-right">
                <Sev s={inc.severity} />
                <span className="text-xs text-muted">
                  {inc.findingIds.length} {inc.findingIds.length === 1 ? "finding" : "findings"}
                </span>
              </span>
              <span className={`mt-1.5 text-muted transition-transform ${isOpen ? "rotate-90" : ""}`} aria-hidden>
                ›
              </span>
            </button>

            {isOpen && (
              <div className="grid gap-6 pr-2 pb-6 pl-5 lg:grid-cols-[1fr_300px]">
                <div>
                  <ul className="border border-rule bg-sheet px-4">
                    {inc.findingIds.map((id) => byId.get(id)).filter(Boolean).map((f) => <FindingRow key={f!.id} f={f!} onRepair={onRepair} />)}
                  </ul>
                </div>
                <aside className="space-y-5 text-sm">
                  {inc.blast.length > 0 && (
                    <div>
                      <h4 className="font-semibold">What goes down with it</h4>
                      <ul className="mt-1.5 flex flex-wrap gap-1.5">
                        {inc.blast.map((b) => (
                          <li key={b} className="rounded-[3px] border border-rule bg-sheet px-2 py-0.5 font-mono text-[0.75rem]">
                            {b}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <div>
                    <h4 className="font-semibold">Safest next steps</h4>
                    <ol className="mt-1.5 list-decimal space-y-1 pl-4">
                      {inc.next.map((n) => (
                        <li key={n}>{n}</li>
                      ))}
                    </ol>
                  </div>
                  {inc.unknown.length > 0 && (
                    <div>
                      <h4 className="font-semibold">Not known from this scan</h4>
                      <ul className="mt-1.5 space-y-1 text-muted">
                        {inc.unknown.map((n) => (
                          <li key={n}>{n}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <button
                    onClick={() => onAsk(`Explain "${inc.title}" in plain words: what is the likely cause, how sure are you, and what should I do first?`)}
                    className="font-semibold underline decoration-tag decoration-2 underline-offset-4 hover:decoration-ink"
                  >
                    Ask the analyst about this
                  </button>
                </aside>
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

