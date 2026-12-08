import type { Report } from "./engine/types";

const date = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** The operating manual the app never came with, written from the scan's evidence. */
export function runbook(r: Report): string {
  const name = r.input.repo ?? r.input.url ?? "this app";
  const d = r.dna;
  const v = r.vitals;
  const host = v?.host ?? d?.nodes.find((n) => n.kind === "hosting")?.name ?? "unknown host";
  const out: string[] = [];
  const h = (t: string) => out.push("", `## ${t}`, "");

  out.push(
    `# Handover runbook: ${name}`,
    "",
    `Written by Post Deployed on ${date(r.scannedAt)} from the repository${v ? " and live checks" : ""}. Every line below comes from something the scan observed. Re-run the scan to refresh it.`,
  );

  if (d) {
    h("What it is made of");
    for (const n of d.nodes) out.push(`- **${n.name}**${n.version ? ` ${n.version}` : ""} (${n.kind}). Evidence: \`${n.proof}\``);
  }

  h("Where it runs");
  if (r.input.url) out.push(`- Live at ${r.input.url}${v?.status ? `, answering ${v.status} in ${v.ms} ms` : ""}`);
  out.push(`- Host: ${host}`);
  if (v?.tls) out.push(`- HTTPS certificate from ${v.tls.issuer}, valid until ${date(v.tls.validTo)}`);
  if (v?.domain) out.push(`- Domain ${v.domain.name} registered${v.domain.registrar ? ` with ${v.domain.registrar}` : ""} until ${date(v.domain.expires)}`);
  else if (v?.domainNote) out.push(`- ${v.domainNote}`);
  if (d) out.push(`- Source: ${d.repo.url} (branch \`${d.repo.branch}\`)`);

  if (d?.envVars.length) {
    h("Settings it needs");
    out.push("Set these on the host before deploying. Values are never stored here.", "", "| Variable | Written down | Read in |", "|---|---|---|");
    for (const e of d.envVars) out.push(`| \`${e.name}\` | ${e.documented ? "yes" : "**no**"} | ${e.files[0] ? `\`${e.files[0]}\`` : "example file only"} |`);
  }

  if (r.timeline.length) {
    h("Dates that matter");
    for (const t of r.timeline) out.push(`- **${date(t.date)}**: ${t.title} (source: ${t.source})`);
  }

  if (r.incidents.length) {
    h("Open problems");
    for (const i of r.incidents) {
      out.push(`### ${i.title} (${i.severity})`, "", i.summary, "");
      for (const n of i.next) out.push(`1. ${n}`);
      out.push("");
    }
  }

  if (d) {
    h("How to rebuild it from scratch");
    const pm = d.lockfile?.includes("pnpm") ? "pnpm install --frozen-lockfile" : d.lockfile?.includes("yarn") ? "yarn install --frozen-lockfile" : d.lockfile?.includes("bun") ? "bun install" : d.lockfile ? "npm ci" : "npm install  # no lockfile: versions may drift";
    out.push(
      `1. \`git clone ${d.repo.url}\``,
      `2. Use Node.js ${d.nodeVersion?.value ?? "(not pinned: pick a supported LTS)"}`,
      `3. \`${pm}\``,
      `4. Create the settings listed above in \`.env.local\` and on ${host}`,
      d.migrations
        ? `5. Recreate the database from \`${d.migrations}\``
        : d.nodes.some((n) => n.kind === "database")
          ? "5. **The database structure is not in the repo.** Export the schema from the provider and commit it before you need it."
          : "5. No database detected.",
      `6. Deploy to ${host}, then re-run Post Deployed and confirm every journey passes.`,
    );
    h("How to roll back");
    out.push(
      host === "Vercel"
        ? "Vercel keeps every deployment. In the project's Deployments tab, open the last good one and choose Promote to Production. No rebuild needed."
        : host === "Netlify"
          ? "Netlify keeps every deploy. In Deploys, open the last good one and choose Publish deploy."
          : `Redeploy the last commit that passed its checks. Recent commits: ${d.commits.slice(0, 3).map((c) => `\`${c.sha}\` ${c.message}`).join("; ")}.`,
    );
  }

  if (r.repairs.length) {
    h("Prepared fixes");
    for (const p of r.repairs) out.push(`- **${p.title}** (\`${p.file}\`): ${p.rationale}`);
  }

  h("What this runbook could not check");
  for (const l of r.limits) out.push(`- ${l}`);
  return out.join("\n") + "\n";
}
