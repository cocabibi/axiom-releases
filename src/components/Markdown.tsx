import { lazy, memo, Suspense, useEffect, useId, useState, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkBreaks from "remark-breaks";
import rehypeKatex from "rehype-katex";
import { Check, Copy, ExternalLink, ImageOff } from "lucide-react";
import { cleanMessage, cx } from "@/lib/util";
import { Spinner } from "./ui";

const Plot = lazy(() => import("./Plot").then((m) => ({ default: m.Plot })));

/** Normalize math delimiters models use (\( \) and \[ \]) to $ and $$. */
export function normalizeMath(src: string): string {
  return cleanMessage(src)
    // A LaTeX command whose backslash was eaten as a JSON escape (form feed + "rac" from "\frac").
    .replace(/\f(?=[a-z])/g, "\\f")
    .replace(/\u0008(?=[a-z])/g, "\\b")
    .replace(/\\\[([\s\S]+?)\\\]/g, (_m, x) => `$$${x}$$`)
    .replace(/\\\(([\s\S]+?)\\\)/g, (_m, x) => `$${x}$`);
}

let mermaidReady: Promise<typeof import("mermaid").default> | null = null;
function loadMermaid() {
  mermaidReady ??= import("mermaid").then((m) => {
    m.default.initialize({
      startOnLoad: false,
      theme: "dark",
      securityLevel: "strict",
      fontFamily: "Geist Variable, system-ui, sans-serif",
      themeVariables: { background: "#09090a", primaryColor: "#1c1c1f", primaryTextColor: "#f4f4f5", primaryBorderColor: "#7c5cff", lineColor: "#8a8a93", fontSize: "15px" },
    });
    return m.default;
  });
  return mermaidReady;
}

function Mermaid({ code }: { code: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [svg, setSvg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    loadMermaid()
      .then((m) => m.render(`m${id}${Date.now()}`, code))
      .then((r) => alive && setSvg(r.svg))
      .catch((e) => alive && setErr(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [code, id]);
  if (err) return <CodeBlock lang="mermaid" code={code} />;
  if (!svg)
    return (
      <div className="my-3 flex h-32 items-center justify-center rounded-2xl border border-line bg-[#09090a] text-mute">
        <Spinner />
      </div>
    );
  return <div className="my-3 flex justify-center overflow-x-auto rounded-2xl border border-line bg-[#09090a] p-4 [&_svg]:h-auto [&_svg]:max-w-full" dangerouslySetInnerHTML={{ __html: svg }} />;
}

/** Inline SVG from the model, with anything executable removed. */
export function sanitizeSvg(src: string): string | null {
  const doc = new DOMParser().parseFromString(src.trim(), "image/svg+xml");
  const root = doc.documentElement;
  if (!root || root.nodeName.toLowerCase() !== "svg" || doc.querySelector("parsererror")) return null;
  root.querySelectorAll("script,foreignObject,iframe,object,embed,link,style[src]").forEach((n) => n.remove());
  const walk = (el: Element) => {
    for (const a of [...el.attributes]) {
      const name = a.name.toLowerCase();
      const v = a.value.trim().toLowerCase();
      if (name.startsWith("on")) el.removeAttribute(a.name);
      else if ((name === "href" || name === "xlink:href") && !v.startsWith("#")) el.removeAttribute(a.name);
      else if (v.includes("javascript:")) el.removeAttribute(a.name);
    }
    [...el.children].forEach(walk);
  };
  walk(root);
  root.removeAttribute("width");
  root.removeAttribute("height");
  if (!root.getAttribute("viewBox")) root.setAttribute("viewBox", "0 0 400 300");
  root.setAttribute("style", "max-width:100%;height:auto;max-height:420px");
  return new XMLSerializer().serializeToString(root);
}

function SvgBlock({ code }: { code: string }) {
  const clean = sanitizeSvg(code);
  if (!clean) return <CodeBlock lang="svg" code={code} />;
  return <div className="my-3 flex justify-center rounded-2xl border border-line bg-[#09090a] p-4" dangerouslySetInnerHTML={{ __html: clean }} />;
}

function Photo({ line }: { line: string }) {
  const [query, caption] = line.split("|").map((s) => s.trim());
  const [state, setState] = useState<{ url: string; page?: string; credit?: string; license?: string } | "loading" | "none">("loading");
  useEffect(() => {
    let alive = true;
    fetch(`/api/media?q=${encodeURIComponent(query)}`, { headers: { "x-axiom": "1" } })
      .then((r) => r.json())
      .then((j) => alive && setState(j.results?.[0] ?? "none"))
      .catch(() => alive && setState("none"));
    return () => {
      alive = false;
    };
  }, [query]);
  if (state === "loading") return <div className="shimmer my-3 h-56 rounded-2xl" />;
  if (state === "none")
    return (
      <div className="my-3 flex items-center gap-2 rounded-2xl border border-line bg-card-2 px-4 py-3 text-sm text-mute">
        <ImageOff size={16} /> No photo found for "{query}".
      </div>
    );
  return (
    <figure className="my-3 overflow-hidden rounded-2xl border border-line bg-[#09090a]">
      <img src={state.url} alt={caption || query} className="max-h-[420px] w-full object-contain" loading="lazy" />
      <figcaption className="flex flex-wrap items-center gap-x-2 px-4 py-2 text-[13px] text-dim">
        {caption && <span className="text-ink">{caption}</span>}
        <span className="text-mute">
          {state.credit}
          {state.license ? ` · ${state.license}` : ""}
        </span>
      </figcaption>
    </figure>
  );
}

function Sim({ id }: { id: string }) {
  const sim = id.trim().split(/\s+/)[0].replace(/[^a-z0-9-]/gi, "");
  if (!sim) return null;
  const src = `https://phet.colorado.edu/sims/html/${sim}/latest/${sim}_all.html`;
  return (
    <div className="my-3 overflow-hidden rounded-2xl border border-line bg-[#09090a]">
      <iframe src={src} title={sim} className="aspect-video w-full" sandbox="allow-scripts allow-same-origin" allow="fullscreen" />
      <a href={src} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 px-4 py-2 text-[13px] text-dim hover:text-ink">
        PhET Interactive Simulations, University of Colorado Boulder: {sim} <ExternalLink size={12} />
      </a>
    </div>
  );
}

export function CodeBlock({ lang, code }: { lang?: string; code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="group my-3 overflow-hidden rounded-2xl border border-line bg-[#09090a]">
      <div className="flex items-center justify-between border-b border-line-soft px-4 py-1.5 text-xs text-mute">
        <span className="font-mono">{lang || "text"}</span>
        <button
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 hover:bg-hover hover:text-ink"
          onClick={() => {
            void navigator.clipboard.writeText(code);
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
          }}
        >
          {copied ? <Check size={12} /> : <Copy size={12} />} {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="overflow-x-auto px-4 py-3 font-mono text-[13px] leading-relaxed text-[#e4e4e7]">
        <code>{code}</code>
      </pre>
    </div>
  );
}

const components: Components = {
  pre: ({ children }) => <>{children}</>,
  code({ className, children }) {
    const lang = /language-([\w-]+)/.exec(className || "")?.[1];
    const code = String(children ?? "").replace(/\n$/, "");
    if (!lang && !code.includes("\n")) return <code>{children}</code>;
    switch (lang) {
      case "mermaid":
        return <Mermaid code={code} />;
      case "svg":
        return <SvgBlock code={code} />;
      case "plot":
        return (
          <Suspense fallback={<div className="shimmer my-3 h-64 rounded-2xl" />}>
            <Plot source={code} />
          </Suspense>
        );
      case "photo":
        return <Photo line={code.split("\n")[0]} />;
      case "sim":
        return <Sim id={code} />;
      default:
        return <CodeBlock lang={lang} code={code} />;
    }
  },
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  ),
  img: ({ src, alt }) => <img src={typeof src === "string" ? src : undefined} alt={alt ?? ""} loading="lazy" />,
};

const inlineComponents: Components = {
  ...components,
  p: ({ children }) => <span className="[&+&]:ml-1">{children}</span>,
};

export const Markdown = memo(function Markdown({ text, className, inline }: { text: string; className?: string; inline?: boolean }) {
  const src = normalizeMath(text);
  const md = (
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkBreaks, [remarkMath, { singleDollarTextMath: true }]]}
      rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: "ignore" }]]}
      components={inline ? inlineComponents : components}
    >
      {src}
    </ReactMarkdown>
  );
  if (inline) return <span className={cx("prose-ax option-text", className)}>{md}</span>;
  return <div className={cx("prose-ax", className)}>{md}</div>;
});

export function MathText({ text, className }: { text: string; className?: string }): ReactNode {
  return <Markdown text={text} inline className={className} />;
}
