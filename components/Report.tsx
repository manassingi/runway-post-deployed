"use client";

import { useEffect, useMemo, useState } from "react";
import type { Report as R } from "@/lib/engine/types";
import { toPassport } from "@/lib/passport-data";
import { runbook } from "@/lib/runbook";
import { Ask } from "./Ask";
import { DecayRuler } from "./DecayRuler";
import { Incidents } from "./Incidents";
import { PassportCard } from "./PassportCard";
import { Repairs } from "./Repairs";
import { RunwayTag } from "./RunwayTag";
import { Stack } from "./Stack";
import { Vitals } from "./Vitals";
import { Button, CopyButton, Section, download, fmtDate } from "./ui";

const NAV = [
  ["timeline", "What breaks, and when"],
  ["incidents", "What's wrong, connected"],
  ["live", "Live checks"],
  ["repairs", "Prepared fixes"],
  ["ask", "Ask the analyst"],
  ["runbook", "Handover runbook"],
  ["passport", "Survival passport"],
  ["limits", "What this scan can't see"],
] as const;

type Memory = { at: string; ids: Record<string, string> };

/** Remembers each scan locally so the next one can say what changed. */
function useMemory(report: R) {
  const key = `pd:memory:${report.input.repo ?? ""}|${report.input.url ?? ""}`;
  const [previous, setPrevious] = useState<Memory | null>(null);
  useEffect(() => {
    const raw = localStorage.getItem(key);
    const prev: Memory | null = raw ? JSON.parse(raw) : null;
    if (prev?.at !== report.scannedAt) {
      setPrevious(prev);
      localStorage.setItem(key, JSON.stringify({ at: report.scannedAt, ids: Object.fromEntries(report.findings.map((f) => [f.id, f.title])) }));
    }
  }, [key, report]);
  if (!previous) return null;
  const now = new Set(report.findings.map((f) => f.id));
  return {
    at: previous.at,
    added: report.findings.filter((f) => !(f.id in previous.ids)).map((f) => f.title),
    resolved: Object.entries(previous.ids).filter(([id]) => !now.has(id)).map(([, t]) => t),
  };
}

