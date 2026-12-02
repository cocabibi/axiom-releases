# Changelog

## 2.0.0

A rebuild from a clean source tree. Your goals, concepts, chats, streak, sync folder and Grok sign-in carry over.

### Learn
- Home is a path, like Duolingo: units of lessons that wind down the page, a START marker on the next one, a crown on what you've mastered, and a refresh icon on what's slipping.
- Tap any lesson to see what it is, how well you know it, and what it builds on. Locked lessons can be jumped to.
- New goals show their concepts appearing live while the path is built. Big goals keep mapping in the background.
- Daily goal is now XP (Casual 10 to Insane 100). Streaks count days with any lesson or review, and the streak is rebuilt from your history so it is never undercounted.

### Lessons (teacher mode, rebuilt)
- One card at a time with a pinned Check button and a green or red feedback bar, like Brilliant.
- Card types: predict (guess first), teach (with diagrams, interactive plots with sliders, photos and simulations), multiple choice, typed answers, put-in-order, explain in your own words, and a recap.
- The first card shows in seconds because the lesson streams in.
- Answers are checked instantly where possible. Numbers accept any equivalent form (`35/5`, `7`, `seven`).
- Wrong answers explain why the choice was tempting. "Explain differently" gives a fresh angle. Missed questions come back at the end.
- Ask your bot about any card in a side panel, and continue that conversation in Chat.
- Combo streaks, XP, sounds, confetti, and a summary of what changed in your mastery.
- Keyboard: 1 to 4 pick, Enter checks and continues, Esc leaves.
- Lessons adapt: Axiom learns which explanation styles work for you and leans that way.

### My bot (replaces "bot style")
- Six companions with their own look: Nova, Orin, Rook, Pixel, Vega, Bolt.
- Nine vibes: Sharp, Socratic, Coach, Playful, Professor, Hype, Unhinged, Simple, or Custom where you write the tone yourself.
- Name, color, shape, catchphrase, emoji, and sliders for humor, warmth, length, challenge and formality.
- "Hear it explain something" previews the real voice with your model.

### Everything else
- Review: due concepts in one quick session, plus what needs a refresh and what's coming up.
- Knowledge: every concept with mastery, misconceptions, what it builds on and unlocks, and recent answers.
- Progress: streak, XP, weekly chart, 5-week calendar, achievements, and how you learn best (measured).
- Chat: math, diagrams, attachments (images, PDFs, notes), edit and resend, try again, search, automatic titles and long-chat memory.
- Calculator: a scientific calculator built in, and the TI-84 Plus CE emulator.
- Settings: sign in with Grok, ChatGPT, Claude or Gemini, or use an API key (xAI, OpenAI, Anthropic, Gemini, OpenRouter, Groq, DeepSeek, local models). Test connection, faster grading model, school relay, sync, backups, prompts.

### Not carried over from 1.x (yet)
- Tool use inside chat (web tools and other MCP servers). Axiom's own MCP server for other assistants is still included.
- Rotatable 3D scenes in lessons (2D plots with sliders, diagrams, photos and PhET simulations remain).
- The separate floating calculator window and close-to-tray. The calculator is a panel in the window.
- The confidence slider on answers.

### Fixes
- Text no longer gets cut off: everything wraps, and nothing sits under the window buttons.
- PDFs are read on your computer, so attachments work offline and on school networks.
- Model answers with LaTeX and code blocks inside JSON no longer break lessons.
- Pressing Enter can't restart a lesson or skip past feedback.
- Saving is atomic with a backup copy, and the app saves before it closes.
- The local server rejects requests from other websites.
- Startup no longer waits for a separate server process.

## 1.4.44

- Model calls were already encrypted. A school filter blocks the host name it can still see. Grok uses api.x.ai and auth.x.ai. Other models use their own hosts.
- Settings → Model has a School field. Paste an https relay you control and Axiom sends the same call there. Leave it empty at home.
- Sign in once on a network that can open the x.ai page. After that, the saved account refreshes through the relay, and the lesson uses it too.
- The worker to paste onto that address is school-relay/worker.js. The same file is in the install at resources/server/axiom-school-relay.js.

