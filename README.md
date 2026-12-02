# Axiom

An adaptive learning partner for Windows. Tell it a goal, and it builds a path of bite-sized lessons, teaches one idea at a time in the voice of a bot you design, and schedules reviews right before you'd forget.

**Download:** grab the latest `Axiom-Setup-*.exe` from [Releases](https://github.com/cocabibi/axiom-releases/releases). Installed copies update themselves.

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20me%20a%20coffee-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/6rgp7zz4wrc)

Axiom is free. If it helps you learn, you can [buy me a coffee](https://buymeacoffee.com/6rgp7zz4wrc).

## 2.0 highlights

- **Learn path:** units of lessons that wind down the page, a START marker on the next one, crowns on what you've mastered.
- **Lessons rebuilt:** predict, teach, multiple choice, typed answers, put in order, explain in your own words, recap. Instant checking, "Explain differently", missed questions come back, XP and streaks.
- **My bot:** six companions (Nova, Orin, Rook, Pixel, Vega, Bolt), nine vibes from Socratic to Unhinged, or write your own tone. Tune humor, warmth, length, challenge and formality.
- **Review, Knowledge, Progress:** spaced repetition, a library of every concept, and stats on how you actually learn best.
- **Your accounts:** Grok, ChatGPT, Claude or Gemini sign-in, or any API key, including local models.

Updating from 1.x keeps your goals, progress, chats, streak and Grok sign-in. See [CHANGELOG.md](CHANGELOG.md).

## Source

2.0 is a full rewrite with the complete source in this repo: a React app (Vite, Tailwind, zustand), a small local Node server, and an Electron shell.

```powershell
npm install
npm run mock      # optional fake model at http://127.0.0.1:4399/v1 for testing
npm run dev       # local server + Vite at http://localhost:5173 (data in ./.dev-data)
npm test          # unit tests
npm run dist:win  # build the Windows installer into release/
```

| Path | What it is |
| --- | --- |
| `src/features/learn` | The path, goal switcher, new goal |
| `src/features/lesson` | The lesson player: cards, grading, feedback, retries, completion |
| `src/features/bot` | My bot: companions, vibes, traits, custom tone, live preview |
| `src/features/chat`, `review`, `knowledge`, `progress`, `settings` | The other screens |
| `src/lib/learning.ts` | Mastery, FSRS scheduling, explanation-style bandit, XP, streaks |
| `src/lib/lesson.ts` | Lesson generation (streamed), card checks, grading |
| `shared/` | Data types, prompts, companions and tones, JSON repair, math parser, sync merge |
| `server/` | Local API on 127.0.0.1: data files, model calls, accounts bridge, files, sync |
| `electron/` | Desktop window, auto-update, save on close |
| `resources/mcp` | Account bridge (Grok, ChatGPT, Claude, Gemini) and Axiom's MCP server for other AIs |
| `resources/server` | School relay shim and account sync helpers |
| `public/ti84` | TI-84 Plus CE emulator (MIT, bring your own ROM) |
| `docs/` | Teaching methodology (LearnHarness) |

Data lives in `~/.axiom` (`model.json`, `sessions.json`, `settings.json`, `images/`), written atomically with a `.bak` copy.

## School networks

Model calls are already encrypted. A school filter still sees the host name, such as `api.x.ai` for Grok, and can block it. In Settings → Model, the School network field takes an https address you control; Axiom sends the same call there under `/h/` plus the real host. Leave it empty at home. The worker to deploy is [`school-relay/worker.js`](school-relay/worker.js).
