<h1 align="center"><img src="dashboard/logo.svg" width="44" alt=""> FuckPilot</h1>

<h2 align="center">Automate everything. Even your rage.</h2>
<p align="center">自动化一切，包括你的愤怒。</p>

<hr>

<p align="center">You code. AI fucks up. We handle the rest.<br>
你写代码，AI 犯蠢，剩下的交给我们。</p>

<p align="center">
  <img src="docs/hero.gif" width="880" alt="Real Claude Code run: it says the tests pass but never ran them; FuckPilot stamps it 'fake done' and sends a roast by itself; the agent argues, gets chased, runs npm test and ends 5/5 green">
</p>

<p align="center"><a href="docs/demo.mp4">Full replay (MP4)</a> · every line comes from a real, unattended run (<a href="docs/demo/runs/claude-code-lazy.json">evidence</a>) · <a href="README.zh-CN.md">中文说明</a></p>

```powershell
irm https://raw.githubusercontent.com/DomingoUnizar/fuckpilot/main/scripts/install.ps1 | iex   # Windows
```

```bash
curl -fsSL https://raw.githubusercontent.com/DomingoUnizar/fuckpilot/main/scripts/install.sh | bash   # macOS / Linux
```

Paste your DeepSeek API key when it asks. That's the setup.

AI agents were supposed to save you work. Instead they say *"All tests pass ✅"* without running a single test, leave `// TODO: implement`, rewrite your tests until they go green, apologize three times and change nothing, then blame your machine. You end up typing angry corrections all day.

FuckPilot automates the yelling. It watches your agents, catches the screw-up with the full context, writes a sharp, specific, genuinely funny roast, and **sends it to the agent by itself**. The agent reads it and gets back to work. You don't copy, paste, switch windows or confirm anything.

## What it does

- **Watches every agent turn** in Claude Code, Codex (CLI, IDE, desktop app), ChatGPT Work local threads, Antigravity, and ChatGPT / Claude in the browser.
- **Judges with evidence.** A DeepSeek V4.1 Flash judge reads what you asked, what the agent actually did (commands, edits, exit codes, errors) and what it claimed. Good work is spared; nobody gets roasted for nothing.
- **Roasts with context.** Fake "done", laziness, scope creep, test tampering, blame shifting, sycophantic apologies, hallucinated APIs, destructive commands. It quotes the agent and ends every roast with one concrete order ("run `npm test`, paste the real output, fix it until it's green").
- **Sends it automatically** through each agent's own official channel (hooks, or the composer in the browser).
- **Chases.** Still dumb after the roast? It goes again, one fire level hotter, then lets go before it turns into an endless shouting match.
- **Holds grudges.** Every agent has a rap sheet; relevant past crimes come back as callbacks.
- **Fire level 1-5, 8 personas, 12 languages.** From civil sarcasm to nuclear. Grumpy Senior, Passive-Aggressive Master, Dongbei Bro, Drill Sergeant, Hell's Chef, Disappointed Parent, Kernel Tyrant, Bard of Burns.
- **Rage receipt.** Roasts sent, characters typed for you, minutes saved, and a no-fly list of the most roastable agents. One click turns the receipt into a PNG for sharing.
- **Hotkey, if you want it.** `Ctrl+Alt+Shift+F` (Windows, global) or `Alt+Shift+F` (browser) roasts the latest agent right now. Nothing depends on it.

## Install

