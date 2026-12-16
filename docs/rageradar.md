# RageRadar and the RageCoding wall

RageCoding (破防墙) is the community wall on the website: <https://fuckpilot.todomingo.company/rage/>.
It collects real stories of AI coding agents failing their users, from public communities, and lets visitors vote
("I felt this"), share and submit their own. RageRadar is the unattended engine behind it.

## How it runs

| Piece | Where | What it does |
| --- | --- | --- |
| Collector | `rageradar/`, run by `.github/workflows/rageradar.yml` every 3 hours | Collects, filters, analyzes, checks, scores, publishes, renders cards and reports |
| Watchdog | `.github/workflows/rageradar-watchdog.yml` + `rageradar/watchdog.mjs` | Fires when a 3-hour slot has no run, dispatches the collector once (`reason=watchdog`) and raises an alert issue |
| Data | `rageradar-data` branch (one commit, replaced each run) | `feed.<lang>.json`, `items/`, `reports/`, `social/`, `cards/`, `runs/`, `state.json` (cursors, budget, backfill progress) |
| API and share pages | `site/functions/` in [DomingoUnizar/fuckpilot-site](https://github.com/DomingoUnizar/fuckpilot-site) (Cloudflare Pages Functions) | Feed + votes + submissions, `/rage/e/<id>` share pages, card images |
| Votes and submissions | Cloudflare D1 `rageradar` | One vote per visitor and story (salted hash, no IPs stored) |
| AI analysis | Workers AI (binding `AI`) behind `/api/rage/analyze` | Story analysis for the collector; moderation, scoring and translation of user stories |

Model order: the free OpenAI-compatible channel in repository secrets `RAGERADAR_FREE_URL`, `RAGERADAR_FREE_KEY`,
`RAGERADAR_FREE_MODEL` (at most 100 successful requests and 300 attempts a day), then Workers AI's free plan
(70 calls a day). When both are used up, analysis pauses and posts wait in the backlog. A billing, quota or auth
answer switches a channel off for the run; there is no paid fallback. To change supplier, replace the three secrets.

The workflow pushes the data branch with `GITHUB_TOKEN` and calls `/api/rage/analyze` and `/api/rage/maintain` with
its own GitHub Actions OIDC token (`permissions: id-token: write`); both endpoints check the signature against
GitHub's keys and accept only `rageradar.yml` on `main` of this repository. Analyze has a daily call cap; maintain
runs at most 30 times an hour and processes up to 5 pending submissions per call. Public submit/vote endpoints are
rate limited in D1 (atomic fixed windows) with per-visitor, global and daily caps, and submission links are checked
only after rejecting private-network targets.

## Pipeline

1. **Collect** from each enabled source, incrementally (per-source cursors and a seen-set). A failing query does not
   stop the source; a source that fails 4 runs in a row is paused for 6 runs and then retried.
   Requests are polite: per-host delay, retries with backoff, `Retry-After` honoured.
2. **Pre-filter** with keywords: an agent must be mentioned (or implied by the source) and a rage signal present;
   launches, ads, tutorials and job posts are dropped. No model cost so far.
3. **Dedupe** against everything ever seen, published, pooled, rejected, waiting in the backlog or already merged,
   using `history.json` on the data branch (hashes only, no text):
   - every fetched post key (kept 400 days), so nothing is re-analyzed after the working records are pruned;
   - a fingerprint of every pre-filtered post: two 64-bit SimHashes (3-grams and words), hashes of identity
     links (the specific issue/post/article, not docs or homepages) and of language-independent anchors
     (amounts with units such as $78,000 = 7.8万, versions, file names, commands, error codes, code spans),
     computed after removing bug-report environment blocks.

   | Relation | Rule | Result |
   | --- | --- | --- |
   | same post | same source id | skipped |
   | cross-post | one links to the other or both to the same discussion, or near-identical text | joins the event (`alsoOn`), not analyzed |
   | cross-language | same agent, other language, ≥ 3 shared anchors (≥ 60 %) | joins the event, not analyzed |
   | same event after analysis | same agent, close English summaries and ≥ 2 shared anchors | joins the event, not published twice |
   | similar fail, other user | close summaries but specifics differ or are missing | separate stories, marked `related` |

4. **Redact** before anything is analyzed or stored: secrets, emails, phone numbers, IPs, paths, links, @handles
   (`src/redaction.mjs`, shared with the app's share cards).
5. **Analyze** with a model (Workers AI through the website, batched, daily cap). The model must quote the post verbatim.
   Without a model answer the post waits in a backlog instead of being judged on keywords.
6. **Check facts and source provenance**: the full quote must appear in the post, every number in the title and
   summary must appear in the post, and the live source must still be online. A live `check()` also returns the
   canonical original-post URL, author, original posting time and post text; they must all match the stored
   record before `checks.provenance` becomes true. A confirmed mismatch (wrong/edited author, date, URL or
   evidence text) rejects the post; an unreachable check or an incomplete live payload leaves it in the pool,
   never published.
7. **Score** (0–100): specificity 30, resonance 25, relevance to what FuckPilot catches 20, entertainment 15,
   community heat 10 (platform engagement plus site votes).
   80+ publishes, 60–79 goes to the candidate pool, below 60 is dropped.
   Dead source, unverified source, unclear permission, privacy risk, untraceable facts or missing translations
   never publish.
8. **Maintain**: pool items are re-scored with fresh votes and promoted only after the provenance check passes;
   published items are re-checked. Only a definitive deletion (HTTP 404/410, removed/deleted status) withdraws
   immediately; network errors, rate limits (429), 5xx, Discourse 403 challenges and incomplete live payloads
   never withdraw or clear an already verified record. A live URL/author/date/content conflict hides the record
   immediately, fires a re-check error entry, and withdraws it only if the same conflict repeats on the next
   run; the failure counter is cleared after a clean verification. Published records without provenance
   (legacy rows) are re-checked first and stay hidden from the website until verified; legacy rows may adopt the
   live author.
9. **Discover**: search phrases, agent names and hashtags that keep appearing in accepted stories are added to the
   queries, capped, and retired when they stop finding anything.
10. **Output**: trilingual feeds, one record per event, daily and weekly reports with the Hall of Shame,
    social copy candidates, 1200×630 share cards.


## Source traceability (all platforms)

Every collected post, on every platform, must keep a real accessible original-post URL, its original posting
time, its author and verbatim original evidence. The rules are enforced in code, not only in prompts:

- **Fields**: raw items and stored records carry `url`, `postedAt`, `author` and `quote.text` (redacted verbatim
  evidence). `feed.<lang>.json` exposes `sourceId`, `author`, `postedAt`, `quote` and `url`.
- **Canonical links**: `rageradar/provenance.mjs` validates the canonical original-post pattern per source:
  HN `item?id=`, Bluesky `profile/<handle>/post/<rkey>`, Discourse `/t/.../<topicId>`, GitHub
  `/<owner>/<repo>/issues/<n>`, DEV `/<user>/<slug>`, V2EX `/t/<id>`, Mastodon `/@<user>/<id>`, Bilibili
  `/video/BV...`, Reddit `/comments/<id>`, X `/<username>/status/<id>`, YouTube `/watch?v=<id>`. Search result
  pages, search engines, aggregators, profiles, `x.com/i/web/status/` and mismatched ids are rejected. Missing
  authors, deleted/unknown placeholders and future/invalid dates are rejected before the model.
- **Link-content consistency**: every adapter's `check()` returns live canonical URL, author, original date and
  text (X uses `tweet.note_tweet.text || tweet.text` with author expansion; Grok/search summaries are never read
  or substituted). `verifySourceConsistency()` requires the stored and live URL/author/date (5-minute timestamp
  tolerance) and the stored evidence quote to match the live post text; a live content mismatch is rejected and a
  deleted/changed post is withdrawn on re-check.
- **Website guard and display**: the feed API and `/rage/e/<id>` share page call `isTraceableRecord()` and hide
  anything lacking `checks.provenance === true` or the required fields (user submissions keep their labelled,
  separately reviewed path). Wall cards and share pages display the author, exact original posting time (UTC),
  the evidence quote and a prominent **查看原帖 / View original post** button that opens the original platform in
  a new tab. Legacy records without provenance are hidden until a run re-verifies them and writes `author` and
  `checks.provenance` back.

## Scheduling, watchdog and alerts

GitHub's `schedule` trigger is best effort. On 2026-12-14/16 it fired only once (`RageRadar` run #11 on 12-15 at
10:06Z, 49 minutes after the 09:17Z slot) and then silently skipped five slots in a row; nothing in the repository
disabled it (workflow active, cron `17 */3 * * *` on `main`, not a fork, no concurrency block, no Actions incident).
So the collector does not rely on that trigger alone:

- **Watchdog** (`rageradar-watchdog.yml`, at :07/:27/:47 every hour and on every push to `main`): lists the runs of
  `rageradar.yml`. It dispatches with `reason=watchdog` only when the current slot (00:17, 03:17, … UTC) has no run
  at all 60 minutes after the slot started. It does nothing while a run is queued or running, and a run that
  already started in the slot counts whatever its outcome — a failing run is not re-dispatched in a loop.
  Checking three times an hour narrows the blind window after the 60-minute grace period without adding model
  calls: every check after the first successful dispatch sees the dispatched run in the slot and exits.
- **Trigger provenance**: `rageradar/run.mjs` writes `trigger` into `runs/latest.json` and every
  `runs/history.json` entry. `schedule` means the real GitHub `schedule` event; `watchdog` means the watchdog
  dispatched it; `manual` is any other `workflow_dispatch` (a person or an agent clicking Run workflow); `local`
  is a run outside Actions. Only `schedule` runs count as unattended acceptance; a successful manual or watchdog
  run is not evidence that the cron fired.
- **Alerts**: failures open (or comment on) the single open issue labelled `rageradar-alert`
  (`rageradar/alert.mjs`, `issues: write` with the workflow's own token — no new secret). A fallback dispatch opens
  the same issue so a silent schedule gap becomes visible; a watchdog crash also alerts and fails its run.
- **External heartbeat (optional, needs owner credential)**: GitHub's scheduler controls the watchdog too (its
  12:47Z check ran late at 13:45Z on 2026-12-16). If both workflows are dropped, a free external cron such as
  cron-job.org or a Cloudflare Worker cron can POST
  `https://api.github.com/repos/DomingoUnizar/FuckPilot/actions/workflows/rageradar-watchdog.yml/dispatches`
  with body `{"ref":"main"}` and header `Authorization: Bearer <fine-grained PAT>` every 15–20 minutes. The PAT
  only needs repository **Actions: write** (or classic scope `workflow`) on `DomingoUnizar/FuckPilot`; put it in
  the external service's secret store, never in this repository. Even this heartbeat is deduplicated by the
  watchdog's slot check, so it cannot add duplicate runs or model calls.

## Interruptions and repeats

- Every model answer is written to `cache/analyses.json` right after the call; a run that dies later keeps it
  (the workflow stores only the cache after a failed run), and the next run reuses it instead of asking again.
- All files are written atomically; `history.json` is saved before the working records.
- Item ids are derived from the source post, a post key is never analyzed twice, and the data branch is
  pushed with `--force-with-lease` against the commit the run started from, so overlapping runs cannot
  overwrite each other.
- `runs/latest.json` is written after the website `maintain` call, so its result (`reviewed`, `pending`, an
  `error`, or `skipped:no-oidc` / `skipped:site-disabled`) is recorded there and summarised in the matching
  `runs/history.json` entry. The workflow prints `trigger` and `maintain` in the step output as well.

## Historical backfill (last six months)

The backfill widens the search to the last 180 days (`BACKFILL.maxAgeDays` in `config.mjs`) to fill the content
library with the stories that incremental collection missed. It is not a separate pipeline: every post found
goes through the same pre-filter, history dedupe, daily model budget, fact checks, scoring, publishing and
maintenance, and costs nothing beyond the existing free channels.

- **Batched queries** (`rageradar/backfill.mjs`, `BACKFILL` in `config.mjs`): one task is one source query inside
  the fixed window, ordered so the most-watched coding agents × typical failures come first, then the remaining
  agents, failures and broader scenarios, forum phrases, GitHub issue phrases, DEV tags, Bilibili queries, Reddit
  queries, X queries and YouTube queries. The expanded plan has 665 tasks across 10 platforms (457 active now;
  Reddit 98, X 74 and YouTube 36 are listed but skipped until their credentials are configured and enabled).
  Hacker News (Algolia `search`, relevance/points), Bluesky (`sort=top`, including Chinese and Spanish phrases and
  agent × failure combinations), the Discourse forums (`order:likes`), GitHub issues (`sort=reactions`), DEV
  (`top`, tag lists) and Bilibili (public HTML search + view API for original date/description/stats) are queried
  with the window built into the request. Mastodon (no unauthenticated search: `v2/search` returns empty) and
  V2EX (no history API) stay incremental-only. Zhihu and Xiaohongshu need a logged-in cookie plus request
  signatures, so they are documented as blocked instead of being scraped unreliably.
- **Starting and progress**: `--backfill` (or `workflow_dispatch` with `backfill: true`) starts a sweep and
  records its window and finished task ids in `state.backfill` (`active`, `since`, `until`, `done`, `failed`)
  on the data branch. While `active` is true, later ordinary runs (scheduled, watchdog or manual) continue the
  next unfinished tasks automatically without repeating finished ones; `--backfill` resumes the same sweep.
  A task that fails twice is skipped so it cannot block the sweep. When the plan grows (new agents, scenarios or
  newly enabled platforms), a newly started sweep carries over finished task ids that are still in the plan so it
  only fetches the new coverage instead of redoing months already collected.
- **Budget-paced**: before each task the run checks the model router; when both free channels are used up for
  the day it stops asking for new tasks (`stopReason: budget`), saves the state and the next day's run continues
  where it stopped. Up to `BACKFILL.tasksPerRun` (40) source queries are attempted per run. Posts that do not
  get a model answer wait in the usual backlog.
- **Original dates**: `postedAt` is kept as the event's original publishing date in the item record and the
  feed; `publishedAt` is only the time RageRadar put it on the wall (the feed is ordered by `publishedAt`).
- **End of the sweep**: when no task is left, `state.backfill.active` becomes false and `completedAt` is set;
  the next run is incremental again. Incremental cursors are never touched by backfill, so daily collection
  picks up from the cursor it had when the sweep began and dedupe skips anything already seen.
- **Logs**: `runs/latest.json` and `runs/history.json` record `mode` (`backfill` or `incremental`) and, for a
  sweep run, `backfill: { since, until, total, done, remaining, doneThisRun, stopReason }`. `trigger` keeps its
  meaning: a backfill started or continued by a manual dispatch is still `manual`, never `schedule`.

## Platform credentials and blocked platforms

The adapters for Reddit, X and YouTube are implemented and unit-tested, but `SOURCES[id].enabled` stays `false`
until credentials exist so a sweep cannot burn retry attempts on an unconfigured platform. Secrets are read by
`.github/workflows/rageradar.yml` from GitHub Actions secrets:

| Platform | Needed credential | Notes |
| --- | --- | --- |
| Bilibili | none | Public search HTML (no extra query params, which trigger risk control) plus public video view API with an anonymous `buvid3`/`buvid4` cookie from `/x/frontend/finger/spi`; original `pubdate`, description and stats come from the view API. Search queries target concrete coding-agent failures/rants/实测失败 across agents; results must mention a coding agent plus a failure/rant signal and are screened for ads, tutorials, news and generic commentary before analysis. Source checks treat removed-state codes as deletion and other errors as transient. |
| Reddit | `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET` (optional `REDDIT_USER_AGENT`) | Free app at <https://www.reddit.com/prefs/apps>; application-only OAuth `client_credentials` reads public posts. Adapter calls `/search?sort=top&t=year` for backfill and `/search?sort=new&t=month` incrementally; no account password is stored. |
| X | `X_BEARER_TOKEN` | Six-month history requires full-archive search (`/2/tweets/search/all`), available only with Enterprise/Academic API access; the standard paid Basic tier's recent search covers only 7 days. The adapter reports a clear error if a token lacks full-archive access. |
| YouTube | `YOUTUBE_API_KEY` | Free key from Google Cloud with YouTube Data API v3 enabled (10,000 units/day). Each backfill task costs 101 units (`search.list` 100 with `order=viewCount` inside the window + one batched `videos.list` for stats/status); incremental runs use 6 queries per run (~606 units). The key is never put into error messages or run logs. |
| Zhihu | `ZHIHU_OPEN_API_SECRET` (planned) | Anonymous web search needs a logged-in cookie and `x-zse-96` signature and is not used. Zhihu Data Open Platform offers an official search API with Bearer access secret and free developer quota (real-name terms apply); an adapter can be added once the user supplies an official access secret. |
| Xiaohongshu | not connected | The official open platform covers e-commerce/shop-authorized data and does not provide public note search; personal login cookies and unlicensed scrapers are not deployed. |


### User-assisted credential onboarding

Run `node scripts/rageradar-preflight.mjs reddit|youtube` locally with the candidate credentials exported in the
environment before enabling anything. For X, `node scripts/rageradar-preflight.mjs x <status-url>` verifies one
known status URL through X's official public embed endpoint even without a bearer token. The preflight performs
one read-only request through the real adapter and prints only counts and a sample URL/date/boolean fields —
never a token. Do not commit credentials or paste them into issues, logs or chat.

To add a GitHub Actions secret: repository **Settings → Secrets and variables → Actions → New repository
secret**, enter the exact name below, paste the value, save; then tell the operator or continue with the preflight
step. Secrets are never readable back from GitHub after saving. After saving, the operator can run **Actions →
RageRadar Credential Preflight → Run workflow** and choose `youtube` or `reddit`; that workflow uses the real
adapter once and prints only the safe summary (no secret, no content dump). A local preflight works the same way
if the variables are exported in the shell.

- **Reddit**: Reddit closed new requests for public Data API access on 2026-10-31 and requires approved apps to
  register by 2027-01-12; the free tier is limited to approved non-commercial apps (about 100 queries/minute per
  OAuth client). If you already have an approved app (or obtain approval), open <https://www.reddit.com/prefs/apps>
  (create an app if yours is gone; use the client ID and secret, not your password), add
  `REDDIT_CLIENT_ID` and `REDDIT_CLIENT_SECRET`; optionally add a descriptive `REDDIT_USER_AGENT` such as
  `RageRadar/1.0 by u/<your-reddit-name> (+https://fuckpilot.todomingo.company/rage/)`. Then run the preflight.
  No Reddit password or user cookie is used. If your account cannot create or register an approved app, the
  compliant alternative is to request Reddit Data API approval; unofficial mirrors, Pushshift-style archives,
  unauthenticated HTML/JSON scraping and RSS replay are not reliable or licensed for unattended historical search
  and are not enabled.
- **YouTube**: In Google Cloud Console create or select a project, enable **YouTube Data API v3** under
  *APIs & Services → Library*, then *Credentials → Create credentials → API key* and restrict the key to the
  YouTube Data API v3 (keep it server-side; GitHub Actions has no fixed IP). Add it as `YOUTUBE_API_KEY`, then run
  the preflight. New Google Cloud projects normally receive 100 `search.list` calls/day plus 10,000 units/day for
  `videos.list`; check the project's quota page before a large backfill. One preflight search costs one
  `search.list` call plus one batched `videos.list` call.
- **X**: X removed the free tier for new developers in February 2026; public search via the official API is
  pay-per-use (about $0.005 per returned post), while six-month full-archive search is Enterprise/Pro-only.
  Because the project must not purchase services automatically and automated scraping/mirrors violate X's terms
  or cannot guarantee original-text verification, the X adapter stays ready and disabled for keyword collection
  until an eligible credential is explicitly provided. Recent incremental search (7 days) can use the existing
  adapter if a token with recent-search access is supplied; six-month backfill cannot be honestly delivered
  without full-archive access. Non-API options evaluated in December 2026: Nitter/RSSHub/self-hosted scrapers
  and web-search scrapers are blocked or violate X terms; third-party tweet resellers require paid keys or lack
  reliable provenance; Brave Search API now requires a card even for its monthly credit, and Google Custom Search
  JSON API is closed to new customers and ends 2027-01-01, so neither is a no-cost unattended path. X's official
  public embed/syndication endpoint *can* verify a known status URL (author, original text, UTC timestamp) and is
  wired into `check()`/preflight as a no-credential fallback, but it provides no keyword discovery. The only free
  discovery route is X's case-by-case **Public Utility** programme (publish the app in the Developer Exhibit, then
  apply from that listing); approval is not guaranteed, and any approved full-archive token can be added as
  `X_BEARER_TOKEN`. Grok summaries or search-result pages are never used as original evidence.
