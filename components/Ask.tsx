"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import type { Finding, Report } from "@/lib/engine/types";
import { Button } from "./ui";

type Turn = { role: "user" | "assistant"; content: string; offline?: boolean };

const SUGGESTED = [
  "What should I fix first this week?",
  "What breaks next, and when?",
  "Could someone else take over this app tomorrow?",
  "Explain how this app is put together.",
];

/** Without an AI key, answer by retrieval: the findings whose words match the question. */
function retrieve(q: string, findings: Finding[]): string {
  const words = q.toLowerCase().match(/[a-z]{4,}/g) ?? [];
  const scored = findings
    .map((f) => {
      const hay = `${f.title} ${f.detail} ${f.kind} ${f.component}`.toLowerCase();
      return { f, score: words.filter((w) => hay.includes(w)).length };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);
  const picks = scored.length ? scored.map((s) => s.f) : findings.slice(0, 4);
  return (
    (scored.length ? "These findings match your question:" : "No finding matches those words. The most serious findings are:") +
    "\n\n" +
    picks.map((f) => `- ${f.title} [${f.id}]`).join("\n")
  );
}

function render(text: string, onCite: (id: string) => void): ReactNode {
  const cite = (line: string, key: number) =>
    line.split(/(\[[a-z]+:[^\]\s]+\])/g).map((part, i) =>
      /^\[[a-z]+:/.test(part) ? (
        <button
          key={`${key}-${i}`}
          onClick={() => onCite(part.slice(1, -1))}
          className="mx-0.5 rounded-[3px] bg-tag/60 px-1 font-mono text-[0.72rem] hover:bg-tag"
          title="Show this finding"
        >
          {part.slice(1, -1).split(":").slice(-1)[0]}
        </button>
      ) : (
        part.split(/(\*\*[^*]+\*\*)/g).map((s, j) => (s.startsWith("**") ? <strong key={j}>{s.slice(2, -2)}</strong> : s))
      ),
    );
  return text.split(/\n{2,}/).map((block, b) => {
    const lines = block.split("\n");
    if (lines.every((l) => /^(\d+\.|-)\s/.test(l)))
      return (
        <ol key={b} className={`my-2 space-y-1 pl-5 ${/^\d/.test(lines[0]) ? "list-decimal" : "list-disc"}`}>
          {lines.map((l, i) => (
            <li key={i}>{cite(l.replace(/^(\d+\.|-)\s/, ""), i)}</li>
          ))}
        </ol>
      );
    return (
      <p key={b} className="my-2">
        {cite(block, b)}
      </p>
    );
  });
}

export function Ask({ report, seed, onCite }: { report: Report; seed: string; onCite: (id: string) => void }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [q, setQ] = useState(seed);
  const [busy, setBusy] = useState(false);
  const [lastSeed, setLastSeed] = useState(seed);
  if (seed !== lastSeed) {
    setLastSeed(seed);
    setQ(seed);
  }

  async function ask(question: string) {
    if (!question.trim() || busy) return;
    const history = turns.filter((t) => !t.offline).map(({ role, content }) => ({ role, content }));
    setTurns((t) => [...t, { role: "user", content: question }]);
    setQ("");
    setBusy(true);
    try {
      const res = await fetch("/api/ask", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ report, question, history }),
      });
      const data = await res.json();
      if (data.answer) setTurns((t) => [...t, { role: "assistant", content: data.answer }]);
      else if (data.reason === "not-configured")
        setTurns((t) => [...t, { role: "assistant", content: retrieve(question, report.findings), offline: true }]);
      else setTurns((t) => [...t, { role: "assistant", content: data.error ?? "No answer came back.", offline: true }]);
    } catch {
      setTurns((t) => [...t, { role: "assistant", content: "The analyst could not be reached. Check your connection.", offline: true }]);
    }
    setBusy(false);
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    ask(q);
  };

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_280px]">
      <div className="min-w-0">
        {turns.length > 0 && (
          <ol className="mb-5 space-y-4">
            {turns.map((t, i) => (
              <li key={i} className={t.role === "user" ? "font-semibold" : "max-w-[72ch] border-l-2 border-tag pl-4 text-[0.95rem]"}>
                {t.role === "user" ? t.content : render(t.content, onCite)}
                {t.offline && t.role === "assistant" && (
                  <p className="text-xs text-muted">Matched from findings. The AI analyst is not connected on this deployment.</p>
                )}
              </li>
            ))}
            {busy && (
              <li className="border-l-2 border-tag pl-4 text-sm text-muted">
                <span className="pulse-dot">Reading the evidence</span>
              </li>
            )}
          </ol>
        )}
        <form onSubmit={submit} className="flex gap-2">
          <label htmlFor="ask" className="sr-only">
            Ask about this app
          </label>
          <input
            id="ask"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Why is my site slow? What does this key unlock?"
            className="min-w-0 flex-1 rounded-[3px] border border-rule bg-sheet px-3 py-2 text-[0.95rem] outline-none focus:border-ink"
          />
          <Button variant="solid" type="submit" disabled={busy || !q.trim()}>
            Ask
          </Button>
        </form>
      </div>
      <div className="text-sm">
        <p className="text-muted">Answers cite the findings they rest on. When the scan can&apos;t answer, the analyst says what is missing instead of guessing.</p>
        <ul className="mt-3 space-y-1.5">
          {SUGGESTED.map((s) => (
            <li key={s}>
              <button onClick={() => ask(s)} disabled={busy} className="text-left underline decoration-rule underline-offset-4 hover:decoration-ink">
                {s}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
