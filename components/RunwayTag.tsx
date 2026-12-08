import { fmtDate } from "@/lib/format";

/** The signature element: an inspection tag hanging off the report, carrying the one number that matters. */
export function RunwayTag({ runway, compact = false }: { runway: { days: number; date: string; title: string } | null; compact?: boolean }) {
  const w = compact ? "w-[176px]" : "w-[220px]";
  return (
    <div className={`swing relative ${w} shrink-0`} aria-label="Runway">
      <svg className="mx-auto block" width="2" height={compact ? 22 : 34} aria-hidden>
        <line x1="1" y1="0" x2="1" y2="40" stroke="var(--color-ink)" strokeWidth="1.5" />
      </svg>
      <div className="tag-shape relative bg-tag px-5 pt-7 pb-5 text-ink shadow-[0_1px_0_#b88a08]">
        <span className="absolute top-2.5 left-1/2 size-3.5 -translate-x-1/2 rounded-full border-[1.5px] border-ink/70 bg-fog" aria-hidden />
        <p className="text-sm font-semibold">Runway</p>
        {runway ? (
          <>
            <p className={`wide font-extrabold leading-none tabular-nums ${compact ? "text-6xl" : "text-[5.5rem]"}`}>{runway.days}</p>
            <p className="mt-1 text-sm font-semibold">{runway.days === 1 ? "day" : "days"} until</p>
            <p className="mt-2 border-t border-ink/25 pt-2 text-[0.82rem] leading-snug">{runway.title.replace(/ in \d+ days$/, "")}</p>
            <p className="mt-1.5 text-xs text-ink/70">{fmtDate(runway.date)}</p>
          </>
        ) : (
          <>
            <p className={`wide font-extrabold leading-none ${compact ? "text-5xl" : "text-7xl"}`}>18+</p>
            <p className="mt-1 text-sm font-semibold">months</p>
            <p className="mt-2 border-t border-ink/25 pt-2 text-[0.82rem] leading-snug">No dated failure found ahead. Expired items, if any, are listed as failing now.</p>
          </>
        )}
      </div>
    </div>
  );
}
