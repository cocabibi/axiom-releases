# Teach Me

An adaptive learning partner for Windows, macOS and Linux. Tell it a goal, and it builds a path of bite-sized lessons, teaches one idea at a time in the voice of a bot you design, and schedules reviews right before you'd forget.

**Download** the latest from [Releases](https://github.com/cocabibi/axiom-releases/releases): `Teach-Me-Setup-*.exe` for Windows, `Teach-Me-*-mac.dmg` for macOS, `Teach-Me-*.AppImage` or `.deb` for Linux. Windows and Linux copies update themselves.

> First launch: Windows may say "Windows protected your PC" (click **More info → Run anyway**), and macOS may say the app is from an unidentified developer (right-click → **Open**). That's because the app isn't code-signed yet, not because anything is wrong.

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20me%20a%20coffee-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/6rgp7zz4wrc)

Teach Me is free. If it helps you learn, you can [buy me a coffee](https://buymeacoffee.com/6rgp7zz4wrc).

## Highlights

- **A 3D companion you design**: body shape, a color for every part, width, height and depth, and accessories like caps, top hats, glasses, headphones and bow ties that you can move, size and turn on every axis. It floats, blinks, follows your cursor and reacts to every answer. Choose how it talks too: Socratic, coach, hype, unhinged, or your own custom tone.
- **Voice mode**: talk to your bot and it talks back in Grok's voices (with a Grok sign-in or an xAI key), or your computer's voice.
- **A learning path for any goal**, taught from the ground up: no lesson comes before what it builds on, and nothing is locked. A 2-minute level check skips what you already know, and the coach tells you what to do next.
- **Interactive lessons**: predict, teach, multiple choice, typed answers, put in order, explain in your own words. Instant checking, "explain differently", warm-ups on older ideas, missed questions come back.
- **A tutor that remembers you**: your interests, your class, what trips you up. You can see and delete everything it remembers.
- **Spaced-repetition reviews**, a library of every concept, and stats on how you actually learn best.
- **Any AI**: Grok, ChatGPT, Claude or Gemini sign-in, an API key, or a model running on your own computer (Ollama, LM Studio and more), fully offline.
- **Sync**: goals, progress, chats, your bot and your preferences follow you between computers. API keys and sign-ins stay on each one.
- **Accessible**: text size, high contrast, Read aloud on every page (Alt+R), and full keyboard support. The calculator and settings open inside lessons too.

Updating from 1.x keeps your goals, progress, chats, streak and Grok sign-in. See [CHANGELOG.md](CHANGELOG.md).

## Source

2.0 is a full rewrite with the complete source in this repo: a React app (Vite, Tailwind, zustand), a small local Node server, and an Electron shell.

```powershell
npm install
npm run mock      # optional fake model at http://127.0.0.1:4399/v1 for testing
npm run dev       # local server + Vite at http://localhost:5173 (data in ./.dev-data)
npm test          # unit tests
npm run dist:win  # build the Windows installer into release/ (dist:mac and dist:linux on those systems)
npm run icons     # redraw the app icon from scripts/make-icons.mjs
npm run notices   # list the licenses of bundled packages (also runs on every build)
```

| Path | What it is |
| --- | --- |
| `src/features/learn` | The path, goal switcher, new goal |
| `src/features/lesson` | The lesson player: cards, grading, feedback, retries, completion |
| `src/features/bot` | My bot: body, colors, accessories, voice, personality, live preview |
| `src/features/voice`, `src/lib/voice.ts`, `server/voice.ts` | Voice mode and speech (xAI text to speech and speech to text) |
| `src/features/onboarding` | First-launch setup and the guided tour |
| `src/components/bot3d` | The 3D companion renderer: bodies, accessories, animation |
| `src/features/chat`, `review`, `knowledge`, `progress`, `settings` | The other screens |
| `src/lib/learning.ts` | Mastery, FSRS scheduling, explanation-style bandit, XP, streaks |
| `src/lib/lesson.ts` | Lesson generation (streamed), card checks, grading |
| `shared/` | Data types, prompts, companions and tones, path order, JSON repair, math parser, sync merge |
| `server/` | Local API on 127.0.0.1: data files, model calls, accounts bridge, files, sync |
| `electron/` | Desktop window, auto-update, save on close |
| `resources/mcp` | Account bridge (Grok, ChatGPT, Claude, Gemini) and Teach Me's MCP server for other AIs |
| `resources/server` | School relay shim and account sync helpers |
| `public/ti84` | TI-84 Plus CE emulator (MIT, bring your own ROM) |
| `docs/` | Teaching methodology (LearnHarness) |

Pushing a tag like `v2.2.0` runs `.github/workflows/build.yml`, which builds the Windows, macOS and Linux installers and attaches them to that release.

Open-source licenses for everything bundled are in Settings → About in the app. Privacy: [PRIVACY.md](PRIVACY.md).

Data lives in `~/.axiom` (`model.json`, `sessions.json`, `settings.json`, `images/`), written atomically with a `.bak` copy.

## School networks

A VPN that covers the whole computer works with Teach Me as is. If a VPN app runs as a proxy instead, put its address in Settings → Model → VPN and proxy (or leave it on Automatic to follow the computer's proxy setting); everything follows it, including the account sign-ins. **Check connection** there shows which AI services the network lets through.

Model calls are already encrypted. A school filter still sees the host name, such as `api.x.ai` for Grok, and can block it. In Settings → Model, the School network field takes an https address you control; Teach Me sends the same call there under `/h/` plus the real host. Leave it empty at home. The worker to deploy is [`school-relay/worker.js`](school-relay/worker.js).