## 1.4.43

- The confidence mark is a soft circle, and it stays on the track.
- Choices sit in two columns. The track and the answer line are the same width, centered under the question.
- The side map is only the goal you have open. The steps are listed under it in Roman numerals.
- The close mark on that panel actually closes it. The left sidebar has its own close mark.
- A goal row shows how far you are, and Chat or Archive in words.
- Naming a goal is a small panel, not a line floating in the black.
- Dragging a goal's map no longer drags every topic you have ever learned.

## 1.4.42

- The lesson box keeps the same size and stays centered, without a border. It does not clip off the top of the window.
- The bot is larger. A choice is only as wide as its answer. The answer line lines up with that column. Image, draw, and math sit under the line, outside it. Rewind, Forward, and Next sit on that same row.
- Confidence sits above the thumb. The thumb is a small cloud, with no outline.
- A question about a program shows the source under the question. Diagrams stay diagrams.
- Knowledge stays open until you close it. Zooming the map does not scroll the page, and dragging it does not redraw every node.
- The map control is a mark. The sidebar control opens the sidebar. This lesson opens the lines for the goal you are on.
- A goal can be opened in chat, not only archived.
- Deleting a chat while its map is still being built stops that build. The goal does not appear afterwards.
- The calculator's own window keeps Left, Right, Window, Dim, and Close in a bar above the keys, and the calculator fits in the window. Inside the app the column is wide enough that the keys are not cut off.
- New goal stays a white button.

## 1.4.41

- The lesson list and the question are each one box. The box grows with the window and stays centered, with empty space around it.
- The question, the choices, and the confidence sit in the middle of that box. The answer bar is the bottom edge of the box, so Back, Hide bot, Rewind, and Next stay on screen.

## 1.4.40

- The calculator sits inside the window, on the left. Right moves it to the other side. Window is the only separate window, and it does not hold the app in place.
- Dim and the brightness slider sit in a short bar above the calculator, not on the keys.
- New goal is the one way to start. It asks for the teacher or the normal chat.
- The lesson answer bar stays a single line.

## 1.4.39

- The lesson list is one column, about the width of a card. New lesson and New goal sit together at the bottom of that column.
- Every goal is in the list. The one you can continue is marked on its row.

## 1.4.38

- The lesson list is a column in the center. The goal you can continue stays, and the other goals stay under it.
- A file or a sketch sends when the line is empty.
- A question already on the screen is not asked again. A later step can still start.
- Rewind and Forward sit with Next. Hide bot and Map stay in the header.
- The confidence track runs from red to green.

## 1.4.37

- Opening a lesson no longer starts a second lesson on top of the one already there, which was locking the window.
- The lesson puts the bot on the left and the work on the right. Hide bot puts the bot away. Rewind steps back. Forward returns to where you are. Map opens the goal's map.
- The lesson bar has the chat controls: files and images, a sketch, math symbols, and paste. A confidence slider sits under the choices.
- The lesson list is centered, with New lesson. New goal asks whether you want the teacher or the normal chat.
- Knowledge and the calculator sit at the bottom of the sidebar.
- The calculator has Dim and a brightness slider for the whole screen. It stays clipped to the window without attaching in a way that freezes Axiom.

## 1.4.36

- The lesson opens on the move you missed, or the goal you were already on. The line beside the bot is one sentence. The board sits under the bot.
- A figure draws itself, one stroke after another. A plot, a photo, and a 3D scene appear whole. Next, the last mark is missing and you put it back. A miss marks that part of the figure and is the first line the next time you open the lesson. A line in the drawer redraws its figure.
- The calculator clips to the outside left of the window and moves with it. Right clips it to the other side. Window is the separate window.

## 1.4.35