- **Zhihu / Xiaohongshu**: unattended collection stays disabled; neither platform offers a reliable anonymous
  public search API and personal login cookies must not be deployed. Only official partner/developer programme
  credentials (with written permission for this use) would make an adapter viable; until then there is no
  compliant unattended source to enable.

After adding the secrets, set the matching `SOURCES.<id>.enabled = true` in `rageradar/config.mjs`, run
`node scripts/site-sync.mjs ../fuckpilot-site/site`, commit the config (and the synced website copy), then start
or resume a backfill with `sources=reddit`, `sources=x` or `sources=youtube`. The adapters use the same model
budget, dedupe, quality checks, publishing and maintenance pipeline.

## Sources

| Source | Status |
| --- | --- |
| Hacker News (Algolia API) | connected; backfill through `search` with date window |
| Bluesky (public AppView) | connected; backfill through `searchPosts` (`sort=top`, `since`/`until`) |
| GitHub issues of the agents' repos | connected; backfill with `created:` range and `sort=reactions` |
| Cursor forum, OpenAI community (Discourse JSON) | connected; backfill with `after:`/`before:` and `order:likes` |
| V2EX (API v1 node lists) | connected; no history API, incremental-only |
| Mastodon (public hashtag timelines) | connected; no unauthenticated search, incremental-only |
| DEV Community | connected; backfill through `top` tag lists inside the window |
| Bilibili | connected (no credentials): backfill through public search HTML + view API; original `pubdate` and stats kept |
| Reddit | adapter ready, disabled until `REDDIT_CLIENT_ID`/`REDDIT_CLIENT_SECRET` are configured |
| X | adapter ready for keyword search disabled until `X_BEARER_TOKEN` with full-archive access is configured; known status URLs can be provenance-checked through X's official public embed endpoint without a token (no keyword discovery) |
| YouTube | adapter ready, disabled until `YOUTUBE_API_KEY` is configured |
| Zhihu, Xiaohongshu | blocked: need logged-in cookie + request signatures; no unattended public path |

