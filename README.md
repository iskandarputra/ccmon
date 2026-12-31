<p align="center">
  <img src="docs/media/ccmon-mark.svg" alt="" width="72">
</p>

<h1 align="center">ccmon</h1>

<p align="center">
  Know what your coding agents cost, while they work.<br>
  A local dashboard for <b>Claude Code</b>, <b>Codex CLI</b> and <b>Antigravity CLI</b>.
</p>

<p align="center">
  <a href="https://github.com/iskandarputra/ccmon/actions/workflows/ci.yml"><img src="https://github.com/iskandarputra/ccmon/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-111111" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/Linux%20·%20Windows%20·%20macOS-111111" alt="Linux, Windows and macOS">
  <img src="https://img.shields.io/badge/telemetry-none-111111" alt="No telemetry">
</p>

<p align="center">
  <!-- ?v= is a cache-buster: GitHub proxies README images and serves the old
       bytes long after the file changes. Bump it whenever media is re-shot. -->
  <img src="docs/media/ccmon-hero.gif?v=3.0" alt="ccmon walking through its pages on a synthetic multi-account history" width="900">
</p>

<p align="center"><sub>A scripted tour over synthetic data, recorded with <code>npm run promo</code>. None of it is anyone's real history.</sub></p>

---

Claude Code and Codex already write every reply they give you to log files on
your disk, with exact token counts. ccmon reads those files as they grow and
answers the questions you actually have:

- **What did today cost?** In dollars, or any of 160+ currencies.
- **How close am I to my limit?** The real plan limits, and when you'll hit them at your current pace.
- **Where is the money going?** By model, project, session, file, and hour of the day.
- **Which account still has room?** Every login side by side, with the command to move a session across.

It needs no API key, sends nothing anywhere you didn't ask for, and opens in
well under a second once your history is indexed.

## Install

```bash
git clone https://github.com/iskandarputra/ccmon.git
cd ccmon
npm install
npm run dev
```

