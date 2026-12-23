import { printHtml } from "../documents.js";
import { type ReceiptDocument, receiptHtml } from "./template.js";

export { closePdfBrowser } from "../documents.js";

export async function renderPdf(
  doc: ReceiptDocument,
  logo: Uint8Array | null,
): Promise<Uint8Array> {
  return printHtml(receiptHtml(doc, logo), true);
}
