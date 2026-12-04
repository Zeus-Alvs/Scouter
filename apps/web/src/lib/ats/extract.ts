import { extractText } from "unpdf";

export interface ExtractedPdfContent {
  text: string;
  pageCount: number;
}

export async function extractPdfText(pdfBuffer: Buffer | Uint8Array): Promise<ExtractedPdfContent> {
  const bytes =
    pdfBuffer instanceof Uint8Array ? new Uint8Array(pdfBuffer) : new Uint8Array(pdfBuffer);
  const result = await extractText(bytes, { mergePages: true });

  const text = Array.isArray(result.text) ? result.text.join("\n") : result.text;
  return {
    text: text.trim(),
    pageCount: result.totalPages,
  };
}
