import { type Browser, chromium } from "playwright";
import { type ReceiptDocument, receiptHtml } from "./template.js";

let browser: Promise<Browser> | undefined;

function getBrowser() {
  if (!browser) {
    const launch = chromium.launch({ handleSIGINT: false, handleSIGTERM: false });
    browser = launch;
    const clear = () => {
      if (browser === launch) browser = undefined;
    };
    launch.then((instance) => instance.once("disconnected", clear), clear);
  }
  return browser;
}

export async function closePdfBrowser() {
  const instance = browser;
  browser = undefined;
  if (instance) await (await instance).close();
}

export async function renderPdf(
  doc: ReceiptDocument,
  logo: Uint8Array | null,
): Promise<Uint8Array> {
  const html = receiptHtml(doc, logo);
  const instance = await getBrowser();
  // Browser.newPage creates an isolated context that closes with its page.
  const page = await instance.newPage({
    // A4 printable area (178 × 267 mm at 96 CSS pixels/inch).
    viewport: { width: 672, height: 1009 },
    javaScriptEnabled: false,
    offline: true,
    serviceWorkers: "block",
  });
  try {
    await page.route("**/*", (route) => route.abort());
    await page.setContent(html);
    const scale = await page.evaluate(async () => {
      await document.fonts.ready;
      for (const font of document.fonts) {
        if (font.status === "error") throw new Error("Receipt font unavailable");
      }
      await Promise.all(Array.from(document.images, (image) => image.decode()));
      // Keep the fee table with unusually long names and addresses on the same sheet.
      return Math.min(1, Math.max(0.75, (window.innerHeight - 8) / document.body.offsetHeight));
    });
    return await page.pdf({ scale, preferCSSPageSize: true, printBackground: true });
  } finally {
    await page.close();
  }
}
