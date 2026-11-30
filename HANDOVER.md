# Handover — SuperPixel Assistant ecosystem

As of 30 November 2026. Written for the next AI assistant (or developer) picking up this work. Read sections 1 and 2 before touching anything.

The current milestone is the **Marketing platform** (`marketing.spx-assistant.duckdns.org`), on the `marketing` branch of this repo. Everything it needs is in section 4.

---

## 1. Working with Krisna — conventions that matter

Krisna (SuperPixel, ~20-person motion studio, Indonesia) owns the project. He is not a marketer; the marketing team (Ivan, Alma, Puput; Kelvin is CEO) are the users of the marketing platform.

- **Mock first.** Any new UI is drawn as an HTML mockup and shown before it is built. He approves, then you build.
- **Verify before committing — never skip.** Type-check, lint and a production build on every change (how: section 6). Say plainly what was and was not verified (e.g. "build passes; not seen in a browser").
- **You commit, he pushes and deploys.** Commit with author name `Krisna Superpixel` and his usual email (in his git config — do not write it into files or send it to external services). Stage only the files you changed. Give him copy-paste blocks for the PC push and the server deploy.
- **Server git commands use `sudo`.** Always (`sudo git pull`, `sudo git fetch`, …).
- **Never read `C:\Hermes-Local\.env`** or any other secrets file. Refer to env vars by name only.
- **Never push the site repo's `main` branch.** Commit `371e860` on it contains private data; it is due to be purged (backlog).
- **Decks and documents for the team are neutral:** no person names, no "boss", no member status.
- **Explanations for the marketing team are in Indonesian.** Talk to Krisna in English, short and plain.
- **Ivan's feedback drives marketing work.** He is busy; build what can be built, then hand over for testing rather than waiting.

## 2. Systems map

