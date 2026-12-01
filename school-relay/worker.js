// Cloudflare Worker. Paste this as the worker on an https address your school allows.
// Axiom calls https://your-relay/<optional-prefix>/h/<host>/<path>
// and this forwards that call to https://<host>/<path>.
// Only the model hosts below are forwarded. The relay can see the call, so keep the address private.

const ALLOW = new Set([
  "api.x.ai",
  "auth.x.ai",
  "api.openai.com",
  "api.anthropic.com",
  "generativelanguage.googleapis.com",
  "openrouter.ai",
  "api.groq.com",
  "api.deepseek.com",
  "api.mistral.ai",
]);

function splitRelayPath(pathname) {
  const idx = pathname.indexOf("/h/");
  if (idx < 0) return null;
  const rest = pathname.slice(idx + 3);
  const slash = rest.indexOf("/");
  const host = slash < 0 ? rest : rest.slice(0, slash);
  const path = slash < 0 ? "/" : rest.slice(slash);
  if (!ALLOW.has(host) || !path.startsWith("/")) return null;
  return { host, path };
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const dest = splitRelayPath(url.pathname);
    if (!dest) return new Response("Axiom relay", { status: 404 });
    const target = "https://" + dest.host + dest.path + url.search;
    const headers = new Headers(request.headers);
    for (const name of ["host", "cf-connecting-ip", "cf-ipcountry", "cf-ray", "cf-visitor", "x-forwarded-for", "x-real-ip"]) {
      headers.delete(name);
    }
    const method = request.method.toUpperCase();
    const hasBody = method !== "GET" && method !== "HEAD";
    return fetch(target, {
      method,
      headers,
      body: hasBody ? request.body : undefined,
      redirect: "follow",
    });
  },
};
