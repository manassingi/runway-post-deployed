# Runway

**The survival layer for software after launch.** Give Runway a GitHub repository and a live URL. It shows what is failing now, what breaks next and on which date, and opens the fixes as pull requests that your own CI has already tested.

**Live:** https://getrunway.vercel.app (public repositories need no sign-in)

![A Runway survival report for the open-source app steven-tey/novel](docs/report-top.png)

*A real scan of [steven-tey/novel](https://github.com/steven-tey/novel) and its live site, finished in about 3 seconds.*

## Why

AI coding tools let anyone ship an app in an afternoon. Keeping it alive still takes operations knowledge most builders don't have. Certificates lapse, runtimes reach end of life, libraries pick up vulnerabilities, scheduled jobs fail silently, and the live site drifts from the code. Uptime checkers, error trackers and vulnerability scanners each watch one layer and assume someone knows how the layers fit together. Runway starts from the app itself.

## What it does

| | |
|---|---|
| **Zero-configuration discovery** | Reads manifests, lockfiles, config and source to map the stack, routes, settings and scheduled jobs. Nothing to install or configure. |
| **The Runway** | The number of days until the app's next dated failure: runtime or framework end of life, certificate or domain expiry. Each date names its source. |
| **Silent failures** | Scheduled jobs that keep failing or have gone quiet, and routes that exist in the code but are missing in production. |
| **Exposure checks** | Known vulnerabilities by exact installed version, deprecated packages, and credentials in the repository or in the JavaScript shipped to visitors. |
| **Correlated incidents** | Findings are grouped by the part of the app they break (sign-in, payments, database), with the routes at risk, what is known, what is not, and the safest next step. |
| **Verified repairs** | Each fix is a real patch. One click opens it as a pull request, and Runway follows it through your CI and its preview deployment. |
| **Handover runbook** | A generated `RUNBOOK.md`: stack, settings, dated obligations, how to rebuild and how to roll back. |
| **Survival passport** | A signed, shareable record of a scan. Change one character of the link and verification fails. |
| **Daily watch** | A GitHub Actions workflow that re-runs the check every morning and fails when something breaks. |
| **Analyst** | Claude answers questions about a scan, citing the findings each claim rests on. |

## Connected incidents

![Findings grouped into an incident with evidence](docs/incidents.png)

Every finding carries its evidence and source. Related findings become one incident with clear next steps, so you fix the cause once.

## Verified repairs

![Prepared fixes with an exact diff](docs/fixes.png)

Every fix is an exact diff you can read. Open it as a pull request with one click, and Runway reports each level of verification separately:

1. **Your CI**: build, unit tests, lint, and page or browser checks, read step by step from the run.
2. **Preview deployment**: found from Vercel, Cloudflare Pages or Netlify.
3. **Targeted check**: the fix itself is confirmed on the preview (for example, that new headers are present) and key pages still load.

The verdict tells you exactly which levels passed, so you merge with confidence. You stay in control: nothing reaches production until you merge.

## How it works

```
GitHub repo ─┐   ┌ Project DNA      stack, routes, settings
Live URL ────┼──▶├ Live probe       uptime, TLS, headers, links, journeys      ┌ Runway and timeline
Journeys ────┘   ├ Decay clock      end-of-life, certificate, domain dates ──▶ ├ Correlated incidents
                 ├ Exposure scan    secrets, OSV vulnerabilities               ├ Verified pull requests
                 └ Recovery, jobs   settings docs, migrations, job health      └ Runbook, passport, watch
```

Deterministic checks collect the evidence. Correlation ties each finding to a part of the app. AI is used only to explain evidence the checks collected.

**Sources:** GitHub API and Actions, the TLS handshake, the RDAP domain registry, [OSV.dev](https://osv.dev), the npm registry and [endoflife.date](https://endoflife.date).

## Try it

1. Open https://getrunway.vercel.app.
2. Enter a repository as `owner/name`, for example `steven-tey/novel` with the live URL `novel.sh`.
3. Add the live URL if the app is deployed, then choose **Scan my app**.

Sign in with GitHub to scan private repositories and open pull requests.

## Run it locally

```bash
git clone https://github.com/manassingi/runway-post-deployed.git
cd runway-post-deployed
npm install
npm run dev
```

All environment variables are optional. Put them in `.env.local`:

| Variable | Purpose |
|---|---|
| `PASSPORT_SECRET` | 16+ characters. Signs survival passports. |
| `GITHUB_TOKEN` | Read-only token. Raises the GitHub rate limit for signed-out scans. |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `AUTH_SECRET` | GitHub OAuth app for sign-in, private repositories and pull requests. Callback: `/api/auth/callback`. |
| `ANTHROPIC_API_KEY` | Powers the analyst with Claude. On Vercel it can use AI Gateway credit instead. |

## API

| Endpoint | Use |
|---|---|
| `POST /api/scan` `{ repo, url, journeys }` | Streams scan stages as NDJSON, then the report. |
| `GET /api/check?repo=owner/name&url=...&fail=high` | For CI. `200` when healthy, `422` when failing. |
| `POST /api/pr` | Opens one prepared fix as a pull request (signed in). |
| `POST /api/verify` | Verification status of a repair pull request (signed in). |
| `GET /api/passport?t=<token>` | A passport and whether its signature is valid. |

## Tech stack

Next.js 16, React, TypeScript and Tailwind CSS on Vercel. Stateless: no database, and no repository code is stored. Sessions are an encrypted cookie; passports are signed with HMAC.
