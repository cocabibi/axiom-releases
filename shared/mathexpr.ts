// A small, safe math expression parser (no eval). Used by plots, the
// calculator, and numeric answer checking. Supports + - * / ^ !, implicit
// multiplication (2x, 3(x+1), 2pi), functions, constants, and variables.

type Node =
  | { k: "num"; v: number }
  | { k: "var"; name: string }
  | { k: "neg"; a: Node }
  | { k: "bin"; op: string; a: Node; b: Node }
  | { k: "fact"; a: Node }
  | { k: "call"; name: string; args: Node[] };

export type Scope = Record<string, number>;
export interface EvalOptions {
  degrees?: boolean;
}

const FUNCS: Record<string, (o: EvalOptions, ...a: number[]) => number> = {
  sin: (o, x) => Math.sin(o.degrees ? (x * Math.PI) / 180 : x),
  cos: (o, x) => Math.cos(o.degrees ? (x * Math.PI) / 180 : x),
  tan: (o, x) => Math.tan(o.degrees ? (x * Math.PI) / 180 : x),
  asin: (o, x) => (o.degrees ? (Math.asin(x) * 180) / Math.PI : Math.asin(x)),
  acos: (o, x) => (o.degrees ? (Math.acos(x) * 180) / Math.PI : Math.acos(x)),
  atan: (o, x) => (o.degrees ? (Math.atan(x) * 180) / Math.PI : Math.atan(x)),
  sinh: (_, x) => Math.sinh(x),
  cosh: (_, x) => Math.cosh(x),
  tanh: (_, x) => Math.tanh(x),
  sec: (o, x) => 1 / FUNCS.cos(o, x),
  csc: (o, x) => 1 / FUNCS.sin(o, x),
  cot: (o, x) => 1 / FUNCS.tan(o, x),
  exp: (_, x) => Math.exp(x),
  ln: (_, x) => Math.log(x),
  log: (_, x, b) => (b === undefined ? Math.log10(x) : Math.log(x) / Math.log(b)),
  log2: (_, x) => Math.log2(x),
  log10: (_, x) => Math.log10(x),
  sqrt: (_, x) => Math.sqrt(x),
  cbrt: (_, x) => Math.cbrt(x),
  root: (_, x, n) => (n === undefined ? Math.sqrt(x) : x < 0 && n % 2 === 1 ? -Math.pow(-x, 1 / n) : Math.pow(x, 1 / n)),
  abs: (_, x) => Math.abs(x),
  floor: (_, x) => Math.floor(x),
  ceil: (_, x) => Math.ceil(x),
  round: (_, x, d) => (d === undefined ? Math.round(x) : Math.round(x * 10 ** d) / 10 ** d),
  sign: (_, x) => Math.sign(x),
  min: (_, ...a) => Math.min(...a),
  max: (_, ...a) => Math.max(...a),
  mod: (_, a, b) => ((a % b) + b) % b,
  nCr: (_, n, r) => factorial(n) / (factorial(r) * factorial(n - r)),
  nPr: (_, n, r) => factorial(n) / factorial(n - r),
  gcd: (_, a, b) => gcd(a, b),
  lcm: (_, a, b) => Math.abs(a * b) / gcd(a, b),
};
FUNCS.arcsin = FUNCS.asin;
FUNCS.arccos = FUNCS.acos;
FUNCS.arctan = FUNCS.atan;

const CONSTS: Record<string, number> = { pi: Math.PI, e: Math.E, tau: 2 * Math.PI, phi: (1 + Math.sqrt(5)) / 2, inf: Infinity, infinity: Infinity };

function gcd(a: number, b: number): number {
  a = Math.abs(Math.round(a));
  b = Math.abs(Math.round(b));
  while (b) [a, b] = [b, a % b];
  return a;
}

export function factorial(n: number): number {
  if (n < 0) return NaN;
  if (Number.isInteger(n)) {
    if (n > 170) return Infinity;
    let r = 1;
    for (let i = 2; i <= n; i++) r *= i;
    return r;
  }
  return gamma(n + 1);
}

function gamma(z: number): number {
  // Lanczos approximation
  if (z < 0.5) return Math.PI / (Math.sin(Math.PI * z) * gamma(1 - z));
  const g = 7;
  const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  z -= 1;
  let x = c[0];
  for (let i = 1; i < g + 2; i++) x += c[i] / (z + i);
  const t = z + g + 0.5;
  return Math.sqrt(2 * Math.PI) * Math.pow(t, z + 0.5) * Math.exp(-t) * x;
}

