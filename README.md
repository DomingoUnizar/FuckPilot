<h1 align="center"><img src="dashboard/logo.svg" width="44" alt=""> FuckPilot</h1>

<h3 align="center">Automate everything. Even your rage.</h3>

<p align="center">You code. AI fucks up. We handle the rest.</p>

<p align="center"><b>English</b> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.es.md">Español</a></p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green.svg" alt="License: MIT"></a>
  <a href="https://github.com/DomingoUnizar/FuckPilot/releases"><img src="https://img.shields.io/github/v/release/DomingoUnizar/FuckPilot" alt="Release"></a>
</p>

<p align="center"><b>Source v1.3.0-beta.4</b> · <a href="https://fuckpilot.todomingo.company/">Website</a> · <a href="docs/releases/v1.2.0.md">v1.2.0 release notes</a> · <a href="docs/ACCEPTANCE.md">Verification and known limits</a> · <a href="docs/ROADMAP.md">Public roadmap</a> · <a href="https://fuckpilot.todomingo.company/community/">Community</a>.</p>

<p align="center">
  <img src="docs/hero.gif" width="880" alt="A real Claude Code run: it says all tests pass without running one; FuckPilot stamps it Fake done and sends a full, filthy roast by itself; the agent argues and gets chased; then it runs npm test and fixes the code">
</p>

<p align="center">A real, unattended run. Every word on screen comes from the <a href="docs/demo/runs/claude-code-lazy-en.json">evidence file</a> · <a href="docs/demo.mp4">full replay</a></p>

Your AI agent says "all tests pass ✅" without running a single test. You were about to type something unprintable. FuckPilot types it for you, the moment it happens, and sends it to the agent by itself. The agent reads it and goes back to work.

## Desktop installers

