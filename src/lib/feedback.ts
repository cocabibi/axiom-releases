// Feedback goes to a GitHub issue the person reviews and submits themselves.
// Nothing is sent automatically: no keys, no chats, no personal data.
const REPO = "https://github.com/cocabibi/axiom-releases";

export function systemInfo(): string {
  const d = window.axiomDesktop;
  const ua = navigator.userAgent;
  const os = /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "other";
  return `Teach Me ${d?.version ?? "web"} on ${os}${d ? ` (${d.platform})` : ""}`;
}

export function feedbackUrl(kind: "bug" | "idea" | "lesson", title: string, body: string): string {
  const label = kind === "bug" ? "bug" : kind === "idea" ? "enhancement" : "lesson";
  const full = `${body.trim()}\n\n---\n${systemInfo()}`;
  // GitHub URLs have a length limit; keep the body reasonable.
  const params = new URLSearchParams({ title: title.slice(0, 120), body: full.slice(0, 6000), labels: label });
  return `${REPO}/issues/new?${params.toString()}`;
}

export function openFeedback(kind: "bug" | "idea" | "lesson", title: string, body: string) {
  const url = feedbackUrl(kind, title, body);
  if (window.axiomDesktop) void window.axiomDesktop.openExternal(url);
  else window.open(url, "_blank", "noopener");
}
