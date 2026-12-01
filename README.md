# Axiom for Windows

Installers and the update feed for **Axiom**, an adaptive learning partner.

Download the latest `Axiom-Setup-*.exe` from [Releases](https://github.com/cocabibi/axiom-releases/releases). Installed copies update themselves.

## 1.4.5 / 1.4.4 highlights

- Attach **PDFs and text files**, not only images
- Teaching follows the **LearnHarness** method by default (probe → plan → one step at a time)
- Startup no longer asks how you think you learn best

## Source notes

Full app source originally lived on the build machine (`Desktop/axiom`). This repo keeps:

- `src/agent/prompts/` — LearnHarness tutor doctrine used in 1.4.4+
- `src/lib/attachments.ts` — image + PDF/text attachment helpers
- `docs/teaching-methodology.md` — teaching theory
- `scripts/patch-release.mjs` — how 1.4.4 was applied onto the 1.4.3 build

Teaching methodology reference: [LearnHarness](https://github.com/amosblomqvist/learnharness).

Goals and chats follow the Grok, ChatGPT, Claude, or Gemini account connected through MCP. Sign in to that same account on another computer. A Grok sign-in stores the history on that xAI account. ChatGPT, Claude, and Gemini sync when both computers share OneDrive, Dropbox, or Google Drive. Settings stay on each device.

A finished lesson step follows that same account: the current step, completed concepts, mastery, and new chat messages. A later save on one computer does not wipe a step the other computer already finished. Settings stay on each device.

Latest release: https://github.com/cocabibi/axiom-releases/releases/tag/v1.4.44

## School networks

Model calls are already encrypted. A school filter still sees the host name, such as `api.x.ai` for Grok, and that name is what it blocks. Other models use their own hosts, so a block can depend on which model is selected.

In Settings → Model, the School field takes an https address you control. Axiom sends the same encrypted call there, under `/h/` plus the real host. Leave the field empty at home.

Sign in once on a network that can open the x.ai page. After that, token refresh and the lesson go through the relay. The relay can see the call, so it has to be yours.

The worker to paste is [`school-relay/worker.js`](school-relay/worker.js). A private path in front of the address is fine: `https://your-relay.example.com/some-private-path`.