Adding a source: write `rageradar/sources/<id>.mjs` with `collect`, `check` and optionally `enrich`,
register it in `sources/index.mjs` and `config.mjs`.

## Website copies

The website repository keeps copies of `rageradar/config.mjs`, `rageradar/score.mjs`, `src/redaction.mjs` and
`dashboard/js/community-data.js`. After changing one of them here, run
`node scripts/site-sync.mjs <fuckpilot-site>/site` and commit the result there; `--check` fails when a copy is stale.

## Changing the model supplier

The model is an OpenAI-compatible endpoint chosen by three repository secrets (`RAGERADAR_FREE_URL`,
`RAGERADAR_FREE_KEY`, `RAGERADAR_FREE_MODEL`), with Workers AI's free plan as the fallback. Replacing the supplier
means replacing those secrets; removing them leaves Workers AI alone. Budgets are in `rageradar/config.mjs`
(`freeOkPerDay`, `freeAttemptsPerDay`) and batch sizes in `rageradar/batching.mjs`; none of the code depends on a
particular supplier.

## Running it by hand

```sh
node rageradar/run.mjs --data .rageradar-data --no-site             # full run (needs a model provider, see below)
node rageradar/run.mjs --data .rageradar-data --no-site --backfill # start or resume the six-month backfill
node rageradar/run.mjs --data .rageradar-data --no-model --no-site  # collect and pre-filter only
```

On GitHub Actions the same sweep is started (or resumed) with Run workflow → `backfill: true`, or
`gh workflow run rageradar.yml -f backfill=true`; an optional `sources` input limits that run's tasks to those
sources (for example `sources=reddit,x` once credentials are configured). Because `workflow_dispatch` runs are
recorded as `trigger: manual`, they are not evidence of unattended scheduled collection. The sweep continues by
itself on following ordinary runs until every task is done, or pauses at the daily model budget and resumes the
next day.

Outside GitHub Actions, any OpenAI-compatible model can be used with `RAGERADAR_LLM_URL`, `RAGERADAR_LLM_KEY`
and `RAGERADAR_LLM_MODEL`. 
User stories: moderation (on topic, no abuse, no private data), redaction, an optional evidence link that must
open, then the same score. 80+ goes on the wall; 60–79 shows only under “New”, labelled as pending, and is
published as soon as “I felt this” votes lift it to 80.

## Cost

GitHub Actions minutes (public repository) and the Cloudflare free allowances for Pages Functions, D1 and
Workers AI (the analyze endpoint caps itself at 150 calls a day; the collector at 120). No paid service is required.