- Opening Axiom opens the lesson. Chat is the other way in, for a normal conversation.
- When the teacher draws, the lesson shows it. A figure on the board, a plot, a photo of the real thing, or a 3D scene you can turn: a chip, a solid, a molecule, a shape.

## 1.4.34

- The lesson sits on the right. A short line sits beside the bot. A question, a picture, or a longer explanation sits under the bot.
- The words fade in, one letter at a time, in a system font like the one on a Mac.
- The chat bar stays in the lower third. Send types an answer. Next shows the next thing, and only when you press it.
- Choices render as math. Pictures the teacher sends show in the lesson. The bot is the one already selected.

## 1.4.33

- A lesson uses the bot you already picked. There is no style step.
- The question and the choices render as math, the same way chat does.
- A choice question is answered by clicking a choice, or by pressing its letter. The big empty box is gone. Type your own answer on the line under the choices when you want to.
- The title of the lesson is the step you are on.

## 1.4.32

- The Lesson button sits above Knowledge. It teaches one key point at a time from a goal you already have.
- The mark everywhere, including startup, is the fractal triforce.
- If a taskbar pin still shows the old mark, unpin it and pin Axiom once after this install.
- The previous install could keep the old screen in cache. This build changes the script name so the new screen loads.

## 1.4.31

- Startup shows the fractal triforce. The words are no longer the only thing on that screen.
- The grey inside each triangle is a smaller triforce, and that smaller triforce is repeated inside those triangles.
- Lesson sits above Knowledge. It teaches one key point at a time from a goal you already have.

## 1.4.30

- Axiom opens again. 1.4.29 could stop at startup because Windows rejected the new icon file. Opening no longer depends on that file.
- The triforce is the program icon, so the window, the shortcut, and the taskbar use it. If a pin still shows the old mark, unpin it and pin Axiom once more.

## 1.4.29

- Formulas render on the concept card, in the reasoning you wrote, in misconceptions, in observations, on the map chips, in the worksheet, in the capstone, and in the teaching plan. The same renderer as the chat does it. A slash you type yourself is still left as you typed it. Cards already saved pick this up after the update.
- Difficulty is a Roman numeral, I through V. Reasoning steps are numbered the same way, and the worksheet uses the same numerals as the teaching plan.
- While Axiom is working, bouncing dots sit beside a short line that says what it is doing: reading what you wrote, checking the step, working the example, or writing it in plain words. The raw trace sits behind The work. When the turn is finished and reasoning is hidden in settings, that line is gone.
- If the calculator was open when you quit, it opens again next time. Closing the calculator itself does not bring it back.
- The header no longer repeats Remake map. The button on the map stays.
- The sidebar lists every chat, not only the newest 30, and Find a chat filters that list. A reply you have not sent yet is kept for that chat.
- Updating no longer deletes the shortcut. A pin on the taskbar stays a pin, instead of turning into a blank page. If a pin is already blank, unpin it and pin Axiom once more after this install.
- The icon is a triforce of hard-cornered triangles, each with a second triangle of a slightly different shade inside it.

## 1.4.28

- Every formula renders. Dollar signs, a backslash in front of a dollar sign, `\frac`, `\dfrac`, roots, sums, limits, integrals, matrices, products, factorials, `n!/(n-r)!`, `dy/dx`, powers, and chemistry such as H₂O all show as math. A slash you type yourself is left as you typed it. Explanations already in a chat pick this up after the update.

## 1.4.27

- Tutor math is forced into real notation. A product renders as \(5 \times 4 \times 3\), and division renders as a fraction, including \(n!/(n-r)!\). A slash you type yourself is left as you typed it.

## 1.4.26

- A map matches the goal. One skill, one worksheet, or one set of notes stays a short logical path. A neighboring topic the notes merely assume, such as trig graphs on a counting worksheet, stays off the map. A degree or several fields still has no ceiling. Remake map on a chat that came out far too big.

## 1.4.25

- Clicking a multiple-choice answer such as -6 records that number. It no longer shows the dollar signs around it.
- A fraction bar is drawn thick enough to see, and it scales with the numbers. Fractions use the size that fits the line, so a 2 over a 3 no longer covers the bar. Roots, exponents and the other rules get the same room.

