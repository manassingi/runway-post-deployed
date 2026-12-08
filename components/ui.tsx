"use client";

import { useState, type ReactNode } from "react";
import type { Severity } from "@/lib/engine/types";
import { SEV_COLOR, SEV_WORD, fmtDate } from "@/lib/format";

export { SEV_COLOR, SEV_WORD, fmtDate };

export function Sev({ s, withWord = true }: { s: Severity; withWord?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[0.8rem] font-medium" style={{ color: SEV_COLOR[s] }}>
      <span className="inline-block size-2 rounded-full" style={{ background: SEV_COLOR[s] }} aria-hidden />
      {withWord && SEV_WORD[s]}
    </span>
  );
}

export function Button({
  children,
  onClick,
  href,
  variant = "ghost",
  type = "button",
  disabled,
  download,
}: {
  children: ReactNode;
  onClick?: () => void;
  href?: string;
  variant?: "solid" | "ghost" | "tag";
  type?: "button" | "submit";
  disabled?: boolean;
  download?: string;
}) {
  const cls =
    "inline-flex items-center justify-center gap-2 rounded-[3px] px-3.5 py-2 text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed " +
    (variant === "solid"
      ? "bg-ink text-sheet hover:bg-black"
      : variant === "tag"
        ? "bg-tag text-ink hover:bg-tag-deep"
        : "border border-rule bg-sheet text-ink hover:border-ink");
  if (href)
    return (
      <a className={cls} href={href} download={download} target={download ? undefined : "_blank"} rel="noreferrer">
        {children}
      </a>
    );
  return (
    <button className={cls} type={type} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  );
}

export function CopyButton({ text, label = "Copy", done = "Copied" }: { text: string; label?: string; done?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      onClick={() => {
        navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1800);
        });
      }}
    >
      {copied ? done : label}
    </Button>
  );
}

export function Section({ id, title, aside, children }: { id: string; title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-6 border-t border-ink pt-5 pb-12">
      <div className="mb-5 flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="wide text-xl font-bold sm:text-2xl">{title}</h2>
        {aside && <div className="text-sm text-muted">{aside}</div>}
      </div>
      {children}
    </section>
  );
}

export const download = (name: string, text: string, type = "text/plain") => {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
