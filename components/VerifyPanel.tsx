"use client";

import { useEffect, useState } from "react";
import type { Verification } from "@/lib/engine/verify";

const COLOR: Record<string, string> = {
  passed: "var(--color-pass)",
  failed: "var(--color-critical)",
  running: "var(--color-medium)",
  skipped: "var(--color-info)",
  "not configured": "var(--color-info)",
};

/** Follows a repair's pull request through CI and its preview deployment, level by level. */
export function VerifyPanel({ repo, number, spec }: { repo: string; number: number; spec: { headers?: string[]; paths: string[] } }) {
  const [v, setV] = useState<Verification | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const [stopped, setStopped] = useState(false);

  const key = JSON.stringify(spec);
  useEffect(() => {
    const spec = JSON.parse(key);
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const started = Date.now();
    setStopped(false);
    const poll = async () => {
      const res = await fetch("/api/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ repo, number, spec }) }).catch(() => null);
      const data = res ? await res.json().catch(() => null) : null;
      if (!alive) return;
      if (!res?.ok || !data || data.error) setError(data?.error ?? "Couldn't reach GitHub.");
      else {
        setError(null);
        setV(data);
        if (data.state === "done") return;
      }
      // Some CI suites run for half an hour; keep following them, then offer a manual re-check.
      if (Date.now() - started < 45 * 60_000) timer = setTimeout(poll, 10_000);
      else setStopped(true);
    };
    poll();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [repo, number, key, round]);

  return (
    <div className="mb-4 border border-ink bg-sheet p-4" aria-live="polite">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-semibold">
          Verification:{" "}
          <span style={{ color: v ? (v.verdict.label === "Verified at these levels" ? "var(--color-pass)" : v.verdict.label === "Verifying" ? "var(--color-medium)" : "var(--color-critical)") : undefined }}>
            {v ? v.verdict.label : "Waiting for your CI to pick up the pull request"}
          </span>
        </p>
        {v?.preview && (
          <a className="font-mono text-xs underline underline-offset-2" href={v.preview} target="_blank" rel="noreferrer">
            {v.preview.replace(/^https?:\/\//, "")}
          </a>
        )}
      </div>
      {v && <p className="mt-1 text-sm text-muted">{v.verdict.detail}</p>}
      {error && <p className="mt-1 text-sm text-critical">{error}</p>}
      {stopped && v?.state === "running" && (
        <button className="mt-2 text-sm font-semibold underline underline-offset-4" onClick={() => setRound((r) => r + 1)}>
          Check again
        </button>
      )}
      {v && v.checks.length > 0 && (
        <table className="mt-3 w-full text-left text-[0.82rem]">
          <tbody>
            {v.checks.map((c, i) => (
              <tr key={i} className="border-t border-rule align-top">
                <td className="w-40 py-1.5 pr-3 text-muted">{c.level}</td>
                <td className="py-1.5 pr-3">
                  {c.url ? (
                    <a className="underline decoration-rule underline-offset-2 hover:decoration-ink" href={c.url} target="_blank" rel="noreferrer">
                      {c.name}
                    </a>
                  ) : (
                    c.name
                  )}
                  {c.detail && <span className="block text-xs text-muted">{c.detail}</span>}
                </td>
                <td className="w-20 py-1.5 text-right font-semibold" style={{ color: COLOR[c.status] }}>
                  {c.status === "running" ? <span className="pulse-dot">running</span> : c.status}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