## 1.4.24

- A map no longer stops growing around 300 concepts. It keeps asking for the next batch until the goal is covered. One reply still holds about 40 concepts, because that is what fits in a single answer, and the chat shows the running count. Remake map on a chat that already stopped short.

## 1.4.23

- Drag the edge of the left sidebar, or the edge of the map panel, to make it wider. The width is remembered on this computer.
- Roman numerals in the teaching plan no longer run underneath the concept names. A long name truncates, and hovering it shows the full name. Goal and chat names in the sidebar do the same.

## 1.4.22

- A long chat no longer forgets once it passes 40 messages. Older turns are folded into a memory that keeps the facts, formulas, mistakes, and where you are. The last stretch stays word for word. A chat can keep going.
- The header shows Memory once that folding has happened. Check for updates still installs this on its own if you are on 1.4.21.
- Click the chat title to rename it. Latest jumps to the newest message. Copy copies the last explanation.
- Dropping a file says "files", the reply box grows taller, and Stop responds sooner.
- Archive and Delete stay visible in the sidebar. The calculator opens wider.

## 1.4.21

- Teaching no longer has to fit a ten-second voice. A simple idea stays short. A hard idea, or a miss, is explained until the move is clear. The tone of Nova, Orin, Rook, or Pixel no longer overrides that.
- The tutor keeps the last 40 messages, and a longer session memory written by the main model, so a long chat stops forgetting the earlier steps.
- Answers are graded by the main model, and every map is built by the main model. A small model was marking work wrong and drawing thin maps.
- A big map no longer pastes every concept into every reply. The turn sees the current step and its neighbors.
- Web search stays off while teaching or practicing, so a lesson does not wander off into a search result.
- A line of text between choices no longer drops the later choices. A concept can have up to 12 real moves. More of the learner's recent mistakes are kept, and more attached images stay in the chat.
- Teaching replies use a lower temperature, so a formula is less likely to drift.

## 1.4.20

- Explanations are no longer pulled toward a word count, a teenager analogy, or a deeper foundation under a simple fact. A small idea is a few sentences and one example. A hard idea, or a miss, runs until the move is actually clear.
- An analogy, a diagram, or an origin story is used only when it makes that step clearer. A hint that would bend the fact, or pad something simple, is skipped.
- The tutor says so when a definition or formula might be wrong, instead of inventing a cleaner version that is slightly off.

## 1.4.19

- Each goal chat has a Remake map button, in the header and on the map itself. It builds that chat's map again and leaves the conversation where it is, so an older chat capped at 14 concepts can be mapped at full size.

## 1.4.18

- The concept map is no longer capped at 14. A single skill stays small. A course is dozens of concepts. A degree, a doctorate, or several fields is mapped in batches, usually 100 to 250 checkable ideas, instead of a dozen headlines. A goal that was already mapped stays as it is until you start it again.
- The TI-84 ROM, the programs saved on that calculator, and the built-in calculator are kept in your Axiom data folder. An update no longer sends you back to "load the ROM."

## 1.4.17

- The window opens again. 1.4.16 crashed on load with "a client-side exception has occurred" because the formula helper was missing from the script that draws multiple-choice questions.
- A finished lesson step now follows the same MCP account to the other computer. That includes which step you are on, which concepts are done, mastery, and new messages in the chat. A later save on one computer no longer wipes a step the other computer already finished.
- Progress is pushed when a step is completed, and again about once a minute and when the window is focused. Settings stay on each device.
- If this copy is still on 1.4.16, it cannot update itself while the page is crashed. Install [Axiom-Setup-1.4.17.exe](https://github.com/cocabibi/axiom-releases/releases/download/v1.4.17/Axiom-Setup-1.4.17.exe) once from the release page. After that, Check for updates works again.

## 1.4.16

- Formulas render as real notation: fractions, products, exponents, roots, subscripts, and binomials. A run of choices such as A) B) C) D) becomes separate choices, with the formula drawn in each one.
- A tall formula no longer collides with the line under it.
- The tutor is told to write LaTeX, one choice per line, and not to call a true formula "not allowed."

