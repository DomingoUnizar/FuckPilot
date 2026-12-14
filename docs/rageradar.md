# RageRadar and the RageCoding wall

RageCoding (破防墙) is the community wall on the website: <https://fuckpilot.todomingo.company/rage/>.
It collects real stories of AI coding agents failing their users, from public communities, and lets visitors vote
("I felt this"), share and submit their own. RageRadar is the unattended engine behind it.

## How it runs

| Piece | Where | What it does |
| --- | --- | --- |
| Collector | `rageradar/`, run by `.github/workflows/rageradar.yml` every 3 hours | Collects, filters, analyzes, checks, scores, publishes, renders cards and reports |
| Data | `rageradar-data` branch (one commit, replaced each run) | `feed.<lang>.json`, `items/`, `reports/`, `social/`, `cards/`, `runs/` |
| API and share pages | `site/functions/` (Cloudflare Pages Functions) | Feed + votes + submissions, `/rage/e/<id>` share pages, card images |
| Votes and submissions | Cloudflare D1 `rageradar` | One vote per visitor and story (salted hash, no IPs stored) |
| AI analysis | Workers AI (binding `AI`) behind `/api/rage/analyze` | Story analysis for the collector; moderation, scoring and translation of user stories |

Model order: the free OpenAI-compatible channel in repository secrets `RAGERADAR_FREE_URL`, `RAGERADAR_FREE_KEY`,
`RAGERADAR_FREE_MODEL` (at most 100 successful requests and 300 attempts a day), then Workers AI's free plan
(70 calls a day). When both are used up, analysis pauses and posts wait in the backlog. A billing, quota or auth
answer switches a channel off for the run; there is no paid fallback. To change supplier, replace the three secrets.

The workflow pushes the data branch with `GITHUB_TOKEN` and calls `/api/rage/analyze` with its
own GitHub Actions OIDC token (`permissions: id-token: write`); the endpoint checks the signature against GitHub's
keys and accepts only `rageradar.yml` on `main` of this repository, with a daily call cap.

## Pipeline

1. **Collect** from each enabled source, incrementally (per-source cursors and a seen-set). A failing query does not
   stop the source; a source that fails 4 runs in a row is paused for 6 runs and then retried.
   Requests are polite: per-host delay, retries with backoff, `Retry-After` honoured.
2. **Pre-filter** with keywords: an agent must be mentioned (or implied by the source) and a rage signal present;
   launches, ads, tutorials and job posts are dropped. No model cost so far.
3. **Dedupe** by source id, canonical link and near-identical text (cross-posts).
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