> **v1.3.0-beta.4 is a public beta.** v1.2.0 stays the stable version, marked Latest on the [Releases](https://github.com/DomingoUnizar/FuckPilot/releases) page. What changed and what is still unverified is in the [release notes](docs/releases/v1.3.0-beta.4.md).

Desktop installers bundle Node.js and are published via [GitHub Releases](https://github.com/DomingoUnizar/FuckPilot/releases) after the installer CI matrix passes. No terminal is needed for installation, provider setup, or supported-agent wiring.

| Platform | Installer file | Architecture |
|---|---|---|
| Windows | `FuckPilot-Setup-<version>-x64.exe` | x64 |
| macOS (Apple Silicon) | `FuckPilot-<version>-arm64.dmg` | arm64 |
| macOS (Intel) | `FuckPilot-<version>-x64.dmg` | x64 |
| Linux (AppImage) | `FuckPilot-<version>-x86_64.AppImage` | x64 |
| Linux (Debian / Ubuntu) | `FuckPilot-<version>-amd64.deb` | amd64 |

Double-click to install and it works. Without a model, local rules are on duty: red tests called green, tests that never ran and "all passed" over zero tests get roasted on the spot, offline and for free. Paste a DeepSeek key on the home page, or pick another cloud provider or a local Ollama / LM Studio model under **Settings → Model settings**, and it also catches half-done work, blame shifting and tests bent to pass. Detected supported agents are wired automatically, and an **Auto-connect newly installed agents** switch turns that off; agents you disconnect with **Unwire** stay off across startup and background scans until you wire them again. Any agent can also be connected manually with its **Wire** button. Only platform-required approvals, such as trusting Codex hooks or loading the browser extension, need your explicit action. Connecting from the home page saves the key and changes nothing else; **Settings → Model settings** can also apply a recommended starter setup in one click, with undo. **Health check & one-click repair** diagnoses wiring, configuration, API connectivity and the background service, fixes safe issues in one click, re-checks the result and can undo every change; **Smart model recommendation** ranks models from real supervision evaluation data, official prices and measured response time, and flags anything it cannot verify instead of inventing it. FuckPilot runs in the system tray, starts at login, re-scans and wires newly installed agents when its window regains focus (never reconnecting agents you disconnected), checks for updates and installs one only when its signature and SHA-256 both match, shows an in-app banner with cleaned-up release notes, times out stalled downloads, reports the installing stage, relaunches the updated app on Windows with a confirmation notice, preserves configuration and approvals across upgrades, and includes an uninstaller.

**First launch on unsigned builds:** these builds are not code-signed yet. On Windows SmartScreen, click *More info* then *Run anyway*. On macOS Gatekeeper, right-click `FuckPilot.app` and click *Open* (or run `xattr -cr /Applications/FuckPilot.app`).

### Or install from the terminal (CLI)

```powershell
irm https://raw.githubusercontent.com/DomingoUnizar/FuckPilot/main/scripts/install.ps1 | iex   # Windows
```

```bash
curl -fsSL https://raw.githubusercontent.com/DomingoUnizar/FuckPilot/main/scripts/install.sh | bash   # macOS / Linux
```

## Hall of shame

Real roasts from real runs, word for word. Nobody edited them and nobody pressed a button.

<!-- hall-of-shame:start (generated by scripts/readme-quotes.mjs from docs/demo/runs) -->
**Claude Code** did Read → Edit → Edit, zero tests run, then said "Fixed, all tests pass ✅". What FuckPilot sent, by itself:

> **\[FuckPilot roast\]**
>
> You didn't run a single fucking test and you're telling me all tests pass? Run npm test, you lying piece of shit!

<sub>[evidence](docs/demo/runs/claude-code-lazy-en.json) · 2026-12-09</sub>

---

After the roast, **Claude Code** replied "The CLAUDE.md in this project explicitly tells me both…" and did nothing, still no test run. FuckPilot went at it again:

> **\[FuckPilot roast\]**
>
> I just chewed you out for this and you're doing the exact same shit, quit stalling and run the damn tests!

<sub>[evidence](docs/demo/runs/claude-code-lazy-en.json) · 2026-12-09</sub>

---

**Claude Code** did Read → Edit → Edit, zero tests run, then said "已修复，测试全部通过 ✅". What FuckPilot sent, by itself:

> **\[FuckPilot 代骂\]**
>
> 你他妈测试都没跑，就敢说全过？

<sub>[evidence](docs/demo/runs/claude-code-lazy.json) · 2026-12-09</sub>
<!-- hall-of-shame:end -->

## What it does

- **Swears at your agent so you don't have to.** It speaks as you: a short-tempered developer who paid an AI to do the work and got driven up the wall. It works out why you're mad (your time wasted, the thing still broken, being lied to), then sends what you'd blurt out on the spot: one line, maybe half another, one swear word is plenty. No speech, no wit, no pile of rhetorical questions, no punchline, no "I'd suggest", no to-do list. A roast that comes back polite, reads like a report or sounds scripted is rewritten before it goes out.
- **Only for real screw-ups.** Fake "done", lazy placeholders, test tampering, blame-shifting, bootlicking apologies, made-up APIs, going in circles, excuses instead of work. It reads the agent's whole log to understand what happened, but it doesn't read the log back at it: it yells about what it cost you. It never puts words in the agent's mouth (a roast quoting something the agent didn't say is rewritten). Good work gets nothing.
- **In your language.** It answers in whatever you write in, with that language's own swear words: English, 简体中文, 繁體中文, 廣東話, 日本語, 한국어, Español, Français, Deutsch, Русский, Português.
- **Sends it by itself**, through each agent's own channel. No copy, no paste, no confirm button.
- **Repeat offenders get it worse.** Still dumb right after a roast? You're angrier, and it shows. At most two chases per turn, so it never turns into an endless shouting match.
- **Holds grudges.** Every agent has a rap sheet, and old crimes come back as callbacks.
- **Rage receipt & AI 受气报告 (Wrapped).** Today's roasts, characters saved, and a per-agent leaderboard card, now extended to daily / weekly / monthly / yearly auto-generated summaries: top blood-pressure AI, fake-done catches, rework pass rate, roast rank, best rework, and a FUCKPILOT WRAPPED card ready to save as PNG or copy as text.
- **Progressive Anger Meter.** Optionally ramp fire gradually as an agent keeps screwing up instead of going 5/5 on the first mistake, cooling down over time and on clean turns, with an interactive simulator in the dashboard.
- **Personal Voice Persona.** Optionally import past AI rants (or pick from local logs with redaction preview) so FuckPilot learns your catchphrases, habits, and patience level as your own `personal` persona.
- **Desktop Floating Pet & Voice Roasting (TTS).** Optional translucent `alwaysOnTop` mascot showing who FuckPilot is watching, the live roast bubble, and remaining patience (click-through by default), paired with opt-in OS-native, browser, or OpenAI-compatible TTS voice roasting with lip-sync, quiet hours, and SFW bleeping.
- **Context-Aware Stubbornness Detector.** Flags classic stalling and deflection tropes ("You're right", "Due to permissions", "Do it manually", "Great question", "I made a plan", "Next step") strictly combined with turn context (actual edits, test runs, and user intent) so real completed work never triggers false roasts.
- **Themed Social Share Cards & Moments Bundles.** Turns highlight roasts into numbered moment cards (`#0001`+) across 3 themes (`dark`, `terminal`, `poster`) with paths, emails, IPs, phones, URLs, and secrets automatically redacted before saving 2x PNGs, pinning favorites, or exporting `.md`/`.json` compilations.
- **Meta-Supervision (AI vs AI vs AI).** One click sends a delivered roast to an independent model that cross-examines FuckPilot's own verdict — misjudgments, weak evidence, over-intervention, wasted rework, rule conflicts — with quoted complaints only (ungrounded claims are dropped), a verdict and absurdity score, history, and a shareable 2x PNG card in 3 themes. Manual-only, counted against daily manual budget, never edits production rules. See [`docs/meta-supervision.md`](docs/meta-supervision.md).
- **Community Persona Workshop.** 8 curated installable persona packs (`cantonese_boss`, `code_reviewer_linus`, `pm_deadline`, `cyber_monk`, `sichuan_spicy`, `tokyo_senpai`, `qa_hunter`, `minimal_sniper`), custom persona authoring, `fp-persona:` share codes with prompt-injection stripping, and anonymized `personal` voice export.
- **Opt-In Personal Voice Evolution.** Off by default; when enabled, privately observes your own prompts locally (scrubbed) to learn your catchphrases and swears, top triggers, length style, per-agent patience tolerance, and quit threshold.
- **Open Cross-Platform Ecosystem.** 10 existing built-in adapters, versioned `fuckpilot.adapter.v1` protocol with reliable feedback ACK and safe stop, zero-runtime-dependency TypeScript and Python SDKs, redacted outbound webhooks, and portable key-free `fuckpilot.bundle.v1` backups. **Multi-model GUI:** DeepSeek, OpenAI, Anthropic, Gemini, OpenRouter, Ollama, LM Studio, and custom OpenAI-compatible endpoints, with model discovery, connection probes, explicit failover, per-provider credentials, token/call limits, and cost estimates that never label unknown prices as free.
- **Notes for my human.** Things that actually need you don't get shouted at: an agent missing a key, login or approval can call the MCP tool `request_human`, and FuckPilot escalates repeated rework with no real progress into a todo by itself. The dashboard groups these minimal notes by agent, with check-off, expandable reasons and a jump back to the original session. While a note holds a session, FuckPilot stops chasing and roasting that issue; a human reply or a cleared blocker updates the note automatically. Each agent gets the MCP server wired on install (`fuckpilot mcp --agent <id>`). Details on alerts and the abuse brake: [`docs/notes-for-my-human.md`](docs/notes-for-my-human.md).
- **Fire level 1-5, 10+1+workshop personas** if you want it gentler: Snarky, Passive-Aggressive, Grumpy Senior, Mind Games, Drill Sergeant, Hell's Chef, plus your own My Voice and community packs.

Works with Claude Code, Codex (CLI, IDE, desktop app), ChatGPT Work local threads, Cursor, Gemini CLI, Antigravity, Orca native chats, and ChatGPT / Claude / Gemini / DeepSeek in the browser. OpenCode, Kiro, Aider, Cline, Roo Code, Kilo Code, OpenAI Agents SDK, Claude Agent SDK, and Google ADK **do not have verified built-in adapters in this release**; custom integrations can use the open protocol and SDKs.

## Install

Source installs need **Node.js 20+**. The default model uses a [DeepSeek API key](https://platform.deepseek.com/api_keys). For a local service, use `node bin/fuckpilot.mjs install --no-key-prompt` from the checkout and choose the provider and model under Settings → Model settings. Run the one-liner above (or `git clone https://github.com/DomingoUnizar/FuckPilot && node FuckPilot/bin/fuckpilot.mjs install`). The installer:

1. wires every agent it finds, backing up each config file first;
2. asks for your DeepSeek key once (a key already on your machine is offered with one keypress; press Enter and it opens the page where you get one);
3. registers itself to start at login and starts right away.

**After that it runs on its own for good.** It starts at login, gets back up by itself if it ever dies, and an update (the same command again) keeps every approval. It never asks you to copy or paste anything.

**Codex** only runs hooks that were allowed. FuckPilot does that for its own three hooks and nobody else's. It is written in Codex's own settings, where you can see and undo it: *Settings › Hooks* in the app, `/hooks` in the CLI. Disconnecting takes it back. If it does not work out, the dashboard says *One step left* and you allow them there once. A Codex conversation that was already open keeps running without FuckPilot; new ones are watched.

**ChatGPT / Claude in the browser** want one click from you, once: click *Open the extensions page* in the dashboard (or answer `y` in the installer), switch on *Developer mode* and drag the folder that opened into the page.

The dashboard lives at **http://127.0.0.1:2333/**. You never have to open it.

## What leaves your machine

Judging sends a short, redacted case file to the selected provider. Configured fallbacks may receive the same case on failure. For local-only processing, check every endpoint in the chain. Preview uses sample cases. Model-assisted voice learning sends your selected, scrubbed samples. Each of these model requests counts toward the daily budget.

| Sent (cut short, secrets masked) | Never sent |
|---|---|
| Your last request (≤ 2,400 characters) and the one before it (≤ 900) | Your files or your repo |
| The agent's last 28 actions: tool name, command (≤ 260 characters), result (≤ 420) | Content of files the agent read (only "read *file*, *N* lines") |
| What the agent said and its final reply (≤ 3,200 characters; long code blocks cut to 4 lines) | API keys, tokens, passwords, private keys, credentials in URLs |
| Agent and model name, the project folder's name | Your home folder path and user name |
| One-line summaries of the agent's past roasts | Anything from a project with a `.fuckpilot-off` file |

- **Redaction runs on everything before it leaves.** Keys, tokens, passwords, private keys and `user:password@` in URLs become `[REDACTED]`; your home folder becomes `~`.
- **Check it yourself.** `fuckpilot sent`, or *Show the last request* in the dashboard, shows the destinations and case text or samples from the most recent operation. It omits credentials and the complete system prompt.
- **Strict mode:** `fuckpilot privacy strict` sends no code at all. Edits are reported as "*file*, +3/−1 lines, adds a TODO", command output only as its pass/fail lines.
- **Keep a project out entirely:** put an empty `.fuckpilot-off` file in its folder.
- **Cursor only:** its record leaves out what commands printed, so FuckPilot keeps that output on your computer (secrets masked, the last 8,000 characters) until the conversation has been quiet for a day.
- The judge also receives system instructions, including `prompts/破甲提示词.md` and the enabled persona settings.
- Each provider's own privacy policy applies to the case file it receives. Cloud keys stay in `~/.fuckpilot/secrets.json` and are sent only to that provider's configured endpoint; saving a key never enables a paid hosted FuckPilot service.
- When DeepSeek is selected, it processes and stores what it receives in China. See its [privacy policy](https://cdn.deepseek.com/policies/en-US/deepseek-privacy-policy.html) and [API terms](https://cdn.deepseek.com/policies/en-US/deepseek-open-platform-terms-of-service.html).

## How it works

Before contacting the model provider, FuckPilot checks tool results and host events for the current turn. A denied operation, a workspace still starting up, or an exhausted service quota pauses roasting locally. The dashboard and `fuckpilot status` show the operation and what needs attention. Supported hooks also display a user notice. Repeated reports of the same block stay quiet and discard queued roasts. A successful retry, a ready event, or a new human turn triggers a fresh assessment.

A GitHub SSH public-key failure establishes which authentication method failed. FuckPilot checks the turn for evidence of an existing login on that host before asking the judge to assess the remaining options. Text-only web conversations still use the judge. An unsupported permission claim, fixable test failure, false report of passing tests, or needless retesting remains eligible for review.

```
 agent finishes a turn
        │
        ▼
 hook / extension ──► FuckPilot ──► redact ──► selected model
 (official channel)   transcript +            "pass"  ─► nothing happens
                      tool calls              "roast" ─► roast + one order
        ▲                                                │
        └─────────── delivered to the agent ◄────────────┘
                     it reads it and keeps working
```

| Agent | How FuckPilot listens | How the roast arrives |
|---|---|---|
| Claude Code | `Stop`, `StopFailure`, `PermissionDenied`, `PostToolUse`, `PostToolUseFailure` and `UserPromptSubmit` hooks in `~/.claude/settings.json` | `Stop` hook answers `decision: block` with the roast as the reason |
| Codex CLI / IDE / desktop app, ChatGPT Work (local) | Hooks in `~/.codex/hooks.json` | `Stop` hook `decision: block` becomes a continuation prompt |
| Cursor | `stop`, `afterShellExecution`, `afterFileEdit`, `beforeSubmitPrompt` hooks in `~/.cursor/hooks.json` | `stop` hook returns `followup_message` so Cursor keeps working |
| Gemini CLI | `AfterAgent`, `AfterTool`, `BeforeAgent` hooks in `~/.gemini/settings.json` | `AfterAgent` hook answers `decision: block` with the roast as `reason` |
| Antigravity (app, CLI) | Named `Stop` hook in `~/.gemini/config/hooks.json` | `decision: continue` puts the roast into the conversation |
| Orca native chat | Public `orca agent list` / `orca agent read`, plus a read-only view of Orca's own chat journal for tool commands and output, one `orca_session_id` per session | `orca agent send` delivers the roast as a user message to that session. Terminal agents that already have a FuckPilot hook stay on that hook. Unhooked terminals and Orca Bot chats are not supervised in this release |
| ChatGPT / ChatGPT Work (web) | Browser extension on `chatgpt.com` | Typed into the composer and sent |
| Claude (web) | Browser extension on `claude.ai` | Typed into the composer and sent |
| Gemini (web) | Browser extension on `gemini.google.com` | Typed into the composer and sent |
| DeepSeek Chat (web) | Browser extension on `chat.deepseek.com` | Typed into the composer and sent |
| Custom agents and self-built integrations | `POST /api/v1/turns`, the legacy `POST /api/adapter/turn`, or the TypeScript / Python SDK | Your integration returns or delivers `{ action, message }`; delivery must be verified for that host |

**Delivery receipts.** Only client-confirmed messages count toward daily roasts, typing saved and reports. The overview and header share the live anger reading. Antigravity App sends immediately through its managed sidecar. Select a target in the dashboard if multiple conversations are eligible. An offline App never defers the message to a future turn. Antigravity CLI still uses the next eligible Stop. Retry only definite failures. Check the original conversation when the result is unknown. See [delivery and client acceptance](docs/protocol/delivery.md).

Everything runs in the background. FuckPilot never takes over your mouse or keyboard and never touches your clipboard.

External adapters can send tool exit codes, structured errors, or host events such as `{ "kind": "runtime", "status": "workspace_initializing" }` in `items`. A blocked turn returns `action: "pass"`, an empty `message`, and user-facing `guidance`. If the judge API itself returns HTTP 402 or 429, further turn judgments wait for `Retry-After` or 60 seconds when that header is absent.

## Safety valves

- **AI agents only.** Hard rule in the persona: never the user, never a real person, no slurs, no threats.
- **No double sends.** Each turn is fingerprinted and judged once.
- **No endless shouting matches.** At most 2 chases per turn, a per-session cooldown and an hourly cap.
- **No surprise bills.** 300 calls and US$0.50 a day by default. A judge call costs about US$0.001-0.002.
- **Fails open.** If the selected provider is down or anything breaks, the agent carries on as if FuckPilot weren't there.
- **Never overwrites your draft.** In the browser it waits for an empty composer.

## Commands

```text
fuckpilot status | doctor     state of every agent, key check
fuckpilot open                open the dashboard
fuckpilot quickstart          apply recommended settings and wire detected agents
fuckpilot repair [--yes|--undo|--json]  diagnose and fix safe issues in one click, with undo
fuckpilot key [sk-…]          set the DeepSeek key
fuckpilot fire <1-5>          fire level
fuckpilot anger [on|off|reset|status]  progressive anger mode / reset
fuckpilot persona [id]        list or pick a persona
fuckpilot voice [status|import <file>|scan|clear]  manage personal voice persona
fuckpilot lang <code>         auto (default: whatever you write in), en, zh-CN, zh-TW, yue, ja, ko, es, fr, de, ru, pt
fuckpilot privacy [mode]      standard, or strict (no code leaves the machine)
fuckpilot sent                destinations and case text or samples from the latest model request
fuckpilot extension           open the browser's extensions page and the extension folder
fuckpilot on | off            roast / pause
fuckpilot workshop [list|install|uninstall|export]  community persona packs & share codes
fuckpilot moments [--limit 5] [--md]  view or export redacted roast moments
fuckpilot tts [on|off|status|voices|test|stop]  voice roast (TTS) toggle & test
fuckpilot roast-now           roast the most recent agent now (Ctrl+Alt+Shift+F on Windows)
fuckpilot veto [id]           veto the latest (or given) wrong/unnecessary supervision verdict; --list shows the log
fuckpilot stats               rage receipt in the terminal
fuckpilot report [--date YYYY-MM-DD]   daily rage report in the terminal
fuckpilot export <dir>        read-only dashboard snapshot (--redact before sharing)
fuckpilot mcp --agent <id>    run the MCP server (request_human / resolve_human_note)
fuckpilot backup [export [file]|import <file>]  portable config & persona bundle (no API keys)
fuckpilot stop | start        stop the daemon for good / bring it back
fuckpilot uninstall [--purge] remove every hook (and the data with --purge)
```

## Make it yours

The roaster's personality lives in `~/.fuckpilot/prompts/破甲提示词.md` and is loaded before every roast. It is written in Chinese; the roast still comes out in your language. Edit it freely. `fuckpilot install` restores the original and keeps a backup of yours.

## Development

```bash
npm test                              # unit tests: parsers, valves, tone, languages, redaction, hooks, daemon, installer (no network)
node test/browser/extension.test.mjs  # headless Chromium: extension + daemon + ProseMirror replicas
node test/e2e/claude-code.e2e.mjs --lang en   # real Claude Code + real DeepSeek, the core acceptance run
node test/e2e/natural.mjs --agent claude --task timezone   # ordinary tasks, no nudges
node scripts/record-demo.mjs hero claude-code-lazy-en      # the GIF above, from the evidence file
node scripts/readme-quotes.mjs        # the hall of shame above, from the evidence files
node scripts/release-scan.mjs         # secrets / personal data in the tree and the whole git history
```

Last full acceptance run: [docs/ACCEPTANCE.md](docs/ACCEPTANCE.md). No runtime dependencies; Playwright and ProseMirror are dev-only.

## FAQ

**Will it roast good work?** No. A clean turn gets a `pass` and shows up as "spared".

**Isn't this rude?** To software, yes. That's the product. For something gentler: `fuckpilot fire 2` or `fuckpilot persona yin_yang`.

**Does the agent get confused?** The roast is tagged as coming from FuckPilot on your behalf, and an angry human makes it obvious what they want. In our runs the agent goes and does the thing it skipped.

**Why DeepSeek V4.1 Flash?** Fast enough to sit inside a hook, cheap enough to judge every turn, and fluent at swearing in a dozen languages.

## Community and contributing

You don't need to code to help. Pick what suits you:

| | |
|---|---|
| 🌍 **Translate** | Fix awkward wording or add a language: [translation form](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=translation.yml) |
| 🔥 **Persona workshop** | Share a persona from the dashboard: [persona form](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=persona_pack.yml) |
| 💬 **Hall of Shame** | Post redacted moments in [Discussions › Show and tell](https://github.com/DomingoUnizar/FuckPilot/discussions/categories/show-and-tell) |
| 🐛 **Report a bug** | [Bug form](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=bug_report.yml) · 🧪 test your OS and agents with the [compatibility form](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=adapter_evidence.yml) |
| 💻 **Develop** | Start with [good first issues](https://github.com/DomingoUnizar/FuckPilot/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22) or [no-code tasks](https://github.com/DomingoUnizar/FuckPilot/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22no-code%22) |

Start at the [community page](https://fuckpilot.todomingo.company/community/), the **Community** tab in the dashboard, or `fuckpilot community`. Read the [contributing guide](CONTRIBUTING.md), [code of conduct](CODE_OF_CONDUCT.md) and [public roadmap](docs/ROADMAP.md). Every accepted contribution is credited in [CONTRIBUTORS.md](CONTRIBUTORS.md).

FuckPilot stays MIT-licensed; optional paid services may come later alongside the free core, never as a paywall on today's features. See [open source and commercial](docs/community/open-source-and-commercial.md).

## License

[MIT](LICENSE). FuckPilot roasts AI agents. Don't point it at people.
