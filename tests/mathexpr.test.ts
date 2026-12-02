import { describe, expect, it } from "vitest";
import { compile, tryNumber, formatNumber } from "../shared/mathexpr";

const ev = (s: string, scope: Record<string, number> = {}, vars = Object.keys(scope)) => compile(s, vars)(scope);

describe("math expressions", () => {
  it("does arithmetic with precedence", () => {
    expect(ev("2+3*4")).toBe(14);
    expect(ev("2^3^2")).toBe(512);
    expect(ev("-2^2")).toBe(-4);
    expect(ev("(1+2)(3+4)")).toBe(21);
  });
  it("supports implicit multiplication and constants", () => {
    expect(ev("2x", { x: 3 })).toBe(6);
    expect(ev("2pi")).toBeCloseTo(2 * Math.PI);
    expect(ev("3(x+1)", { x: 2 })).toBe(9);
  });
  it("supports functions and factorials", () => {
    expect(ev("sqrt(16)")).toBe(4);
    expect(ev("5!")).toBe(120);
    expect(ev("nCr(5,2)")).toBe(10);
    expect(ev("log(100)")).toBe(2);
    expect(ev("ln(e)")).toBe(1);
    expect(ev("(-8)^(1/3)")).toBeCloseTo(-2);
  });
  it("handles parameters for plots", () => {
    expect(ev("a*sin(b*x)", { x: Math.PI / 2, a: 2, b: 1 })).toBeCloseTo(2);
  });
  it("reads typed numeric answers", () => {
    expect(tryNumber("3/4")).toBe(0.75);
    expect(tryNumber("$\\frac{3}{4}$")).toBe(0.75);
    expect(tryNumber("1,000")).toBe(1000);
    expect(tryNumber("50%")).toBe(0.5);
    expect(tryNumber("2√2")).toBeCloseTo(2 * Math.SQRT2);
    expect(tryNumber("seven")).toBeNull();
  });
  it("formats results", () => {
    expect(formatNumber(0.1 + 0.2)).toBe("0.3");
    expect(formatNumber(1 / 0)).toBe("∞");
  });
});
