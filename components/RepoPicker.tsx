"use client";

import { useEffect, useRef, useState } from "react";

type Repo = { name: string; private: boolean; homepage: string | null };

/** Repository field with a menu of the signed-in user's repos, filtered as they type. */
export function RepoPicker({ value, onChange, repos, placeholder }: { value: string; onChange: (v: string) => void; repos: Repo[]; placeholder: string }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const q = value.trim().toLowerCase();
  const matches = repos.filter((r) => r.name.toLowerCase().includes(q)).slice(0, 50);
  const show = open && matches.length > 0 && !(matches.length === 1 && matches[0].name === value);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const pick = (name: string) => {
    onChange(name);
    setOpen(false);
  };

  return (
    <div ref={box} className="relative mt-1">
      <input
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (!show) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, matches.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter") {
            e.preventDefault();
            pick(matches[active].name);
          } else if (e.key === "Escape") setOpen(false);
        }}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        role="combobox"
        aria-expanded={show}
        aria-controls="repo-menu"
        aria-autocomplete="list"
        className="w-full rounded-[3px] border border-rule bg-fog/40 px-3 py-2.5 font-mono text-sm outline-none focus:border-ink"
      />
      {show && (
        <ul id="repo-menu" role="listbox" className="absolute top-full right-0 left-0 z-20 mt-1 max-h-72 overflow-y-auto rounded-[3px] border border-ink bg-sheet shadow-[0_6px_0_-3px_var(--color-rule)] sm:right-auto sm:w-[26rem]">
          {matches.map((r, i) => (
            <li key={r.name} role="option" aria-selected={i === active}>
              <button
                type="button"
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(r.name)}
                className={`flex w-full items-baseline justify-between gap-3 border-b border-rule px-3 py-2 text-left last:border-b-0 ${i === active ? "bg-tag/40" : ""}`}
              >
                <span className="min-w-0 truncate font-mono text-[0.82rem]">
                  <span className="text-muted">{r.name.split("/")[0]}/</span>
                  {r.name.split("/")[1]}
                </span>
                <span className="shrink-0 text-xs text-muted">{r.private ? "private" : "public"}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
