# Post Deployed

The survival layer for software after launch. Connect a GitHub repository and a live URL; Post Deployed shows what is failing now, what breaks next and on which date, and hands you the fixes as patches. Every claim links to its evidence.

## What it does

| Question | Answered from |
|---|---|
| Is it up, and do the journeys that matter work? | Live requests: homepage, your journeys, every static route the code declares |
| What is it made of? | Manifests, lockfiles, config and source (Project DNA) |
| What expires, and when? | TLS handshake, RDAP domain registry, endoflife.date |
| Is any key exposed? | Source files, committed env files, and the JavaScript shipped to visitors |
| Which packages have known holes? | Exact installed versions against OSV.dev |
| Does production match the code? | Routes in the default branch vs. what the live site answers |
| Could someone else recover it? | Documented settings, migrations, lockfile, pinned runtime, tests, CI |

Findings are correlated into incidents by the part of the app they belong to (payments, auth, database...), with blast radius, what is known, what is not, and the safest next steps. The **Runway** is the number of days until the next dated failure.

Outputs: prepared patches (`git apply`-ready), a handover `RUNBOOK.md`, a signed **Survival Passport** link, an evidence-grounded AI analyst, and a GitHub Actions workflow that re-runs the check daily via `/api/check`.

## Run locally

```bash
npm install
npm run dev
```

Environment variables (all optional):

- `PASSPORT_SECRET`: 16+ characters; signs passports.
- `GITHUB_TOKEN`: read-only token; raises the GitHub API rate limit.
- `ANTHROPIC_API_KEY`: enables the AI analyst (Claude Opus 5.5). Without it, the analyst answers by matching findings.

## API

- `POST /api/scan` `{ repo, url, journeys }` → NDJSON stream of stages, then the report.
- `GET /api/check?repo=owner/name&url=...&fail=high` → `200` healthy, `422` failing (for CI).
- `GET /api/passport?t=<token>` → passport and signature validity.
