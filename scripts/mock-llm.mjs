// A fake OpenAI-compatible model for testing Axiom without an account.
// node scripts/mock-llm.mjs  → http://127.0.0.1:4399/v1
import http from "node:http";

const PORT = Number(process.env.MOCK_PORT || 4399);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function lesson(concept) {
  return {
    title: `Seeing ${concept}`,
    emoji: "🧠",
    cards: [
      { type: "predict", prompt: `Quick gut check: if you double both sides of $2x = 6$, what happens to $x$?`, options: ["$x$ doubles", "$x$ stays the same", "$x$ halves"], answer: 1, explain: "Doing the same thing to both sides keeps the balance, so the solution does not move." },
      { type: "teach", title: "Balance", body: "An equation is a balance. Whatever you do to one side, do to the other.\n\n$$2x = 6 \Rightarrow x = \frac{6}{2} = 3$$\n\n```plot\n{\"x\":[-5,5],\"y\":[-4,8],\"fns\":[{\"expr\":\"a*x\",\"label\":\"a x\"}],\"params\":[{\"name\":\"a\",\"min\":-3,\"max\":3,\"value\":2}]}\n```", keyIdea: "Do the same operation to both sides." },
      { type: "choice", prompt: "Solve $3x + 2 = 11$.", options: ["$x = 3$", "$x = \frac{13}{3}$", "$x = 9$", "$x = 4$"], answer: 0, explain: "Subtract 2: $3x = 9$. Divide by 3: $x = 3$.", misses: [null, "You added 2 instead of subtracting it.", "You stopped before dividing by 3.", "Check: $3(4)+2 = 14$, not 11."], hint: "Undo the +2 first." },
      { type: "input", prompt: "Solve $5x = 35$. What is $x$?", answer: "7", accept: ["7", "seven"], numeric: true, tolerance: 0.001, explain: "Divide both sides by 5: $x = 7$.", hint: "What undoes multiplying by 5?" },
      { type: "teach", title: "Undo in reverse", body: "To isolate $x$, undo operations in the reverse order they were applied: last applied, first undone.\n\n```mermaid\nflowchart LR\n  A[x] -->|times 3| B[3x] -->|plus 2| C[3x+2]\n```" },
      { type: "order", prompt: "Put the steps to solve $4x - 5 = 15$ in order.", items: ["Add 5 to both sides", "Get $4x = 20$", "Divide both sides by 4", "Get $x = 5$"], explain: "Undo the subtraction first, then the multiplication." },
      { type: "explain", prompt: "In your own words: why can you divide both sides of an equation by the same nonzero number?", rubric: "Mentions that equal quantities divided by the same nonzero number stay equal (balance), and why zero is excluded.", explain: "Both sides are the same number. Dividing the same number by the same nonzero amount gives the same result, so they stay equal. Dividing by zero is undefined." },
      { type: "choice", prompt: "Challenge: solve $\frac{x}{2} + 3 = 7$.", options: ["$x = 2$", "$x = 8$", "$x = 20$", "$x = 5$"], answer: 1, explain: "Subtract 3: $\frac{x}{2} = 4$. Multiply by 2: $x = 8$." },
      { type: "recap", body: "- An equation is a balance.\n- Undo operations in reverse order.\n- Never divide by zero." },
    ],
  };
}

function mapper(goal, cont) {
  const base = cont ? 10 : 0;
  const names = ["Numbers and operations", "Variables", "Expressions", "Equations as balance", "Solving one-step equations", "Two-step equations", "Inequalities", "Graphing lines", "Slope", "Systems of equations", "Quadratics", "Factoring"];
  const concepts = names.map((n, i) => ({ id: `${n.toLowerCase().replace(/[^a-z]+/g, "-")}${cont ? "-2" : ""}`, name: n + (cont ? " II" : ""), summary: `You can use ${n.toLowerCase()} to solve problems.`, kind: i % 2 ? "procedural" : "conceptual", difficulty: 1 + Math.floor(i / 3), prereqs: i ? [`${names[i - 1].toLowerCase().replace(/[^a-z]+/g, "-")}${cont ? "-2" : ""}`] : [] }));
  return {
    title: cont ? undefined : `Master ${goal.slice(0, 30)}`,
    emoji: "📐",
    summary: "Solve equations and reason about them with confidence.",
    capstone: "Model a real problem with an equation and solve it.",
    more: !cont,
    remaining: cont ? [] : ["Advanced topics"],
    units: [
      { title: cont ? "Going further" : "Foundations", conceptIds: concepts.slice(0, 4).map((c) => c.id) },
      { title: cont ? "Deeper" : "Equations", conceptIds: concepts.slice(4, 8).map((c) => c.id) },
      { title: cont ? "Mastery" : "Graphs and beyond", conceptIds: concepts.slice(8).map((c) => c.id) },
    ],
    concepts,
  };
}

