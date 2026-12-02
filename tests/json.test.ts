import { describe, expect, it } from "vitest";
import { completeArrayItems, parseJsonLoose, partialStringField, repairJson } from "../shared/json";

describe("parseJsonLoose", () => {
  it("unwraps a fenced answer", () => {
    expect(parseJsonLoose<{ a: string }>('Sure!\n```json\n{"a":"\\\\frac{1}{2}"}\n```')?.a).toBe("\\frac{1}{2}");
  });
  it("keeps fences that live inside a JSON string", () => {
    const text = '{"cards":[{"type":"teach","body":"Look:\\n```plot\\n{\\"x\\":[0,1]}\\n```"}]}';
    const v = parseJsonLoose<{ cards: Array<{ body: string }> }>(text);
    expect(v?.cards[0].body).toContain("```plot");
  });
  it("fixes LaTeX written with a single backslash", () => {
    // What a model sends: \frac and \times with one backslash inside JSON.
    const text = '{"a":"$\\frac{1}{2} \\times 3$ and \\sqrt{2}"}';
    expect(parseJsonLoose<{ a: string }>(text)?.a).toBe("$\\frac{1}{2} \\times 3$ and \\sqrt{2}");
  });
  it("leaves real newlines alone", () => {
    expect(parseJsonLoose<{ a: string }>('{"a":"one\\nThe next"}')?.a).toBe("one\nThe next");
  });
  it("handles prose, trailing commas and truncation", () => {
    expect(parseJsonLoose<{ b: number[] }>('Here: {"b": [1,2,],}')?.b).toEqual([1, 2]);
    const cut = parseJsonLoose<{ cards: unknown[] }>('{"title":"x","cards":[{"type":"teach","body":"hi"},{"type":"cho');
    expect(cut?.cards.length).toBe(2);
  });
  it("handles raw newlines inside strings", () => {
    expect(parseJsonLoose<{ a: string }>('{"a":"line one\nline two"}')?.a).toBe("line one\nline two");
  });
});

describe("streaming helpers", () => {
  it("returns only complete cards", () => {
    const partial = '{"title":"Hi","cards":[{"type":"teach","body":"a"},{"type":"choice","prompt":"q","options":["x"';
    expect(completeArrayItems(partial, "cards")).toHaveLength(1);
    expect(partialStringField(partial, "title")).toBe("Hi");
  });
  it("repairJson doubles non-JSON escapes", () => {
    expect(JSON.parse(repairJson('{"a":"\\(x\\)"}')).a).toBe("\\(x\\)");
  });
});
