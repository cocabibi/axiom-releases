/** Attachment helpers — images plus PDFs/text docs (LearnHarness-style bring-your-files). */

type PdfDoc = {
  numPages: number;
  getPage: (n: number) => Promise<{
    getViewport: (opts: { scale: number }) => { width: number; height: number };
    render: (opts: { canvasContext: CanvasRenderingContext2D; viewport: { width: number; height: number } }) => { promise: Promise<void> };
    getTextContent: () => Promise<{ items: Array<{ str?: string }> }>;
  }>;
};

export const IMAGE_EXT = /\.(png|jpe?g|webp|gif|bmp|avif|heic|heif)$/i;
export const DOC_EXT = /\.(pdf|txt|md|markdown|csv|tex|json)$/i;

export function isPdf(file: File): boolean {
  return file.type === "application/pdf" || /\.pdf$/i.test(file.name || "");
}

export function isTextDoc(file: File): boolean {
  if (isPdf(file)) return false;
  return (
    /^(text\/|application\/(json|csv))$/i.test(file.type || "") ||
    /\.(txt|md|markdown|csv|tex|json)$/i.test(file.name || "")
  );
}

export function isAttachable(file: File): boolean {
  return (
    file.type.startsWith("image/") ||
    isPdf(file) ||
    isTextDoc(file) ||
    (!file.type && (IMAGE_EXT.test(file.name) || DOC_EXT.test(file.name)))
  );
}

export function filesFromList(list: FileList | File[] | null | undefined): File[] {
  return list ? Array.from(list).filter(isAttachable) : [];
}

export const FILE_ACCEPT =
  "image/png,image/jpeg,image/webp,image/gif,image/*,application/pdf,.pdf,text/plain,.txt,.md,.csv,.tex";

export async function readTextDoc(file: File, maxChars = 120_000): Promise<string> {
  let text = await file.text();
  if (text.length > maxChars) text = `${text.slice(0, maxChars)}\n\n[truncated]`;
  return text;
}

/** Render PDF pages to PNG files (for the existing vision pipeline) and extract text. */
export async function pdfToImages(
  file: File,
  maxPages = 6,
): Promise<{ files: File[]; text: string }> {
  // Desktop build loads pdfjs from the CDN ESM build at runtime.
  const pdfjs = await (Function(
    'return import("https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/+esm")',
  )() as Promise<{
    GlobalWorkerOptions: { workerSrc: string };
    getDocument: (opts: { data: ArrayBuffer }) => { promise: Promise<PdfDoc> };
  }>);
  pdfjs.GlobalWorkerOptions.workerSrc =
    "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const files: File[] = [];
  const pages: string[] = [];
  const n = Math.min(pdf.numPages, maxPages);
  for (let i = 1; i <= n; i++) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale: 1.4 });
    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");
    await page.render({ canvasContext: ctx, viewport }).promise;
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("PDF page encode failed"))), "image/png"),
    );
    const text = (await page.getTextContent()).items
      .map((it: { str?: string }) => it.str ?? "")
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    if (text) pages.push(`Page ${i}: ${text}`);
    const name = file.name
      ? `${file.name.replace(/\.pdf$/i, "")}-p${i}.png`
      : `page-${i}.png`;
    files.push(new File([blob], name, { type: "image/png" }));
  }
  return { files, text: pages.join("\n").slice(0, 100_000) };
}
