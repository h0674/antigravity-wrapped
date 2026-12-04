# Antigravity Wrapped

Your year with **Google Antigravity**, told like Spotify Wrapped.

Inspired by [`nateherkai/claude-wrapped`](https://github.com/nateherkai/claude-wrapped), **Antigravity Wrapped** turns the local session history already on your computer into a 24-slide interactive story: your active hours, top model, token consumption, most-played skills, agentic flow (plans, artifacts, browser automation, subagents), your biggest day, the receipts, and your Antigravity personality — complete with a live Web Audio synth soundtrack and a 1080×1920 share card at the end.

> An unofficial fan project. Not affiliated with Google or Spotify.

## Quick start (runs 100% locally)

You just need [Node.js](https://nodejs.org) **18 or newer** (`node --version`). Zero npm packages to install.

### Option 1: Run directly with `npx`

```bash
npx github:h0674/antigravity-wrapped
```

It scans your own `~/.gemini/antigravity` history on your machine, generates `~/antigravity-wrapped/antigravity-wrapped-<year>.html`, and opens it in your browser.

### Option 2: Install as an Antigravity Skill

**macOS / Linux:**

```bash
git clone https://github.com/h0674/antigravity-wrapped ~/.gemini/config/skills/antigravity-wrapped
```

**Windows (PowerShell):**

```powershell
git clone https://github.com/h0674/antigravity-wrapped "$env:USERPROFILE\.gemini\config\skills\antigravity-wrapped"
```

Then ask Antigravity in any chat:

```text
Run /antigravity-wrapped
```

### Option 3: Clone & run

```bash
git clone https://github.com/h0674/antigravity-wrapped
cd antigravity-wrapped
node scripts/wrapped.mjs
```

## What you'll get

Up to **24 full-screen slides** you tap through like a story, with a 4-stage live-synthesized soundtrack:

- **Cover & Intro** — personalized with your name and year
- **First Prompt of the Year** — typed out in a terminal card
- **Days Active** — 12 monthly mini-calendars + your longest streak
- **Guess-the-Hours Quiz** — interactive 3-option quiz before the reveal
- **Hours with Antigravity** — deduplicated wall-clock hours + parallel agent hours
- **Prompts & Words** — prompts sent, reply words + thinking words, visualized as a dropping shelf of novels
- **Top Model Reveal** — your #1 model and full model lineup
- **Top Workspaces** — the projects you kept coming back to
- **Agentic Flow** — plans shipped, artifacts created, browser steps driven, subagents dispatched, and your deepest session
- **On Repeat** — your most-triggered Antigravity skills (or custom slash commands)
- **Antigravity's Toolbox** — top tools (`Terminal`, `Read`, `Edit`, `Tasks`, `Write`, `Browser`, `MCP`, etc.) + top MCP connector
- **Your Genres & Languages** — circle-packed use-case genres and language breakdown
- **Your Antigravity Clock & Biggest Day** — 24-hour radial clock, busiest weekday, and peak session
- **The Receipts** — git commits, lines written, `please` / `thank you` counts, pushbacks, tool errors survived, and more
- **Token Consumption** — total tokens processed, Input / Cache Read / Output breakdown, cache hit rate, average tokens per session, and biggest token-consuming model
- **Estimated API Value & Rank** — reference token value and percentile estimate
- **Your Antigravity Personality** — 12 archetypes (e.g. *The Architect*, *The Commander*, *The Night Owl*, *The Shipper*), 4-letter code, and trait bars
- **1080×1920 Share Card** — 4 color themes (`orange`, `violet`, `ink`, `pink`) ready to save as PNG or share

Controls: tap right to advance, tap left to go back, press and hold to pause. Desktop keyboard shortcuts: `→` / `Space` / `Enter` (next), `←` (back), `p` (pause), `m` (mute). Append `?mute=1` to start muted or `?demo=1` to preview sample data.

## CLI Options

| Flag | Description | Default |
| :--- | :--- | :--- |
| `--year <YYYY>` | Recap a specific year | Current year |
| `--name <Name>` | Override the first name shown on the cover and share card | `git config user.name` or OS username |
| `--data <path>` | Override the Antigravity data directory | `$ANTIGRAVITY_DATA_DIR` or `~/.gemini/antigravity` |
| `--out <dir>` | Directory where `.html` and `.json` files are saved | `~/antigravity-wrapped` |
| `--no-open` | Generate files without launching the browser | Opens browser automatically |
| `-h`, `--help` | Show CLI help | — |

Output is written as a single self-contained HTML file (`~/antigravity-wrapped/antigravity-wrapped-<year>.html`) alongside the raw aggregate JSON (`antigravity-wrapped-<year>.json`).

## Privacy

Everything runs **100% locally** on your computer and nothing is ever uploaded.

- Reads `~/.gemini/antigravity/brain/<id>/.system_generated/logs/transcript_full.jsonl` (or `transcript.jsonl`), `conversation_summaries.db`, and `annotations/*.pbtxt` in read-only mode.
- The HTML story includes your first prompt snippet, project folder names, and longest session title for your personal recap.
- The **PNG share card** generated at the end **omits all prompt text, project names, and conversation titles**, so it is safe to post publicly.

## License

[MIT](LICENSE)
