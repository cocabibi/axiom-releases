// What should the learner do next? A quick local answer, plus the context the
// tutor needs to answer "where should I start?" in chat.
import type { Goal, Model } from "@shared/types";
import { dueConcepts, goalProgress, nextConcept } from "./learning";
import { dayKey } from "./util";

export interface Advice {
  text: string;
  action?: "review" | "lesson" | "switch" | "placement" | "fix";
  conceptId?: string;
  goalId?: string;
}

function lessonsToday(model: Model, goalId: string) {
  const today = dayKey();
  return Object.values(model.concepts).filter((c) => c.goalIds.includes(goalId) && c.lastTaughtAt && dayKey(c.lastTaughtAt) === today).length;
}

export function coachAdvice(model: Model, goal: Goal): Advice {
  const due = dueConcepts(model);
  if (due.length >= 6) return { text: `${due.length} things you learned are about to slip. A quick review first locks them in.`, action: "review" };

  const prog = goalProgress(goal, model);
  const started = goal.conceptIds.some((id) => model.concepts[id]?.evidence.length);
  if (!started && prog.total > 8) return { text: "New path. Want a 2-minute level check so you skip what you already know?", action: "placement", goalId: goal.id };

  const shaky = goal.conceptIds.map((id) => model.concepts[id]).find((c) => c?.status === "shaky");
  if (shaky) return { text: `${shaky.name} slipped a bit. A quick refresh now makes everything after it easier.`, action: "fix", conceptId: shaky.id, goalId: goal.id };

  // Interleaving: switching topics after a few lessons helps memory.
  const others = Object.values(model.goals).filter((g) => g.id !== goal.id && !g.archived && nextConcept(g, model));
  if (others.length && lessonsToday(model, goal.id) >= 3) {
    const other = others.sort((a, b) => a.updatedAt - b.updatedAt)[0];
    return { text: `Nice run on ${goal.title}. Switching to ${other.title} for a lesson helps both stick.`, action: "switch", goalId: other.id };
  }

  const next = nextConcept(goal, model);
  if (next) return { text: `Next up: ${next.name}.`, action: "lesson", conceptId: next.id, goalId: goal.id };
  return { text: "You've mastered this whole path. Review keeps it fresh, or start a new goal." };
}

/** A compact picture of everything the learner is working on, for the tutor. */
export function goalsOverview(model: Model): string {
  const goals = Object.values(model.goals).filter((g) => !g.archived);
  if (!goals.length) return "";
  const lines = goals.slice(0, 12).map((g) => {
    const p = goalProgress(g, model);
    const next = nextConcept(g, model);
    const shaky = g.conceptIds.map((id) => model.concepts[id]).filter((c) => c?.status === "shaky").map((c) => c!.name);
    return `- ${g.title}: ${p.mastered}/${p.total} concepts mastered${next ? `; next: ${next.name}` : "; complete"}${shaky.length ? `; slipping: ${shaky.slice(0, 3).join(", ")}` : ""}`;
  });
  const due = dueConcepts(model).length;
  return `THE LEARNER'S GOALS IN AXIOM:\n${lines.join("\n")}${due ? `\n${due} concepts are due for review.` : ""}\nIf they ask where to start, what to study, or when to switch topics, use this. Recommend one concrete next step, and say why in a sentence. Switching between goals every few lessons (interleaving) helps memory. They can start any lesson; nothing is locked.`;
}