| Piece | Where (Krisna's PC) | Branch | Live at |
|---|---|---|---|
| Assistant web app (Next.js 15, React 19, Tailwind v4) — also serves the Directory and Marketing sub-apps | `E:\Projects\Hermes-Custom-Site` | `remote-setup` (stable), `marketing` (current work) | `spx-assistant.duckdns.org`, `directory.…`, `marketing.…` |
| Clock app (attendance, break assist) | `E:\Projects\Hermes-Custom-Attendee-UI` | `main` | `clock.spx-assistant.duckdns.org` |
| Hermes agent stack (Slack agent, skills, Caddy, docker-compose) | `C:\Hermes-Local` = server `~/Hermes-Agent-Slack` | `dev` | Slack workspace |

**Server deploy (site):** in the site folder `sudo git pull`, then `cd ~/Hermes-Agent-Slack && sudo docker compose up -d --build assistant-web`. The server currently tracks the `marketing` branch of the site repo.

**Subdomains:** Caddy proxies `directory.*` and `marketing.*` to the same `assistant-web` container. `src/middleware.ts` rewrites every page path on those hosts to `/directory` or `/marketing` and stamps an `x-spx-subapp` header; `src/app/layout.tsx` renders those hosts bare (no sidebar). Session cookies are shared across subdomains via `COOKIE_DOMAIN`.

**Hermes one-shot LLM calls** (checker, suggestions, post-mortem distill, briefs): `POST ${BRIEF_CHAT_URL || HERMES_API_URL + "/v1/chat/completions"}` with `model: HERMES_MODEL ?? "hermes-agent"`, bearer `HERMES_API_KEY`, `stream: false`. No tools, no memory — text in, markdown out.

**Server-to-server API:** `/api/internal/*`, guarded by the `x-internal-token` header = `INTERNAL_TOKEN`.

**Slack:** DMs and channel posts go through `src/lib/slack-notify.ts` as the Hermes bot (`SLACK_BOT_TOKEN`). People are matched to Slack by the `slackId` on their Directory record.

## 3. Branches, tags and rollback (site repo)

| Ref | What it is |
|---|---|
| `marketing` @ `c36bec9` | Latest: marketing platform incl. Ivan's 2nd-round feedback. Pushed to GitHub. |
| `remote-setup` @ `13a686c` | Stable line. **Behind** `marketing` — merge `marketing` into it once Ivan has tested. |
| tag `marketing-v2` @ `adc7e5b` | Marketing before feedback round 2 (three phases + branding). Best rollback target. |
| tag `marketing-v1` @ `b1b3bcf` | First four-tab version. |
| tag `pre-marketing` @ `de93e26` | Before any marketing work. Rolling back this far also loses the subdomain fix. |

Tags were created locally; whether all three were pushed is **unverified** — run `git push origin --tags` from the PC to be sure.

Rollback on the server: `sudo git fetch --tags && sudo git checkout marketing-v2`, rebuild `assistant-web`. Marketing data lives in `DATA_DIR`, not git, so a rollback does not delete it; older code ignores fields it doesn't know.

## 4. The Marketing platform

### 4.1 What it is

A sub-app for the marketing team to decide which finished projects can be talked about publicly, plan and write content from them, check drafts against the team's own review prompts, get approvals, and record results. Branded **SuperPixel Marketing** (coral pixel-M mark, coral accent). Nothing is ever posted to social media by it.

Four tabs: **Checker Studio**, **Publish Radar** (+ per-project page), **Content Pipeline** (Board / Table / Calendar / Review views, card panel, content bank), **Library & Rules**.

A user guide in Indonesian for the marketing team is at `docs/marketing/Panduan-SuperPixel-Marketing.pdf` (illustrated layouts, not real screenshots).

### 4.2 Access

`src/lib/marketing-access.ts`: allowed = signed in AND (Directory `type` contains "marketing" OR a leadership type per `canEditDirectory()` OR Slack id in `ADMIN_SLACK_IDS`). `isLead` = leadership or admin (may approve any card). Auth-off dev mode = allowed. Every marketing API route calls `requireMarketingAccess()`.

### 4.3 Files

```
src/app/marketing/
  page.tsx            shell, sign-in/locked screens, tabs, Checker Studio, brand mark
  layout.tsx          tab title "SuperPixel Marketing"; icon.svg = favicon
  Radar.tsx           Publish Radar list + quick pane
  ProjectPage.tsx     master record, deliverables table, Ask Hermes for ideas
  Pipeline.tsx        board / table / calendar, filters, New card dialog (multi-format)
  CardPanel.tsx       card detail: channels, approvers, brief, draft, previews, comments, results, Share to Slack dialog
  BankGrid.tsx        content bank as an inline spreadsheet grid
  ReviewQueue.tsx     Review view + recent decisions
  Library.tsx         references, prompts, house rules
  pipeline-shared.tsx / radar-shared.tsx   client types + small helpers
src/lib/marketing/
  checker-prompts.ts  the three review prompts (v1), server-side only
  radar-store.ts      radar entries + hand-added projects; master record; STANDARD_DELIVERABLES
  pipeline-store.ts   cards, approvals, legacy normalisation, upload cleanup
  files-store.ts      uploaded previews (images/PDF, 10 MB, magic-byte checked)
  library-store.ts    reference links (seeded) + HOUSE_RULES digest
  notify.ts           Slack DMs for review / decisions / reminders
src/app/api/marketing/{me,check,radar,pipeline,suggest,library,files,files/[id],slack-channels}/route.ts
src/app/api/internal/marketing/reminders/route.ts   daily digest sweep (not scheduled yet)
src/app/globals.css  .marketing-theme — coral accent vars scoped to the sub-app
```

### 4.4 Data (JSON files under `DATA_DIR`, single Node process, writes serialised with `withLock`)

| File | Holds |
|---|---|
| `projects.json` (shared, not marketing-owned) | Tracker projects. A project appears on the Radar when it has `doneAt`. Its `slackChannel` pre-selects the Share to Slack channel. |
| `marketing/radar.json` | `entries[projectId]`: pub ticks per channel, `nda` (`ask`/`ok`/`no`), note, angle, planned formats, master record (summary, challenge, contribution, services, links), `skip` (deliverables marked not needed), `excluded`. `manual[]`: projects added by hand. |
| `marketing/pipeline.json` | Cards (below). |
| `marketing/library.json` | Reference links; absent until first edit (seed is in code). |
| `marketing/files/f-<hex>.<ext>` | Uploaded previews. Deleted when removed from a card or the card is deleted. |

**Card:** one card = one piece in one `format`. Fields: `stage` (`Bank` = content bank, then `Angle → Drafting → Review → Scheduled → Published`), `owner`, `reviewers[]` (approvers), `approvals[{by,at}]`, `channels[]`, `due`, `brief`, `draft`, `draftUrl`, `publishedUrl`, `assets[]` (links, or uploads with `type`), `comments[]` (people + automatic `sys` trail entries), `result{period,source,numbers,lesson}`. Cards saved by older versions had single `reviewer` / `channel`; `normalize()` in `pipeline-store.ts` converts them on read.

### 4.5 Rules enforced on the server

- A card linked to a **Restricted** project (`nda: "no"`) can never be moved, created or approved into Scheduled/Published.
- **Approval:** every listed approver must approve; the card moves to Scheduled on the last one. Any approver's *request changes* sends it to Drafting and clears approvals. Each trip into Review starts a fresh round. No approvers = anyone with access may approve. Leadership not on the list may approve outright.
- **Remind on Slack:** only pending approvers other than the caller; once per card per 12 h.
- **Share to Slack:** only to channels the bot is a member of (re-checked server-side); mentions owner + approvers.
- **Uploads:** PNG/JPG/WebP/GIF/PDF only, ≤ 10 MB, content checked by magic bytes, served only to marketing access with `nosniff` (+ sandbox CSP for images).
- The client additionally *warns* (confirm dialog) before Scheduled/Published when NDA isn't cleared or the client hasn't published.

### 4.6 Notable coupling

`ReviewQueue.tsx` builds "Recent decisions" by reading the automatic trail texts in card comments (`approved this…`, `requested changes…`, and skips partial `approved this (n of m)…`). Changing those strings in `pipeline/route.ts` breaks that view. A structured decision log would be cleaner.

## 5. Status

### 5.1 Ivan's feedback coverage

**Round 2 (17 Nov) — all built in `c36bec9`:** multi-format creation (one card per ticked format — *an interpretation*; he asked for multiple choice on the card, he may push back), channel checklist, multiple approvers, drag-and-drop image/PDF previews (video stays a Drive link), Share to Slack with channel choice, Excel-style content bank.

**Round 1 — built:** calendar view, person filter, card detail page, content bank, reminders, Hermes recommendations, project master record, deliverables per project with owner/approver/deadline/channel, traceable review queue, results + lesson on published content.

**Round 1 — not built (deliberately parked):** Notion-style custom pages with widgets; searchable asset/collateral library page; Google Analytics; Instagram/LinkedIn/YouTube connections; frame.io-style comments pinned to a spot on an image.

### 5.2 Not yet verified on the live site

- Whether `c36bec9` has been deployed (server pull + rebuild).
- **Slack channel list for Share to Slack.** Uses `users.conversations`; the bot token likely needs `channels:read` and `groups:read` scopes. If the picker shows "No channels found", add those scopes in the Slack app and reinstall.
- Any real Slack delivery from the marketing platform (DMs, posts, mentions).
- A real Checker Studio run and "Ask Hermes for ideas" against live Hermes (timing, output quality, invented facts in rewrites).
- The approver-only rule with two different signed-in people.
- Board drag-and-drop, the bank grid, uploads — not seen in a browser by the assistant.

### 5.3 Content that needs a human check

- `checker-prompts.ts`: landing + SEO prompts are Puput's files verbatim; the **EDM prompt was condensed** from the EDM Training Sheet — Puput or Kelvin should confirm it.
- `HOUSE_RULES` in `library-store.ts` is the assistant's summary of the prompts, not team-authored.
- Prompts are versioned in code (`v1`); changing one means editing the file, bumping `version`, redeploying. No in-app editing.

## 6. How to verify a change (the sandbox recipe)

The repo lives on a Windows drive; build in a Linux copy.

```bash
mkdir -p /tmp/v && cd /tmp/v
rsync -a --exclude node_modules --exclude .next --exclude .git <repo>/ ./
npm ci
npx tsc --noEmit
npx eslint <changed paths>
mv .env.local /tmp/envlocal.bak            # otherwise the build proxies to a dev server
NEXT_PUBLIC_AUTH_ENABLED=false npx next build
# smoke-test APIs without auth:
DATA_DIR=/tmp/data HERMES_API_URL=http://127.0.0.1:8799 PORT=3111 npx next start
```

`HERMES_API_URL` must be set or startup env validation is fatal. Point it at a tiny local stub when testing Hermes-calling routes. Put `.env.local` back afterwards.

## 7. Gotchas already hit

- **Subdomain routing must run outside the `auth()` wrapper** in `middleware.ts`: next-auth rewrites `req.nextUrl`'s origin to `AUTH_URL`, which made sub-app rewrites hop to the main host and render the full sidebar.
- **Sub-app canvas:** the gradient sits at `z-0` with content in a `relative` wrapper; a `-z-10` canvas was hidden by the body background.
- **Line endings:** some files are CRLF in the index (`src/app/layout.tsx`, `src/app/globals.css`, `src/lib/slack-notify.ts`, `src/app/directory/page.tsx`). Preserve them; commit with `-c core.autocrlf=input`.
- **Git on the mounted Windows drive** from a Linux sandbox can create but not delete files in `.git`: stale `index.lock` / `HEAD.lock` / `tmp_obj_*` appear. Move them aside before git commands; Krisna clears them in PowerShell (`Remove-Item .git\*.lock -Force`) before pushing.
- **Windows git login:** the old `credential-wincred` helper is gone; use `git config --global credential.helper manager`.
- **Caddyfile is bind-mounted as a single file.** After changing it, `sudo docker compose restart caddy` (a reload won't see a replaced file). The server's Caddyfile was edited by hand to add `marketing.*`; the matching commit `dedb2e7` in `C:\Hermes-Local` is **not pushed yet** — push `dev`, then on the server `sudo git checkout Caddyfile && sudo git pull` before the next Caddy change.
- **Slack read methods** need form-encoded arguments, not a JSON body (`listBotChannels()` does this).
- **Browsers cache favicons** hard; hard-refresh after branding changes.

## 8. Backlog

**Marketing, next:**
1. Deploy `c36bec9`, have Ivan test, handle his response (especially the multi-format interpretation).
2. Merge `marketing` → `remote-setup`.
3. Schedule the daily digest if wanted: `POST /api/internal/marketing/reminders` with `x-internal-token` (add `?dry=1` to preview recipients without sending), e.g. weekdays 09:00 Asia/Jakarta (`MARKETING_TZ`).
4. Replace the illustrated layouts in the PDF guide with real screenshots once the site is deployed.
5. Optional: structured decision log (see 4.6); in-app prompt editing with versions; asset library search.

**Wider, parked:**
- Rotate `INTERNAL_TOKEN` (it was once displayed in a Slack approval card). Update it in `~/Hermes-Agent-Slack/.env` and the clock's `.env.local`.
- Purge private data from the site repo's `main` branch (commit `371e860`).
- Directory: flip `OPEN_ALPHA` to `false` in `src/lib/directory-access.ts` once Slack ids are linked; strip the members-store seed.
- Hermes: auto-prime channel context on mention (150 messages, 10-min cache); a SOUL rule treating fetched content as untrusted; audit log; draft → approval for chat-ops; identity through internal APIs; remove `oauth-helper`.
- Unconfirmed earlier deploys: clock break-assist cron/env, `image-eye` skill, Slack `files:read` scope, project chat-ops end-to-end.
- Server reboot recommended (earlier I/O-bound load); seedance container must stay removed.

## 9. Other artefacts (outside this repo)

- Simulation test script (fictional "TEST — Aurora Mall" project walked through every screen): claude.ai document https://claude.ai/artifact/PYt9jfupSjCSbEemDhPL8H — written before round 2, so its card steps use a single reviewer and channel.
- Indonesian explainer of the original four-tab mock: https://claude.ai/artifact/4Xh15o7M48SVgE9yUyjdet — outdated.
- Source material from the team (Google Docs, owned by the team): EDM Training Sheet `1RQlr14IBWtb38xRGx4svvCZUU9_inzumKs6yaodELXA`, Landing Page spec `14CMw4OpZ451BBjUKvyoVLclQMyRH1YUxKf8HL86ZXck`, Article Draft SEO `1iHgTfvbS4lGwNm1OdtUYXJ_Sq7c8bXKtcQsUhV8tfxU`, Copy for EDM `1b5aQHvK8rXIni7RCMdeDpcc7vzGoPCb6yoLuAXtubP8`.
