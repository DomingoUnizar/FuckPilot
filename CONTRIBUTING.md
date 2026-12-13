# Contributing to FuckPilot

**English** · [简体中文](CONTRIBUTING.zh-CN.md) · [Español](CONTRIBUTING.es.md)

Thanks for helping. FuckPilot roasts **AI coding agents**, never people, and everyone is welcome to make it better: you do not need to write code. Contributions are accepted under the [MIT License](LICENSE) and every accepted contribution, code or not, is credited in [CONTRIBUTORS.md](CONTRIBUTORS.md). Read the [code of conduct](CODE_OF_CONDUCT.md) and how we balance [open source and commercial work](docs/community/open-source-and-commercial.md).

Not sure where to start? Visit the [community page](https://fuckpilot.todomingo.company/community/), open the **Community** tab in the FuckPilot dashboard, or ask in [Discussions](https://github.com/DomingoUnizar/FuckPilot/discussions).

## No code needed

| I want to… | Do this |
|---|---|
| Fix a translation or add a language | Open the [translation form](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=translation.yml). Paste the location, original text and your wording. |
| Share a persona I made | In the dashboard, create a persona under **Voice & Workshop**, export the share code and submit it with the [persona form](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=persona_pack.yml). |
| Share a funny moment | Export a redacted card from **Moments & Stats** and post it in [Discussions › Show and tell](https://github.com/DomingoUnizar/FuckPilot/discussions/categories/show-and-tell). |
| Report a bug | Use the [bug form](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=bug_report.yml) with version, steps, expected and actual results. |
| Test my OS or agent | Use the [compatibility form](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=adapter_evidence.yml). A partial result helps. |
| Improve the design | Use the [design form](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=design_feedback.yml) with a screenshot or sketch. |
| Suggest a feature | Discuss it in [Ideas](https://github.com/DomingoUnizar/FuckPilot/discussions/categories/ideas) or use the [feature form](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=feature_request.yml). |

Starter tasks carry the labels [`good first issue`](https://github.com/DomingoUnizar/FuckPilot/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22) and [`no-code`](https://github.com/DomingoUnizar/FuckPilot/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22no-code%22). Comment on an issue to claim it; a maintainer will assign it to you.

## With code

- **Fix or build something.** Pick a [`good first issue`](https://github.com/DomingoUnizar/FuckPilot/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22), or check the [roadmap](docs/ROADMAP.md) before proposing larger work.
- **Edit translations directly.** Dashboard strings live in `dashboard/i18n/{zh,en,es}.js`, CLI strings in `src/i18n/cli.mjs`, extension strings in `extension/_locales/*/messages.json`, website copy in `site/lib/copy.mjs`, and community copy in `dashboard/js/community-data.js`. Keep keys identical across languages.
- **Add an agent adapter.** Use the [adapter protocol](docs/protocol/adapter-v1.md) and the TypeScript / Python SDKs in `sdk/`. Record real-host evidence with the [compatibility form](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=adapter_evidence.yml).
- **Community data.** Ways to help, roadmap, labels and the contributor list come from `dashboard/js/community-data.js`. After editing it run `node scripts/community-sync.mjs` to regenerate `CONTRIBUTORS.md`, `docs/ROADMAP*.md` and `.github/labels.yml`.

Use synthetic input and isolate test homes. Remove provider keys, tokens, private URLs, account identifiers, personal paths and user conversations before sharing evidence. Keep sensitive security details out of public issues and pull requests; see [SUPPORT.md](SUPPORT.md) for private reporting.

## Issue and pull request flow

1. **Issue.** Every form adds a type label and `needs-triage`. A maintainer triages within a few days, adds `good first issue`, `help wanted` or `roadmap` where it fits, and answers questions.
2. **Claim.** Comment “I'd like to work on this”. Unclaimed after 14 days of silence, an issue is free again.
3. **Pull request.** Keep it focused and fill in the [PR template](.github/pull_request_template.md). First-time contributors get a welcome message with these links.
4. **Review.** A maintainer reproduces the key path, checks the evidence and either merges or asks for changes. Translations and personas are reviewed by a native or fluent speaker where possible.
5. **Credit.** After merging or accepting non-code work, the maintainer adds you to `CONTRIBUTORS` and runs the sync script.

## Run relevant checks

Use Node.js 20+ and a Python 3.9+ interpreter for the SDK tests. On Windows the tests use `py -3`. Install development dependencies from the repository root. Local contract tests use loopback fixtures and require no paid credentials.

```sh
npm ci
npm test
npm run release-scan
npm pack --dry-run
```

| What changed | Check before review |
|---|---|
| Providers or budgets | Compare actual HTTP payloads and counts, including failed attempts. Test a keyless provider and a failed credential or endpoint change. See [provider contracts](docs/protocol/providers.md). |
| Protocol or SDK | Test submission, duplicate IDs, delivery failure, retry, ACK and stop during an in-flight call. Keep [the schema](schema/adapter-v1.schema.json), clients and [protocol docs](docs/protocol/adapter-v1.md) consistent. |
| Dashboard or extension | Exercise the changed flow with page-level input, include the viewport and language, and identify any simulated host or transport. |
| Installer | Check the staged resources and the installed copy. Distinguish a built package from a verified install, upgrade and removal. |

### Browser checks

On Windows with the shared QA runner installed, run the following in PowerShell. This prepares a disposable, read-only snapshot and checks desktop and mobile layouts. The runner starts the static service and headless browser. Use that entry point for Windows web checks.

```powershell
$dir = node test/browser/prepare-snapshot.mjs
node "$env:USERPROFILE\.codex\web-qa\run.mjs" --dir "$dir" --scenario test/browser/snapshot.scenario.json
```

The snapshot covers provider display, disabled writes and navigation. Live API writes and extension installation need separate evidence. On a non-Windows test host with Playwright Chromium installed, use `npm run test:dashboard` and `npm run test:browser` for the daemon-backed dashboard and extension replicas. Record any unavailable checks in the PR.

## Evidence and review

1. Reproduce the original problem before changing behavior. Include the failing observation and the corrected result in the [PR template](.github/pull_request_template.md).
2. Keep the patch focused. Describe compatibility, data sent to providers, budget impact and how to undo the change.
3. Reviewers should reproduce the key path independently and check the claimed support level. `experimental` covers discovery or contracts. `listen-only` needs real host listening. `full` needs dated host evidence for listening, automatic judgment, user-role feedback and safe stop. Link a sanitized record for each claim.

### Demos and voice changes

- Files in `docs/demo/runs/` must come from real runs (`test/e2e/*`), scrubbed via `test/e2e/report.mjs`.
- Generate Hall of Shame quotes and the GIF/MP4 demos with `node scripts/readme-quotes.mjs` and `node scripts/record-demo.mjs` on a suitable recording host. Never edit generated samples by hand.
- Changes to voice, tone, or persona (`prompts/`, `src/tone.mjs`, `src/judge.mjs`) must include real before/after roast samples across multiple cases.
