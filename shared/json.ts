// Robust JSON helpers for model output. Models wrap JSON in fences, add prose,
// leave trailing commas, write LaTeX with single backslashes, or stop mid-object.
// These recover what they can.

/** Remove ```json fences and anything before the first { or [. */
export function stripToJson(text: string): string {
  let t = text.trim();
  // Only unwrap a fence that wraps the whole answer. Fences inside JSON strings
  // (a ```plot block in a lesson card) must be left alone.
  const first = t.search(/[{[]/);
  if (first > 0) {
    const before = t.slice(0, first);
    const open = before.match(/```[a-z]*\s*$/i);
    t = t.slice(first);
    if (open) t = t.replace(/\s*```\s*$/, "");
  }
  return t;
}

/** Scan a JSON string and return the index just past the matching close bracket. */
export function matchBracket(s: string, start: number): number {
  const open = s[start];
  const close = open === "{" ? "}" : open === "[" ? "]" : "";
  if (!close) return -1;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < s.length; i++) {
    const ch = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === "{" || ch === "[") depth++;
    else if (ch === "}" || ch === "]") {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

const BS = "\\"; // one backslash character

// LaTeX commands that begin with a letter JSON reads as an escape (b f n r t).
// A model that writes "\frac" with one backslash would get a form feed + "rac";
// we double the backslash before parsing instead.
const LATEX_BFNRT = new Set(
  (
    "beta bar binom big Big bigg begin bf boldsymbol bot bullet boxed backslash because bmod bigcup bigcap bigwedge bigvee " +
    "frac forall flat frown fbox " +
    "nabla neq ne nu not neg nmid nolimits newline nleq ngeq nparallel nexists notin " +
    "rho right rangle rightarrow rightharpoonup rfloor rceil rbrace rvert rVert rm " +
    "theta tau times text textbf textit textrm texttt tan tanh to top triangle tfrac therefore tilde tiny"
  ).split(" "),
);

/** Fix the common ways models break JSON (LaTeX backslashes, raw newlines, trailing commas). */
export function repairJson(s: string): string {
  let out = "";
  let inStr = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (!inStr) {
      if (ch === '"') inStr = true;
      out += ch;
      continue;
    }
    if (ch === BS) {
      const c = s[i + 1] ?? "";
      if (c === '"' || c === BS || c === "/") {
        out += ch + c;
        i++;
      } else if (c === "u" && /^[0-9a-fA-F]{4}$/.test(s.slice(i + 2, i + 6))) {
        out += s.slice(i, i + 6);
        i += 5;
      } else if (c && "bfnrt".includes(c)) {
        const word = s.slice(i + 1).match(/^[a-zA-Z]+/)?.[0] ?? c;
        if (LATEX_BFNRT.has(word)) {
          out += BS + BS + word;
          i += word.length;
        } else {
          out += ch + c;
          i++;
        }
      } else {
        // Not a JSON escape at all (\( \lambda \sqrt): keep the backslash as a character.
        out += BS + BS;
      }
      continue;
    }
    if (ch === '"') inStr = false;
    if (ch === "\n") out += BS + "n";
    else if (ch === "\r") out += BS + "r";
    else if (ch === "\t") out += BS + "t";
    else out += ch;
  }
  return out.replace(/,\s*([}\]])/g, "$1");
}

export function parseJsonLoose<T = unknown>(text: string): T | null {
  const t = stripToJson(text);
  const end = t[0] === "{" || t[0] === "[" ? matchBracket(t, 0) : -1;
  const body = end > 0 ? t.slice(0, end) : t;
  for (const candidate of [repairJson(body), body]) {
    try {
      return JSON.parse(candidate) as T;
    } catch {
      /* try next */
    }
  }
  try {
    return JSON.parse(closeOpen(repairJson(body))) as T;
  } catch {
    return null;
  }
}

/** Close strings, arrays and objects left open by a truncated response. */
export function closeOpen(s: string): string {
  const stack: string[] = [];
  let inStr = false;
  let esc = false;
  for (const ch of s) {
    if (inStr) {
      if (esc) esc = false;
      else if (ch === BS) esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === "{") stack.push("}");
    else if (ch === "[") stack.push("]");
    else if (ch === "}" || ch === "]") stack.pop();
  }
  let out = s;
  if (inStr) out += '"';
  out = out.replace(/,\s*$/, "").replace(/:\s*$/, ": null");
  while (stack.length) out += stack.pop();
  return out.replace(/,\s*([}\]])/g, "$1");
}

/**
 * Pull every complete object out of an array field ("cards") while the
 * response is still streaming, so the first card can show right away.
 */
export function completeArrayItems(text: string, field: string): unknown[] {
  const t = stripToJson(text);
  const key = t.search(new RegExp(`"${field}"\\s*:\\s*\\[`));
  if (key < 0) return [];
  let i = t.indexOf("[", key) + 1;
  const items: unknown[] = [];
  while (i < t.length) {
    while (i < t.length && /[\s,]/.test(t[i])) i++;
    if (t[i] !== "{") break;
    const end = matchBracket(t, i);
    if (end < 0) break;
    try {
      items.push(JSON.parse(repairJson(t.slice(i, end))));
    } catch {
      /* skip a broken card */
    }
    i = end;
  }
  return items;
}

/** Read a top-level string field from partial JSON ("title"). */
export function partialStringField(text: string, field: string): string | null {
  const m = stripToJson(text).match(new RegExp(`"${field}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`));
  if (!m) return null;
  try {
    return JSON.parse(repairJson(`"${m[1]}"`));
  } catch {
    return m[1];
  }
}
