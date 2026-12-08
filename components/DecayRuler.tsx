"use client";

import type { TimelineEvent } from "@/lib/engine/types";
import { SEV_COLOR, fmtDate } from "./ui";

const PAST = 13; // % of width for events already past
const FUTURE_END = 92; // % where day 365 sits; beyond is "later"
const HORIZON = 365;

function x(days: number) {
  if (days < 0) return PAST * 0.5;
  if (days > HORIZON) return (FUTURE_END + 100) / 2;
  return PAST + (days / HORIZON) * (FUTURE_END - PAST);
}

const short = (t: string) =>
  t
    .replace(/ stops receiving security fixes in \d+ days$/, " end of life")
    .replace(/ stopped receiving security fixes \d+ days ago$/, " end of life")
    .replace(/^The HTTPS certificate expires in \d+ days$/, "HTTPS certificate expires")
    .replace(/ registration ends in \d+ days$/, " domain renewal")
    .replace(/ registration has lapsed$/, " domain lapsed");

/** Today on a ruler, with every dated failure pinned where it lands. */
export function DecayRuler({ events, scannedAt, onPick }: { events: TimelineEvent[]; scannedAt: string; onPick?: (id: string) => void }) {
  const start = new Date(scannedAt);
  const months = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(start.getFullYear(), start.getMonth() + i + 1, 1);
    return { label: d.toLocaleDateString("en-GB", { month: "short" }), year: d.getMonth() === 0 ? d.getFullYear() : null, days: (d.getTime() - start.getTime()) / 86_400_000 };
  });

  // Greedy lanes so labels never collide
  // Each label's horizontal extent depends on how it is anchored (see the label classes below).
  const extent = (pos: number): [number, number] => (pos < 22 ? [pos, pos + 21] : pos > 80 ? [pos - 21, pos] : [pos - 10.5, pos + 10.5]);
  const lanes: number[] = [];
  const placed = events.map((e) => {
    const pos = x(e.days);
    const [start, end] = extent(pos);
    let lane = lanes.findIndex((laneEnd) => start > laneEnd + 1);
    if (lane === -1) lane = lanes.length;
    lanes[lane] = end;
    return { ...e, pos, lane };
  });
  const laneCount = Math.max(1, lanes.length);

  if (!events.length)
    return (
      <p className="border border-dashed border-rule px-4 py-6 text-sm text-muted">
        Nothing in this scan carries a date. Connect a live URL to read certificate and domain expiry, or a repository to read runtime and framework end-of-life.
      </p>
    );

  return (
    <>
      {/* Wide screens: the ruler */}
      <div className="relative hidden select-none md:block" style={{ height: 64 + laneCount * 46 }}>
        <div className="absolute inset-x-0 bottom-0 h-[52px]">
          <div className="absolute inset-y-0 left-0 bg-[repeating-linear-gradient(135deg,#d9dcd4_0_6px,transparent_6px_12px)]" style={{ width: `${PAST}%` }} />
          <div className="absolute top-0 h-px w-full bg-ink" />
          <span className="absolute bottom-1 left-1 text-xs text-muted">Already past</span>
          <div className="absolute -top-3 bottom-0 w-[2px] bg-ink" style={{ left: `${PAST}%` }}>
            <span className="absolute top-full mt-1 -translate-x-1/2 text-xs font-semibold">Today</span>
          </div>
          {months.map((m) => (
            <div key={m.days} className="absolute top-0 h-2 w-px bg-ink/60" style={{ left: `${x(m.days)}%` }}>
              <span className="absolute top-3 -translate-x-1/2 text-[0.7rem] text-muted">
                {m.label}
                {m.year && <span className="block text-center">{m.year}</span>}
              </span>
            </div>
          ))}
          <span className="absolute top-2 right-0 text-xs text-muted">Later</span>
        </div>
        {placed.map((e) => (
          <button
            key={e.findingId}
            onClick={() => onPick?.(e.findingId)}
            className="group absolute flex -translate-x-1/2 flex-col items-center text-left"
            style={{ left: `${e.pos}%`, bottom: 52, height: 30 + e.lane * 46 }}
            title={`${e.title} (${e.source})`}
          >
            <span
              className={`absolute top-0 w-max max-w-[190px] -translate-y-full pb-1 text-[0.78rem] leading-tight group-hover:underline ${
                e.pos < 22 ? "left-0 -translate-x-1 text-left" : e.pos > 80 ? "right-0 translate-x-1 text-right" : "left-1/2 -translate-x-1/2 text-center"
              }`}
            >
              <span className="font-semibold" style={{ color: SEV_COLOR[e.severity] }}>
                {e.days < 0 ? `${-e.days}d ago` : `${e.days}d`}
              </span>{" "}
              {short(e.title)}
            </span>
            <span className="h-full w-px" style={{ background: SEV_COLOR[e.severity] }} />
            <span className="absolute bottom-0 size-2.5 translate-y-1/2 rotate-45" style={{ background: SEV_COLOR[e.severity] }} />
          </button>
        ))}
      </div>

      {/* Narrow screens: the same events as a list */}
      <ol className="space-y-2 md:hidden">
        {events.map((e) => (
          <li key={e.findingId}>
            <button onClick={() => onPick?.(e.findingId)} className="flex w-full items-baseline gap-3 border-b border-rule pb-2 text-left">
              <span className="wide w-16 shrink-0 font-bold tabular-nums" style={{ color: SEV_COLOR[e.severity] }}>
                {e.days < 0 ? `−${-e.days}` : e.days}d
              </span>
              <span className="text-sm">
                {short(e.title)}
                <span className="block text-xs text-muted">{fmtDate(e.date)}</span>
              </span>
            </button>
          </li>
        ))}
      </ol>
    </>
  );
}