type Tok = { t: "num"; v: number } | { t: "id"; v: string } | { t: "op"; v: string };

function normalize(src: string): string {
  return src
    .replace(/[×·∙⋅]/g, "*")
    .replace(/÷/g, "/")
    .replace(/[−–—]/g, "-")
    .replace(/π/g, "pi")
    .replace(/τ/g, "tau")
    .replace(/∞/g, "inf")
    .replace(/√/g, "sqrt")
    .replace(/²/g, "^2")
    .replace(/³/g, "^3")
    .replace(/\*\*/g, "^");
}

function tokenize(src: string): Tok[] {
  const s = normalize(src);
  const out: Tok[] = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    const num = s.slice(i).match(/^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i);
    if (num) {
      out.push({ t: "num", v: parseFloat(num[0]) });
      i += num[0].length;
      continue;
    }
    const id = s.slice(i).match(/^[a-zA-Z_][a-zA-Z_0-9]*/);
    if (id) {
      // "log10" is a function; "sqrt2" is sqrt followed by the number 2.
      const name = FUNCS[id[0]] ? id[0] : id[0].match(/^[a-zA-Z_]+/)![0];
      out.push({ t: "id", v: name });
      i += name.length;
      continue;
    }
    if ("+-*/^()!,%".includes(ch)) {
      out.push({ t: "op", v: ch });
      i++;
      continue;
    }
    throw new Error(`Unexpected "${ch}"`);
  }
  return out;
}

/** Split a run of letters like "xy" or "2pix" into known names where possible. */
function splitIdent(name: string, vars: Set<string>): string[] {
  if (FUNCS[name] || CONSTS[name] !== undefined || vars.has(name) || name.length === 1) return [name];
  const parts: string[] = [];
  let rest = name;
  outer: while (rest) {
    for (let len = rest.length; len >= 1; len--) {
      const head = rest.slice(0, len);
      if (FUNCS[head] || CONSTS[head] !== undefined || vars.has(head) || len === 1) {
        parts.push(head);
        rest = rest.slice(len);
        continue outer;
      }
    }
  }
  return parts;
}

export function parse(src: string, varNames: string[] = ["x"]): Node {
  const vars = new Set(varNames);
  const raw = tokenize(src);
  // Expand identifiers and insert implicit multiplication.
  const toks: Tok[] = [];
  for (const t of raw) {
    if (t.t === "id") for (const p of splitIdent(t.v, vars)) toks.push({ t: "id", v: p });
    else toks.push(t);
  }
  const withMul: Tok[] = [];
  for (let i = 0; i < toks.length; i++) {
    const a = withMul[withMul.length - 1];
    const b = toks[i];
    const aEnds = a && (a.t === "num" || (a.t === "id" && !FUNCS[a.v]) || (a.t === "op" && (a.v === ")" || a.v === "!")));
    const bStarts = b.t === "num" || b.t === "id" || (b.t === "op" && b.v === "(");
    if (aEnds && bStarts) withMul.push({ t: "op", v: "*" });
    withMul.push(b);
  }
  let pos = 0;
  const peek = () => withMul[pos];
  const next = () => withMul[pos++];
  const expectOp = (v: string) => {
    const t = next();
    if (!t || t.t !== "op" || t.v !== v) throw new Error(`Expected "${v}"`);
  };
  const isOp = (v: string) => {
    const t = peek();
    return t && t.t === "op" && t.v === v;
  };

  function expr(): Node {
    let a = term();
    while (isOp("+") || isOp("-")) {
      const op = (next() as { v: string }).v;
      a = { k: "bin", op, a, b: term() };
    }
    return a;
  }
  function term(): Node {
    let a = unary();
    while (isOp("*") || isOp("/") || isOp("%")) {
      const op = (next() as { v: string }).v;
      a = { k: "bin", op, a, b: unary() };
    }
    return a;
  }
  function unary(): Node {
    if (isOp("-")) {
      next();
      return { k: "neg", a: unary() };
    }
    if (isOp("+")) {
      next();
      return unary();
    }
    return power();
  }
  function power(): Node {
    const base = postfix();
    if (isOp("^")) {
      next();
      return { k: "bin", op: "^", a: base, b: unary() }; // right associative, allows 2^-1
    }
    return base;
  }
  function postfix(): Node {
    let a = primary();
    while (isOp("!")) {
      next();
      a = { k: "fact", a };
    }
    return a;
  }
  function primary(): Node {
    const t = next();
    if (!t) throw new Error("Incomplete expression");
    if (t.t === "num") return { k: "num", v: t.v };
    if (t.t === "op" && t.v === "(") {
      const e = expr();
      expectOp(")");
      return e;
    }
    if (t.t === "id") {
      if (FUNCS[t.v]) {
        if (isOp("(")) {
          next();
          const args: Node[] = [];
          if (!isOp(")")) {
            args.push(expr());
            while (isOp(",")) {
              next();
              args.push(expr());
            }
          }
          expectOp(")");
          return { k: "call", name: t.v, args };
        }
        // sin x, sqrt 2
        return { k: "call", name: t.v, args: [power()] };
      }
      if (CONSTS[t.v] !== undefined && !vars.has(t.v)) return { k: "num", v: CONSTS[t.v] };
      return { k: "var", name: t.v };
    }
    throw new Error(`Unexpected "${t.v}"`);
  }

  const tree = expr();
  if (pos < withMul.length) throw new Error(`Unexpected "${(withMul[pos] as { v: string | number }).v}"`);
  return tree;
}

