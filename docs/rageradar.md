# RageRadar and the RageCoding wall

RageCoding (破防墙) is the community wall on the website: <https://fuckpilot.todomingo.company/rage/>.
It collects real stories of AI coding agents failing their users, from public communities, and lets visitors vote
("I felt this"), share and submit their own. RageRadar is the unattended engine behind it.

## How it runs

| Piece | Where | What it does |
| --- | --- | --- |
| Collector | `rageradar/`, run by `.github/workflows/rageradar.yml` every 3 hours | Collects, filters, analyzes, checks, scores, publishes, renders cards and reports |
| Watchdog | `.github/workflows/rageradar-watchdog.yml` + `rageradar/watchdog.mjs` | Fires when a 3-hour slot has no run, dispatches the collector once (`reason=watchdog`) and raises an alert issue |
| Data | `rageradar-data` branch (one commit, replaced each run) | `feed.<lang>.json`, `items/`, `reports/`, `social/`, `cards/`, `runs/` |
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
6. **Check facts**: the quote must appear in the post, every number in the title and summary must appear in the post,
   the source must still be online.
7. **Score** (0–100): specificity 30, resonance 25, relevance to what FuckPilot catches 20, entertainment 15,
   community heat 10 (platform engagement plus site votes).
   80+ publishes, 60–79 goes to the candidate pool, below 60 is dropped.
   Dead source, unclear permission, privacy risk, untraceable facts or missing translations never publish.
8. **Maintain**: pool items are re-scored with fresh votes and promoted when they qualify; published items are
   re-checked and withdrawn when the source is deleted.
9. **Discover**: search phrases, agent names and hashtags that keep appearing in accepted stories are added to the
   queries, capped, and retired when they stop finding anything.
10. **Output**: trilingual feeds, one record per event, daily and weekly reports with the Hall of Shame,
    social copy candidates, 1200×630 share cards.

## Scheduling, watchdog and alerts

GitHub's `schedule` trigger is best effort. On 2026-12-14/16 it fired only once (`RageRadar` run #11 on 12-15 at
10:06Z, 49 minutes after the 09:17Z slot) and then silently skipped five slots in a row; nothing in the repository
disabled it (workflow active, cron `17 */3 * * *` on `main`, not a fork, no concurrency block, no Actions incident).
So the collector does not rely on that trigger alone:

- **Watchdog** (`rageradar-watchdog.yml`, hourly at :47 and on every push to `main`): lists the runs of
  `rageradar.yml`. It dispatches with `reason=watchdog` only when the current slot (00:17, 03:17, … UTC) has no run
  at all 60 minutes after the slot started. It does nothing while a run is queued or running, and a run that
  already started in the slot counts whatever its outcome — a failing run is not re-dispatched in a loop.
- **Trigger provenance**: `rageradar/run.mjs` writes `trigger` into `runs/latest.json` and every
  `runs/history.json` entry. `schedule` means the real GitHub `schedule` event; `watchdog` means the watchdog
  dispatched it; `manual` is any other `workflow_dispatch` (a person or an agent clicking Run workflow); `local`
  is a run outside Actions. Only `schedule` runs count as unattended acceptance; a successful manual or watchdog
  run is not evidence that the cron fired.
- **Alerts**: failures open (or comment on) the single open issue labelled `rageradar-alert`
  (`rageradar/alert.mjs`, `issues: write` with the workflow's own token — no new secret). A fallback dispatch opens
  the same issue so a silent schedule gap becomes visible; a watchdog crash also alerts and fails its run.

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

## Sources

| Source | Status |
| --- | --- |
| Hacker News (Algolia API) | connected |
| Bluesky (public AppView) | connected |
| GitHub issues of the agents' repos | connected |
| Cursor forum, OpenAI community (Discourse JSON) | connected |
| V2EX (API v1 node lists) | connected |
| Mastodon (public hashtag timelines) | connected |
| DEV Community | connected |
| Reddit | not connected: the API answers 403 without a registered OAuth app and account |
| X | not connected: search needs the paid API; scraping is not allowed |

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
node rageradar/run.mjs --data .rageradar-data --no-site           # full run (needs a model provider, see below)
node rageradar/run.mjs --data .rageradar-data --no-model --no-site # collect and pre-filter only
```

Outside GitHub Actions, any OpenAI-compatible model can be used with `RAGERADAR_LLM_URL`, `RAGERADAR_LLM_KEY`
and `RAGERADAR_LLM_MODEL`. 
User stories: moderation (on topic, no abuse, no private data), redaction, an optional evidence link that must
open, then the same score. 80+ goes on the wall; 60–79 shows only under “New”, labelled as pending, and is
published as soon as “I felt this” votes lift it to 80.

## Cost

GitHub Actions minutes (public repository) and the Cloudflare free allowances for Pages Functions, D1 and
Workers AI (the analyze endpoint caps itself at 150 calls a day; the collector at 120). No paid service is required.