function reply(system, messages, json) {
  const last = messages[messages.length - 1]?.content ?? "";
  const text = typeof last === "string" ? last : JSON.stringify(last);
  if (/interactive lesson/i.test(system)) return JSON.stringify(lesson((text.match(/CONCEPT TO TEACH: ([^(\n]+)/) || [])[1]?.trim() || "equations"));
  if (/dependency maps/i.test(system)) return JSON.stringify(mapper((text.match(/GOAL: (.+)/) || [])[1] || "a goal", /ALREADY MAPPED/.test(text)));
  if (/grade a learner/i.test(system)) {
    const ans = (text.match(/LEARNER ANSWER: ([\s\S]*?)(\n[A-Z ]+:|$)/) || [])[1] || "";
    const good = /balance|same|equal/i.test(ans);
    return JSON.stringify({ verdict: good ? "correct" : "incorrect", score: good ? 1 : 0.2, intent: "answer", feedback: good ? "Right: both sides stay equal because you do the same thing to equal numbers." : "You need to say why the two sides stay equal.", misconception: good ? null : "Thinks the rule is arbitrary" });
  }
  if (/spaced-repetition review/i.test(system)) {
    const ids = [...text.matchAll(/- ([a-z0-9-]+):/g)].map((m) => m[1]);
    return JSON.stringify({ cards: ids.map((id, i) => (i % 2 ? { conceptId: id, type: "input", prompt: `What is $6 \times 7$? (review for ${id})`, answer: "42", accept: ["42"], numeric: true, explain: "$6 \times 7 = 42$." } : { conceptId: id, type: "choice", prompt: `Which is equal to $\frac{1}{2}$? (review for ${id})`, options: ["$0.2$", "$0.5$", "$2$"], answer: 1, explain: "$\frac{1}{2} = 0.5$." })) });
  }
  if (/2 to 5 word title/i.test(system)) return "Solving linear equations";
  if (/missed a question/i.test(system)) return "Think of it as a balance scale. If the left pan holds $3x + 2$ and the right holds $11$, removing $2$ from both keeps it level: $3x = 9$. Splitting both pans into three equal groups gives $x = 3$. Your slip was adding instead of removing.";
  if (/Fold the new transcript/i.test(system)) return "Learner is working on linear equations.";
  if (json) return JSON.stringify({ ok: true });
  return `Here is the idea in one step.\n\n> **Key idea:** an equation stays true when you do the same thing to both sides.\n\nFor example, from $2x = 10$ divide both sides by $2$:\n\n$$x = \frac{10}{2} = 5$$\n\n**Now you try: solve $3x = 12$.**`;
}

http
  .createServer(async (req, res) => {
    if (req.url?.endsWith("/models")) {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ data: [{ id: "mock-1" }, { id: "mock-fast" }] }));
    }
    let body = "";
    for await (const c of req) body += c;
    const j = JSON.parse(body || "{}");
    const system = j.messages?.find((m) => m.role === "system")?.content ?? "";
    const text = reply(system, j.messages ?? [], !!j.response_format);
    res.writeHead(200, { "content-type": "text/event-stream" });
    const delay = Number(process.env.MOCK_DELAY || 8);
    for (let i = 0; i < text.length; i += 24) {
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: text.slice(i, i + 24) } }] })}\n\n`);
      await sleep(delay);
    }
    res.write("data: [DONE]\n\n");
    res.end();
  })
  .listen(PORT, "127.0.0.1", () => console.log(`mock LLM on http://127.0.0.1:${PORT}/v1`));