export function Report({ report, passport, onReset, signedIn = null }: { report: R; passport: string | null; onReset: () => void; signedIn?: boolean | null }) {
  const [openIncident, setOpenIncident] = useState<string | null>(report.incidents[0]?.id ?? null);
  const [activeRepair, setActiveRepair] = useState<string | null>(null);
  const [askSeed, setAskSeed] = useState("");
  const changes = useMemory(report);
  const book = useMemo(() => runbook(report), [report]);
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(location.origin), []);
  const passportUrl = passport && origin ? `${origin}/p/${passport}` : null;
  const name = report.input.repo ?? report.input.url ?? "";
  const failingNow = report.findings.filter((f) => (f.severity === "critical" || f.severity === "high") && (!f.due || new Date(f.due) < new Date()));
  const passed = report.checks.filter((c) => c.passed).length;

  const jumpToFinding = (id: string) => {
    const inc = report.incidents.find((i) => i.findingIds.includes(id));
    if (inc) setOpenIncident(inc.id);
    requestAnimationFrame(() => {
      const el = document.getElementById(`f-${id}`) ?? document.getElementById("incidents");
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
      el?.animate?.([{ background: "var(--color-tag)" }, { background: "transparent" }], { duration: 1400 });
    });
  };
  const jumpToRepair = (id: string) => {
    setActiveRepair(id);
    requestAnimationFrame(() => document.getElementById("repair-view")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };
  const askAbout = (q: string) => {
    setAskSeed(q);
    requestAnimationFrame(() => document.getElementById("ask")?.focus());
    document.getElementById("ask-section")?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <div className="mx-auto max-w-[1280px] px-5 pb-24 sm:px-8">
      <div className="grid gap-10 lg:grid-cols-[250px_1fr]">
        <aside className="lg:sticky lg:top-6 lg:max-h-[calc(100dvh-3rem)] lg:self-start lg:overflow-y-auto">
          <p className="text-sm text-muted">Survival report</p>
          <h1 className="wide mt-1 text-2xl leading-tight font-bold break-words">{name}</h1>
          {report.input.repo && report.input.url && <p className="mt-1 font-mono text-[0.78rem] break-all text-muted">{report.input.url}</p>}
          <p className="mt-2 text-xs text-muted">
            Scanned {fmtDate(report.scannedAt)} in {(report.durationMs / 1000).toFixed(1)} s
          </p>
          <nav className="mt-6 hidden border-t border-ink pt-3 lg:block" aria-label="Report sections">
            <ul className="space-y-1 text-sm">
              {NAV.map(([id, label]) => (
                <li key={id}>
                  <a href={`#${id === "ask" ? "ask-section" : id}`} className="hover:underline">
                    {label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          {report.dna && (
            <div className="mt-6 border-t border-ink pt-3">
              <h2 className="mb-2 text-sm font-semibold">What it is made of</h2>
              <Stack dna={report.dna} />
            </div>
          )}
          <div className="mt-6 flex gap-2">
            <Button onClick={onReset}>New scan</Button>
          </div>
        </aside>

        <main className="min-w-0">
          <div className="mb-12 flex flex-col gap-8 sm:flex-row sm:items-start">
            <RunwayTag runway={report.runway} />
            <div className="pt-4 sm:pt-12">
              <p className="wide max-w-[30ch] text-2xl leading-snug font-semibold sm:text-[1.9rem]">
                {failingNow.length
                  ? `${failingNow.length} ${failingNow.length === 1 ? "problem is" : "problems are"} hurting this app now.`
                  : "Nothing is failing right now."}{" "}
                {report.runway
                  ? `The next one is ${report.runway.days} days away.`
                  : "No dated failure is on the calendar."}
              </p>
              <dl className="mt-5 flex flex-wrap gap-x-8 gap-y-2 text-sm">
                <div>
                  <dt className="text-muted">Incidents</dt>
                  <dd className="wide text-xl font-bold">{report.incidents.length}</dd>
                </div>
                <div>
                  <dt className="text-muted">Checks passed</dt>
                  <dd className="wide text-xl font-bold">
                    {passed}/{report.checks.length}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted">Fixes ready</dt>
                  <dd className="wide text-xl font-bold">{report.repairs.length}</dd>
                </div>
              </dl>
              {changes && (
                <p className="mt-5 max-w-[64ch] border-l-2 border-ink pl-3 text-sm">
                  Since your last scan on {fmtDate(changes.at)}:{" "}
                  {!changes.added.length && !changes.resolved.length
                    ? "nothing changed."
                    : `${changes.resolved.length} resolved${changes.resolved.length ? ` (${changes.resolved.slice(0, 2).join("; ")}${changes.resolved.length > 2 ? "…" : ""})` : ""}, ${changes.added.length} new${changes.added.length ? ` (${changes.added.slice(0, 2).join("; ")}${changes.added.length > 2 ? "…" : ""})` : ""}.`}
                </p>
              )}
            </div>
          </div>

          <Section id="timeline" title="What breaks, and when" aside="Runtime support, framework support, certificate and domain">
            <DecayRuler events={report.timeline} scannedAt={report.scannedAt} onPick={jumpToFinding} />
          </Section>

          <Section id="incidents" title="What's wrong, connected" aside={`${report.findings.length} findings in ${report.incidents.length} incidents`}>
            <Incidents report={report} open={openIncident} setOpen={setOpenIncident} onRepair={jumpToRepair} onAsk={askAbout} />
          </Section>

          <Section id="live" title="Live checks" aside={report.vitals?.finalUrl}>
            <Vitals report={report} />
          </Section>

          <Section id="repairs" title="Prepared fixes" aside="Patches against your default branch">
            <Repairs report={report} active={activeRepair} setActive={setActiveRepair} signedIn={signedIn} />
          </Section>

          <Section id="ask-section" title="Ask the analyst" aside="Answers only from this scan">
            <Ask report={report} seed={askSeed} onCite={jumpToFinding} />
          </Section>

          <Section id="runbook" title="Handover runbook" aside="The manual this app never came with">
            <div className="mb-3 flex flex-wrap gap-2">
              <Button variant="solid" onClick={() => download("RUNBOOK.md", book, "text/markdown")}>
                Download RUNBOOK.md
              </Button>
              <CopyButton text={book} label="Copy as Markdown" />
            </div>
            <pre className="max-h-[420px] overflow-auto border border-rule bg-sheet p-5 font-mono text-[0.78rem] leading-relaxed whitespace-pre-wrap">{book}</pre>
          </Section>

          <Section id="passport" title="Survival passport" aside="A signed record of this scan for clients, teammates or judges">
            <PassportCard p={toPassport(report)} valid={null} />
            <div className="mt-4 flex flex-wrap items-center gap-3">
              {passportUrl ? (
                <>
                  <CopyButton text={passportUrl} label="Copy passport link" done="Link copied" />
                  <Button href={passportUrl}>Open passport</Button>
                  <span className="text-sm text-muted">The link carries the record and its signature. Edit one character and it fails verification.</span>
                </>
              ) : (
                <span className="text-sm text-muted">Passports are not signed on this deployment: set PASSPORT_SECRET to issue them.</span>
              )}
            </div>
          </Section>

          <Section id="limits" title="What this scan can't see">
            <ul className="max-w-[72ch] list-disc space-y-1 pl-5 text-sm">
              {report.limits.map((l) => (
                <li key={l}>{l}</li>
              ))}
              <li>Pages behind sign-in were checked for reachability only.</li>
            </ul>
          </Section>
        </main>
      </div>
    </div>
  );
}