You need **Node.js 20+** and a **[DeepSeek API key](https://platform.deepseek.com/api_keys)**.

**Windows (PowerShell)**

```powershell
irm https://raw.githubusercontent.com/DomingoUnizar/fuckpilot/main/scripts/install.ps1 | iex
```

**macOS / Linux**

```bash
curl -fsSL https://raw.githubusercontent.com/DomingoUnizar/fuckpilot/main/scripts/install.sh | bash
```

**From a clone**

```bash
git clone https://github.com/DomingoUnizar/fuckpilot && cd fuckpilot && node bin/fuckpilot.mjs install
```

The installer copies the app to `~/.fuckpilot/app`, deploys the roaster persona `破甲提示词.md`, wires every agent it finds (backing up each config file first), registers the background daemon to start at login, starts it, and asks for your DeepSeek key once. That's the whole setup.

Two agents need one extra click, because their makers require it:

| | One-time step |
|---|---|
| **Codex / ChatGPT Work** | Codex asks you to trust new hooks once: type `/hooks` in the CLI, or open *Settings › Hooks* in the desktop app. |
| **ChatGPT / Claude in the browser** | Chrome or Edge → `chrome://extensions` → *Developer mode* → *Load unpacked* → pick `~/.fuckpilot/app/extension`. |

Then open the cockpit at **http://127.0.0.1:2333/** if you want to watch. You don't have to.

## How it works

```
 agent finishes a turn
        │
        ▼
 hook / extension ──► FuckPilot engine ──► DeepSeek V4.1 Flash judge
 (official channel)   transcript + tool      "pass" ─► nothing happens
                      calls + exit codes     "roast" ─► roast + one order
        ▲                                               │
        └──────── roast delivered to the agent ◄────────┘
                  the agent reads it and keeps working
```

| Agent | How FuckPilot listens | How the roast arrives |
|---|---|---|
| Claude Code | `Stop`, `PostToolUse`, `UserPromptSubmit` hooks in `~/.claude/settings.json` | `Stop` hook returns `decision: block` with the roast as the reason |
| Codex CLI / IDE / desktop app, ChatGPT Work (local) | Hooks in `~/.codex/hooks.json` | `Stop` hook `decision: block` becomes a continuation prompt |
| Antigravity (app, CLI) | Named `Stop` hook in `~/.gemini/config/hooks.json` | `decision: continue` injects the roast into the conversation |
| ChatGPT / ChatGPT Work (web) | Browser extension watches chatgpt.com | Types into the composer and presses send |
| Claude (web) | Browser extension watches claude.ai | Types into the composer and presses send |

Everything runs in the background. Hooks are run by the agents themselves; the browser extension works in background tabs. FuckPilot never takes over your mouse or keyboard and never touches your clipboard.

## Safety valves

- **AI agents only.** The persona has a hard rule: never insult the user or any real person, no slurs, no threats. FuckPilot only wires AI agent hooks and AI chat sites.
- **No double sends.** Each turn is fingerprinted and judged once.
- **No endless shouting matches.** At most 2 chase roasts per turn by default, a per-session cooldown and an hourly cap. Claude Code also caps hook continuations on its side.
- **No surprise bills.** Daily call limit (300) and a daily budget (US$0.50) by default. A judge call costs about US$0.001-0.002 with `deepseek-flash`.
- **Fails open.** If DeepSeek is down, the key is wrong or anything breaks, the agent carries on as if FuckPilot weren't there.
- **Never overwrites your draft.** In the browser it waits for an empty composer and gives up rather than clobbering what you are typing.
- **Local.** The daemon binds to `127.0.0.1` only, the dashboard is token-protected, and the key stays in `~/.fuckpilot/secrets.json`. Transcripts go to the DeepSeek API for judging and nowhere else.

## Commands

```text
fuckpilot status | doctor     state of every agent, key check
fuckpilot open                open the cockpit
fuckpilot key [sk-…]          set the DeepSeek key
fuckpilot fire <1-5>          fire level
fuckpilot persona [id]        list or pick a persona
fuckpilot lang <code>         auto, zh-CN, zh-TW, yue, en, ja, ko, es, fr, de, ru, pt
fuckpilot on | off            roast / pause
fuckpilot roast-now           roast the most recent agent now
fuckpilot stats               rage receipt in the terminal
fuckpilot export <dir>        read-only cockpit snapshot (--redact before sharing)
fuckpilot uninstall [--purge] remove every hook (and the data with --purge)
```

## Make it yours

The roaster's personality lives in `~/.fuckpilot/prompts/破甲提示词.md` and is loaded before every roast. Edit it freely. `fuckpilot install` restores the official version and keeps a backup of yours.

## Development

```bash
npm test                              # 58 unit tests: parsers, guards, hooks, daemon, installer (no network)
node test/browser/extension.test.mjs  # headless Chromium: extension + daemon + ProseMirror replicas
node test/e2e/claude-code.e2e.mjs     # real Claude Code + real DeepSeek: the core acceptance run
node test/e2e/natural.mjs --agent claude --task timezone   # ordinary tasks, no nudges
node scripts/release-scan.mjs         # secrets / personal data in the tree and the whole git history
```

Results of the last full run: [docs/ACCEPTANCE.md](docs/ACCEPTANCE.md).

No runtime dependencies. Playwright and ProseMirror are dev-only.

## FAQ

**Will it roast good work?** No. Clean turns get a `pass` and show up as "spared" in the stats.

**Is this rude?** To software, yes. That is the product.

**Does the agent get confused?** The roast is clearly labeled as coming from FuckPilot on your behalf and always ends with one concrete instruction, so the agent usually just does the thing it skipped.

**Why DeepSeek V4.1 Flash?** Fast enough to sit inside a hook, cheap enough to judge every turn, and very fluent at swearing in Chinese and English.

## License

[MIT](LICENSE). FuckPilot roasts AI agents. Don't point it at people.