## 1.4.15

- The window is on screen before the local server starts. 1.4.14 could start that server while Windows was still opening the program, and the window never appeared.

## 1.4.14

- The window opens immediately. The desktop shortcut was using a different app id than the program, so Windows sat on that shortcut until it gave up. Start menu search launched the program directly, which is why that path felt instant.
- The local server starts while the window is opening, and it no longer loads every page before the first one. A restart right after an update waits before it checks for another update.

## 1.4.13

- Word counts are aims. A hard topic, a miss, or a learner who is lost can run past them. The explanation finishes, including one worked example of that step, then the check.
- A near-miss on a hard idea, or a second try, gets that full explanation instead of a two-sentence retry.

## 1.4.12

- Explanations are complete sentences, with room to actually say the idea. The old cap was about 60 words, which was turning steps into fragments.
- If a question does not make sense, or you ask for a different one, Axiom drops that story and asks a new one. It does not paste the same question back.

## 1.4.11

- The teaching plan lists only concepts that are still on the map. Blank rows are dropped, and the map sits at the top of the panel.
- Answering a check continues when the current step is missing, instead of stopping on "Cannot read properties of undefined (reading 'kind')".

## 1.4.10

- Goals and chats follow the Grok, ChatGPT, Claude, or Gemini account connected through MCP. Sign in to that same account on a laptop and the conversations are there.
- A Grok sign-in stores that history on the xAI account, so the laptop picks it up after the same Grok sign-in.
- ChatGPT, Claude, and Gemini sign-ins sync when both computers are on the same OneDrive, Dropbox, or Google Drive.
- Settings stay on each device. Attachments that belong to a chat come along with it.
- If Check for updates still fails on a copy older than 1.4.8, install [Axiom-Setup-1.4.10.exe](https://github.com/cocabibi/axiom-releases/releases/download/v1.4.10/Axiom-Setup-1.4.10.exe) once from the release page.

## 1.4.9

- Goals, chats, and the knowledge map follow the Grok, ChatGPT, Claude, or Gemini account signed in on that computer. Sign in to the same account on a laptop and the conversations are there.
- Grok (xAI sign-in or an xAI API key) stores that history on the xAI account, so the computers do not need a shared drive. The same OpenAI, Claude, or Gemini API key does the same. A ChatGPT site login on its own cannot hold the history; use the same API key, or the same OneDrive, Dropbox, or Google Drive on both computers.
- API keys and settings stay on each device. Attachments that belong to a chat come along with it.

## 1.4.8

- Check for updates no longer reports `latest.yml` as missing. GitHub redirects the download through a signed link; the old updater rewrote that link and the file host answered 404. This build follows the link exactly as GitHub sent it.
- If you are still on 1.4.7 or earlier and Check for updates fails, install [Axiom-Setup-1.4.8.exe](https://github.com/cocabibi/axiom-releases/releases/download/v1.4.8/Axiom-Setup-1.4.8.exe) once from the release page. After that, updates can install themselves.

## 1.4.7

- Dropping a PDF or Word document attaches the file as a chip. The text is not pasted into the composer, and there is no "Added text from" toast.
- On send, the server reads the PDF or Word file into the tutor's context. Images stay images.
- The tutor probes before it plans, keeps the shortest path, predicts then teaches then checks, repairs a miss before building on it, and treats the learner's reasoning as the evidence.

## 1.4.6

- Drag-and-drop accepts PDF and Word (.doc/.docx) even when Windows sets a MIME type.
- Page script renamed so the old “Only images can be added” bundle cannot stay cached.

## 1.4.5

- Re-release so installs stuck on the first 1.4.4 build could update.

## 1.4.4

- PDF and text uploads, LearnHarness teaching, simpler startup.
