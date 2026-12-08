import type { Dna, NodeKind } from "@/lib/engine/types";

const KIND_LABEL: Partial<Record<NodeKind, string>> = {
  framework: "Framework",
  language: "Language",
  runtime: "Runtime",
  hosting: "Hosting",
  database: "Data",
  orm: "Data access",
  auth: "Sign-in",
  payments: "Payments",
  ai: "AI",
  email: "Email",
  storage: "Files",
  analytics: "Analytics",
  monitoring: "Monitoring",
  styling: "Styling",
  ci: "Automation",
};
const ORDER = Object.keys(KIND_LABEL) as NodeKind[];

/** What the app is made of, each line backed by the file that proves it. */
export function Stack({ dna }: { dna: Dna }) {
  const groups = ORDER.map((k) => [k, dna.nodes.filter((n) => n.kind === k)] as const).filter(([, ns]) => ns.length);
  return (
    <div>
      <dl className="text-sm">
        {groups.map(([k, ns]) => (
          <div key={k} className="flex gap-3 border-b border-rule py-1.5">
            <dt className="w-24 shrink-0 text-muted">{KIND_LABEL[k]}</dt>
            <dd className="min-w-0">
              {ns.map((n) => (
                <span key={n.id} className="block" title={`Evidence: ${n.proof}`}>
                  {n.name}
                  {n.version && <span className="text-muted"> {n.version.replace(/^v/, "")}</span>}
                </span>
              ))}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs leading-relaxed text-muted">
        {dna.fileCount} files, {dna.deps.length} packages, {dna.routes.length} routes, {dna.envVars.length} settings. Read from{" "}
        <a className="underline underline-offset-2" href={dna.repo.url} target="_blank" rel="noreferrer">
          {dna.repo.owner}/{dna.repo.name}
        </a>{" "}
        on {dna.repo.branch}.
      </p>
    </div>
  );
}
