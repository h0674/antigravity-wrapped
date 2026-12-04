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