Or take a `.deb`, `.AppImage`, Windows installer or macOS `.dmg` from
[Releases](https://github.com/iskandarputra/ccmon/releases).

ccmon finds your data by itself:

| Tool | Where it looks |
|---|---|
| Claude Code | `~/.claude/projects/`, every sibling `~/.claude-<name>` root, and `$CLAUDE_CONFIG_DIR` |
| Codex CLI | `${CODEX_HOME:-~/.codex}/sessions/` and `archived_sessions/` |
| Antigravity CLI (`agy`) | `~/.gemini/antigravity-cli/brain/` |

The first launch reads your whole history: a few seconds for most people, up
to a minute with thousands of sessions. After that ccmon keeps an index and
only reads what changed, so it opens straight away. New replies show up within
a second.

> **Claude Code deletes transcripts older than 30 days** unless you tell it
> not to. ccmon's index keeps every session it has already read, even after
> the transcript is gone, so its history grows from the day you first run it.
> To keep the transcripts themselves, set `"cleanupPeriodDays"` to a larger
> number in `~/.claude/settings.json` (and in each `~/.claude-<name>` root you
> use).

## A look around

A collapsible sidebar on the left with seven views, each on a number key, a
slim title bar with `⌘`/`Ctrl` `K` search, a slide-over AI advisor drawer
(`⌘`/`Ctrl` `J`), one-key privacy mode (`⌘`/`Ctrl` `P`), and a quiet status
strip along the bottom. Multi-account scope and date-range pickers sit right in
the page header.

<table>
  <tr>
    <td width="50%"><img src="docs/media/ccmon-pulse.png?v=3.0" alt="Pulse"></td>
    <td width="50%"><img src="docs/media/ccmon-analytics.png?v=3.0" alt="Analytics"></td>
  </tr>
  <tr>
    <td><b>Pulse</b> <kbd>1</kbd><br><sub>Today, the current 5-hour block, this week, live plan limits, 30 days of spend, and a live feed that clicks straight into projects.</sub></td>
    <td><b>Analytics</b> <kbd>2</kbd><br><sub>Spend trends, plan value, cache economics, forecasts, <b>Models &amp; What-If</b> re-pricing, and <b>5h blocks</b> history in one tabbed hub.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/media/ccmon-projects.png?v=3.0" alt="Projects"></td>
    <td><img src="docs/media/ccmon-accounts.png?v=3.0" alt="Accounts"></td>
  </tr>
  <tr>
    <td><b>Projects</b> <kbd>3</kbd><br><sub>Spend per repo, file hotspots, co-change coupling map, and a virtualized <b>All Sessions</b> context table.</sub></td>
    <td><b>Accounts</b> <kbd>4</kbd><br><sub>Every login, plan and limit across Claude Code, Codex and agy. <b>Add account &amp; shell aliases</b> sets up more logins.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/media/ccmon-spatial.png?v=3.0" alt="3D Studio"></td>
    <td><img src="docs/media/ccmon-advisor.png?v=3.0" alt="AI Advisor"></td>
  </tr>
  <tr>
    <td><b>3D Studio</b> <kbd>5</kbd><br><sub>Nine ways to slice your usage and seven 3D plot modes with floating HUD controls.</sub></td>
    <td><b>AI Advisor</b> <kbd>6</kbd><br><sub>Ask about your own usage in full screen or from the <kbd>⌘</kbd>/<kbd>Ctrl</kbd>+<kbd>J</kbd> drawer (shared chat). Sends totals only, never a transcript.</sub></td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/media/ccmon-settings.png?v=3.0" alt="Settings"></td>
  </tr>
  <tr>
    <td colspan="2"><b>Settings</b> <kbd>-</kbd><br><sub>Seventeen dark and light themes with an All / Dark / Light gallery filter, display currency, cost mode, data folders, CSV exports, and official links. Built on layered surfaces with high-contrast semantic accents — Tokyo Night by default, plus six crisp light themes like Daylight and Warm Paper.</sub></td>
  </tr>
</table>

### The island

<p align="center">
  <img src="docs/media/ccmon-island-pill.png?v=3.0" alt="The island, collapsed" width="340"><br>
  <img src="docs/media/ccmon-island.png?v=3.0" alt="The island, open" width="460">
</p>

A small pill that sits above your other windows: today's spend, the last two
weeks at a glance, time left in the block, and the account closest to its
limit. Hover it and it opens into a card with the block, every live limit and
the latest reply. Drag it by the dotted grip at its left end to put it
anywhere; drop it near the top centre and it snaps back home. Click the rest of
it to bring ccmon forward.

It is off until you turn it on, from the title bar, Settings or the tray menu,
because a window that floats over everything should be your choice.

On macOS and Windows the same card also appears when you hover ccmon's tray
icon. Linux trays can't report a hover, so there the tray's menu carries the
numbers instead.

## What it works out for you

<details>
<summary><b>Your real limits, and when you'll reach them</b></summary>
<br>

For Claude Code, ccmon reads the same numbers as the `/usage` screen, every
60 seconds, using the login Claude Code already stored. It learns your pace
and says *"caps around Friday 1am"* rather than leaving you with a percentage.

Codex writes its limits into its own logs, so ccmon reads them with no network
call at all. Those carry an "as of" time, because they are only as fresh as
your last real turn, and the card marks them with a still dot instead of the
live one.

agy keeps its limits on Google's side, so every 5 minutes ccmon asks agy itself
(`agy usage --json`), the same way agy's own `/usage` screen does. agy makes
that request with its own sign-in; ccmon never sees agy's credentials. Each
model group gets its own 5-hour and weekly windows.

</details>

<details>
<summary><b>Every account, and moving between them</b></summary>
<br>

Identity, plan and limits for every Claude, Codex and agy account at once, with
how many sessions each has running right now. Click **N running** on a card to
see those sessions, their folders and their ids. When one account is about to cap
while another sits idle, ccmon says so and gives you the exact
`claude-cross-resume` (or `codex-cross-resume`) command to carry the session
over. **Add account & shell aliases**, the filled button at the top of the page,
creates new account folders and writes the per-account `claude-*` and
`codex-*` wrappers for your shell.

Running sessions come from each tool's own registry, not from file times. On
Linux ccmon also checks process start times, so a reused process id can't make
a long-finished session look alive.

</details>

<details>
<summary><b>What the agent did to your code</b></summary>
<br>

The Projects tab counts what each tool call did to each file: read it, edited
it, or wrote it whole. Directory searches are left out. From that it ranks the
files that change most often and finds files that keep changing together,
using the change-coupling method from
[code-maat](https://github.com/adamtornhill/code-maat), with an agent session
in place of a commit.

The dollar figure on a file is shared out from the turns that touched it, not
metered, and the panel says so.

</details>

<details>
<summary><b>The 5-hour block</b></summary>
<br>

Burn rate, countdown and where the block will land, plus 30 days of past
blocks with the idle gaps between them.

</details>

<details>
<summary><b>Plan value, cache economics and what-if</b></summary>
<br>

- **Plan value:** what this month would have cost at API prices, next to what your plan costs.
- **Cache economics:** including the cost of stepping away. Leave a session longer than the cache lasts and your next message pays to write the same context again; ccmon counts what that habit costs you.
- **What-if:** every request re-priced onto another model, so you can see an all-Sonnet or all-Haiku month beside the real one.

</details>

<details>
<summary><b>Every tool, priced correctly</b></summary>
<br>

Codex counts tokens as a running total, and its input count already includes
cached tokens, so reading it naively charges every cached token twice. Its
long-context price starts at 272K tokens, not Anthropic's 200K. A forked Codex
session replays its parent's turns with new timestamps, which would bill the
parent's whole history twice. ccmon handles each of these.

agy keeps three copies of each conversation log, and its input count leaves
cached tokens out, the opposite of Codex. ccmon counts each turn once and
prices it at Google's own API rates.

</details>

<details>
<summary><b>Everything else</b></summary>
<br>

Tool use, stop reasons, compactions, subagent spend, spike days, streaks and
context-window pressure. Old months keep the prices they were billed at. Costs
in 160+ currencies, including the ten largest cryptocurrencies, refreshed
hourly.

</details>

## Can you trust the numbers?

You can check them.

```bash
npm run parity              # against ccusage, over your own ~/.claude
npm run parity -- --fixture # against a committed sample, no history needed
```

The parity check compares ccmon's token totals with
[ccusage](https://github.com/ccusage/ccusage), the established command-line
report, and expects an exact match on all four token counts. Around 900 unit
tests cover parsing, pricing, blocks, forecasts, accounts and shell setup, and
CI runs them on Linux, macOS and Windows on every push.

Costs are API list prices. On a Pro or Max plan, read them as what the same
work would have cost on the API, not as a bill. Wherever a number is an
estimate, its panel has a small info button (<code>ⓘ</code>) that explains how
it is worked out and where it stops being reliable.

## Privacy

Your transcripts never leave your machine. ccmon makes a few network requests,
and this is all of them:

| What | When | What it sends |
|---|---|---|
| Model prices (LiteLLM, models.dev) | once a day, optional | nothing; read only |
| Claude plan limits | every 60 s, with Claude Code's stored login | nothing; read only |
| Currency rates (open.er-api.com, CoinGecko) | hourly | nothing; read only |
| Log in again | only when you click **Log in** | a token refresh |
| AI advisor | only when you ask it something | totals only, never transcripts |
| DeepSeek balance | every 5 min, only if you add a key | nothing; read only |

Codex adds none of these. Its limits, plan and identity all come from files it
already wrote to your disk. For agy's limits, ccmon runs `agy usage --json`
every 5 minutes, and agy makes that request itself with its own sign-in.

Turn on **offline pricing** and ccmon runs from the prices bundled with it.
There is no telemetry, no analytics and no crash reporting.

## The `ccmon` command

Every build includes a command-line version that runs the same pipeline under
plain Node, with your app settings and no window.

```bash
ccmon json --range 30d --section totals,models --pretty
ccmon json | jq '.totals.cost'
ccmon csv days --since 20260101 > days.csv
ccmon statusline
```

As a Claude Code status line, in `~/.claude/settings.json`:

```json
{ "statusLine": { "type": "command", "command": "ccmon statusline" } }
```

```console
$ ccmon statusline
$50.75 today / $23.71 block (4h 6m left) | $26.44/hr normal
```

<details>
<summary><b>Putting it on your PATH</b></summary>
<br>

The command ships at `<install>/resources/cli/index.cjs`. Installers don't link
it for you, because that needs an install hook running as root, so link it
once yourself:

```bash
# installed from the .deb
sudo ln -sf /opt/ccmon/resources/cli/index.cjs /usr/local/bin/ccmon

# from a source checkout
npm run build:cli && sudo ln -sf "$PWD/dist-cli/index.cjs" /usr/local/bin/ccmon
```

On Windows the build includes a `ccmon.cmd` launcher next to `index.cjs`; add
its folder to `PATH`:

```powershell
$env:Path += ";$env:LOCALAPPDATA\Programs\ccmon\resources\cli"
```

For the status line on Windows, point at the launcher, with the backslashes
doubled for JSON:

```json
{ "statusLine": { "type": "command", "command": "C:\\Users\\me\\AppData\\Local\\Programs\\ccmon\\resources\\cli\\ccmon.cmd statusline" } }
```

</details>

The command only reads. It never polls your login (limits come from the
history the app saved), and `json` and `csv` are never masked by privacy mode,
because blanking numbers in data meant for scripts would break the scripts.

## Claude Code on DeepSeek

Claude Code works with any Anthropic-compatible endpoint, so it can run on
DeepSeek for a small fraction of the price. Setting it up by hand means about
ten environment variables, several of them undocumented. ccmon writes them for
you.

<details>
<summary><b>Four steps</b></summary>
<br>

1. Get a key at [platform.deepseek.com](https://platform.deepseek.com) and add it in ccmon's **DeepSeek** panel. That turns on balance and runway tracking, and the wizard reuses the key.
2. **Accounts → Add account & shell aliases**, create a `~/.claude-deepseek` account. A separate folder is what keeps DeepSeek usage apart from your subscription work, because a transcript doesn't record which account wrote it.
3. On the new row, **+ env → DeepSeek** fills in the endpoint, the model for each tier, the flags Claude Code needs, and a reference to your stored key.
4. **Preview**, check the changes (the key shows masked), then **apply** and open a new terminal.

```bash
claude-deepseek                        # a session on DeepSeek
claude-deepseek-from-personal <id>     # move a running session onto DeepSeek
```

Model names change. If DeepSeek renames one, edit the env box; it is plain
`KEY=value` text.

</details>

The key is stored with `0600` permissions and encrypted with your system
keyring. Where there is no keyring, ccmon tells you it is stored unencrypted
instead of pretending otherwise. DeepSeek only publishes a balance endpoint, so
burn rate and runway are measured locally from the balance going down.

## How it's built

```mermaid
flowchart LR
  subgraph disk["your disk, read only"]
    A["~/.claude/projects"]
    B["$CODEX_HOME/sessions"]
    G["~/.gemini/antigravity-cli/brain"]
  end
  subgraph core["services: plain Node, no Electron"]
    AD["source adapters<br/><i>claude · codex · agy</i>"]
    W["watcher<br/><i>tail · dedupe · index</i>"]
    AG["aggregate<br/><i>pricing · blocks · forecasts</i>"]
  end
  A --> AD
  B --> AD
  G --> AD
  AD --> W --> AG
  AG -->|"snapshot over typed IPC"| R["window, island, tray card"]
  AG --> CLI["ccmon command"]
```

Everything that reads and prices your history is plain Node in Electron's main
process and never imports Electron, which is why the same code runs headless
as the `ccmon` command. It pushes one immutable snapshot to the React windows;
the main window, the island and the tray card all draw from it, so they always
agree.

Each coding tool plugs in through a **source adapter**, which knows that tool's
log format, and a **tool profile**, which knows where it is installed and how
its accounts work. Adding a tool means adding one of each.

More in [docs/architecture.md](docs/architecture.md), the data contracts in
[docs/v2-spec.md](docs/v2-spec.md), and what's next in
[docs/analytics-roadmap.md](docs/analytics-roadmap.md).

## Configuration

Optional, in `~/.config/ccmon/config.json`:

```json
{
  "claudeDirs": ["/extra/claude/root"],
  "codexDirs": ["/extra/codex/home"],
  "pricing": {
    "my-custom-model": { "in": 5, "out": 25, "w5m": 6.25, "w1h": 10, "read": 0.5 }
  },
  "modelAliases": { "claude-opus-5": "opus" },
  "projectAliases": { "/home/me/work/api-v2": "api" }
}
```

- **`claudeDirs`**, **`codexDirs`** add data folders beyond the ones ccmon finds. Each goes to the right reader, so a Claude folder is never read as a Codex one.
- **`pricing`** overrides prices per million tokens. Keys are case-insensitive regular expressions and always win, down to the long-context tier, where that tier starts (`tierAt`), the context window and the fast-mode multiplier.
- **`modelAliases`**, **`projectAliases`** rename models and projects on screen only. They are applied after pricing and grouping, because merging two ids into one name earlier would merge two different models.

## Build installers

```bash
./build.sh             # this platform (Linux: .deb and .AppImage)
./build.sh deb         # Debian or Ubuntu package
./build.sh appimage    # portable AppImage
./build.sh win         # Windows installer and portable .exe
./build.sh mac         # macOS .dmg and .zip (on a Mac; unsigned)
./build.sh all         # Linux and Windows
```

Installers land in `release/`. A pushed tag builds a GitHub release for all
three platforms.

<details>
<summary><b>macOS: first launch and the Keychain</b></summary>
<br>

The Mac builds are not signed or notarised, so macOS says a downloaded copy
*"is damaged and can't be opened"*. That is about the missing signature, not a
broken download. After copying the app to Applications, clear the flag once:

```bash
xattr -dr com.apple.quarantine /Applications/ccmon.app
```

There are `arm64` and `x64` builds; take the one for your Mac. A copy you build
yourself with `./build.sh mac` doesn't need this.

On macOS Claude Code keeps its login in the Keychain, and ccmon reads it there
(read only) for live limits, the tray, near-limit alerts and the advisor. The
Keychain entry doesn't say which Claude folder it belongs to, so it is used for
the default `~/.claude` account only; a second account on a Mac needs its own
`.credentials.json`, and ccmon tells you so.

</details>

## Development

```bash
npm run dev        # app with hot reload
npm test           # unit tests
npm run smoke      # the whole pipeline over your real data, no window
npm run parity     # token totals against ccusage (uses npx and the network)
npm run typecheck  # strict TypeScript, both processes
npm run lint       # correctness rules; Prettier owns formatting
npm run cli -- json --range 30d
```

<details>
<summary><b>Re-recording the tour and screenshots</b></summary>
<br>

```bash
npm run promo          # record, encode, then stills
npm run promo:record   # film the tour into promo/take/
npm run promo:encode   # tour and teaser mp4s, and docs/media/ccmon-hero.gif
npm run promo:shots    # one still per tab into docs/media/
```

The recording drives the built app over the Chrome DevTools protocol against a
synthetic multi-account history, so it never films real transcripts. A window
appears for about 45 seconds; keep your hands off the mouse. Every page hook it
relies on lives in `scripts/promo/selectors.ts`, and a test fails if one goes
missing.

</details>

Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

## License

MIT © [Iskandar Putra](https://www.iskandarputra.com)