export function evaluate(node: Node, scope: Scope = {}, opts: EvalOptions = {}): number {
  switch (node.k) {
    case "num":
      return node.v;
    case "var": {
      if (node.name in scope) return scope[node.name];
      if (CONSTS[node.name] !== undefined) return CONSTS[node.name];
      throw new Error(`Unknown "${node.name}"`);
    }
    case "neg":
      return -evaluate(node.a, scope, opts);
    case "fact":
      return factorial(evaluate(node.a, scope, opts));
    case "call": {
      const f = FUNCS[node.name];
      return f(opts, ...node.args.map((a) => evaluate(a, scope, opts)));
    }
    case "bin": {
      const a = evaluate(node.a, scope, opts);
      const b = evaluate(node.b, scope, opts);
      switch (node.op) {
        case "+":
          return a + b;
        case "-":
          return a - b;
        case "*":
          return a * b;
        case "/":
          return a / b;
        case "%":
          return a % b;
        case "^":
          if (a < 0 && !Number.isInteger(b)) {
            // Odd roots of negatives: (-8)^(1/3) = -2
            const inv = 1 / b;
            if (Math.abs(inv - Math.round(inv)) < 1e-9 && Math.round(inv) % 2 !== 0) return -Math.pow(-a, b);
          }
          return Math.pow(a, b);
      }
    }
  }
  return NaN;
}

/** Compile an expression into a fast function of the given variables. */
export function compile(src: string, varNames: string[] = ["x"], opts: EvalOptions = {}) {
  const tree = parse(src, varNames);
  return (scope: Scope) => evaluate(tree, scope, opts);
}

/** Evaluate a plain numeric expression; returns null when it is not one. */
export function tryNumber(src: string): number | null {
  const s = src
    .trim()
    .replace(/\$/g, "")
    .replace(/\\(?:d|t)?frac\{([^{}]*)\}\{([^{}]*)\}/g, "($1)/($2)")
    .replace(/\\sqrt\{([^{}]*)\}/g, "sqrt($1)")
    .replace(/\\times|\\cdot/g, "*")
    .replace(/\\div/g, "/")
    .replace(/\\pi/g, "pi")
    .replace(/\\left|\\right/g, "")
    .replace(/[{}]/g, "")
    .replace(/(\d),(\d{3})(?!\d)/g, "$1$2") // 1,000
    .replace(/%$/, "/100")
    // Permutations and combinations however they're written: 5P2, 5 P 2, _5P_2, P(5,2), nPr(5,2).
    .replace(/\bn?([PC])r?\(\s*(\d+)\s*,\s*(\d+)\s*\)/gi, (_, k: string, n: string, r: string) => `n${k.toUpperCase()}r(${n},${r})`)
    .replace(/_?(\d+)\s*([PC])\s*_?(\d+)/gi, (_, n: string, k: string, r: string) => `n${k.toUpperCase()}r(${n},${r})`);
  if (!s || /[a-df-oq-zA-Z]{3,}/.test(s.replace(/sqrt|pi|ln|log|sin|cos|tan|exp|abs|nPr|nCr/g, ""))) return null;
  try {
    const v = evaluate(parse(s, []), {});
    return Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}

export function formatNumber(v: number, digits = 10): string {
  if (!Number.isFinite(v)) return Number.isNaN(v) ? "Error" : v > 0 ? "∞" : "-∞";
  if (Math.abs(v) < 1e-12) return "0";
  const abs = Math.abs(v);
  if (abs >= 1e12 || abs < 1e-6) return v.toExponential(6).replace(/\.?0+e/, "e");
  return String(parseFloat(v.toPrecision(digits)));
}
