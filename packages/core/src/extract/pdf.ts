import { extractText, getDocumentProxy, getMeta } from 'unpdf';

export interface PdfExtraction {
  text: string;
  pages: number;
  title?: string;
  author?: string;
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} 超时`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Extracts plain text and basic metadata from PDF bytes. */
export async function extractPdf(bytes: Uint8Array, timeoutMs = 60_000): Promise<PdfExtraction> {
  // pdf.js takes ownership of the buffer it is given, so hand it a copy
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  try {
    const [extracted, meta] = await withTimeout(
      Promise.all([extractText(pdf, { mergePages: true }), getMeta(pdf).catch(() => null)]),
      timeoutMs,
      'PDF 解析',
    );
    const info = (meta?.info ?? {}) as Record<string, unknown>;
    return { text: extracted.text, pages: extracted.totalPages, title: str(info.Title), author: str(info.Author) };
  } finally {
    await pdf.loadingTask.destroy().catch(() => undefined);
  }
}

export function looksLikePdf(bytes: Uint8Array): boolean {
  return bytes.length > 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46; // %PDF
}
