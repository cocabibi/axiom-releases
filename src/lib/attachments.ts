// Attachments: images, PDFs and text notes. PDFs are read locally (pdf.js is
// bundled, so this works offline and on school networks).
import type { Attachment, WireImage } from "@shared/types";
import { fileUrl, uploadFile } from "./api";

export const FILE_ACCEPT = "image/png,image/jpeg,image/webp,image/gif,application/pdf,.pdf,text/plain,.txt,.md,.csv,.tex,.json";
const IMAGE = /^image\/(png|jpe?g|webp|gif)$/;

export function isPdf(f: File) {
  return f.type === "application/pdf" || /\.pdf$/i.test(f.name);
}
export function isText(f: File) {
  return !isPdf(f) && (/^text\//.test(f.type) || /\.(txt|md|markdown|csv|tex|json)$/i.test(f.name));
}
export function isAttachable(f: File) {
  return IMAGE.test(f.type) || isPdf(f) || isText(f) || /\.(png|jpe?g|webp|gif)$/i.test(f.name);
}

async function pdfText(file: File, maxPages = 40): Promise<{ text: string; pages: Blob[] }> {
  const pdfjs = await import("pdfjs-dist");
  const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const out: string[] = [];
  const pages: Blob[] = [];
  const n = Math.min(doc.numPages, maxPages);
  for (let i = 1; i <= n; i++) {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    const text = (tc.items as Array<{ str?: string }>).map((it) => it.str ?? "").join(" ").replace(/\s+/g, " ").trim();
    if (text) out.push(`Page ${i}: ${text}`);
    // Scanned PDFs have no text layer: render the first pages so the model can see them.
    if (!text && pages.length < 4) {
      const viewport = page.getViewport({ scale: 1.5 });
      const canvas = document.createElement("canvas");
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        await page.render({ canvasContext: ctx, viewport, canvas } as never).promise;
        const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85));
        if (blob) pages.push(blob);
      }
    }
  }
  if (doc.numPages > n) out.push(`[${doc.numPages - n} more pages not read]`);
  return { text: out.join("\n").slice(0, 120000), pages };
}

/** Shrink big photos so they upload and send fast. */
async function shrinkImage(file: Blob, max = 1800): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 2_500_000) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    return (await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.88))) ?? file;
  } catch {
    return file;
  }
}

/** Store a file locally and describe it for a message. */
export async function attach(file: File): Promise<Attachment[]> {
  if (isPdf(file)) {
    const { text, pages } = await pdfText(file);
    const up = await uploadFile(file, "application/pdf");
    const out: Attachment[] = [{ id: up.id, name: file.name, mime: "application/pdf", kind: "pdf", text }];
    for (const [i, p] of pages.entries()) {
      const img = await uploadFile(p, "image/jpeg");
      out.push({ id: img.id, name: `${file.name} page ${i + 1}`, mime: "image/jpeg", kind: "image" });
    }
    return out;
  }
  if (isText(file)) {
    let text = await file.text();
    if (text.length > 120000) text = `${text.slice(0, 120000)}\n[truncated]`;
    const up = await uploadFile(new Blob([text], { type: "text/plain" }), "text/plain");
    return [{ id: up.id, name: file.name, mime: "text/plain", kind: "text", text }];
  }
  const small = await shrinkImage(file);
  const mime = small.type && IMAGE.test(small.type) ? small.type : file.type || "image/png";
  const up = await uploadFile(small, mime);
  return [{ id: up.id, name: file.name || "image", mime, kind: "image" }];
}

async function toBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Images become vision input; documents become text appended to the message. */
export async function wirePayload(atts: Attachment[]): Promise<{ images: WireImage[]; text: string }> {
  const images: WireImage[] = [];
  const docs: string[] = [];
  for (const a of atts) {
    if (a.kind === "image") {
      try {
        const res = await fetch(fileUrl(a.id));
        if (res.ok) images.push({ mime: a.mime === "image/jpg" ? "image/jpeg" : a.mime, data: await toBase64(await res.blob()) });
      } catch {
        docs.push(`[Image ${a.name} could not be loaded]`);
      }
    } else if (a.text) docs.push(`[Attached file: ${a.name}]\n${a.text}`);
    else docs.push(`[Attached file: ${a.name} (no readable text)]`);
  }
  return { images: images.slice(0, 12), text: docs.join("\n\n") };
}

/** 1.x stored attachments as `images: [{id, mime, name, kind}]`. */
export function legacyAttachments(images: unknown): Attachment[] {
  if (!Array.isArray(images)) return [];
  return images
    .filter((x): x is { id: string; mime?: string; name?: string; kind?: string } => !!x && typeof x === "object" && typeof (x as { id?: unknown }).id === "string")
    .map((x) => ({
      id: x.id,
      name: x.name || x.id,
      mime: x.mime || "application/octet-stream",
      kind: x.mime?.startsWith("image/") ? "image" : x.mime === "application/pdf" ? "pdf" : "text",
    }));
}
