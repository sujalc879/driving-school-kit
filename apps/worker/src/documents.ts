import { readFileSync } from "node:fs";
import { type Browser, chromium } from "playwright";

export const fonts = [
  ["Noto Sans", "noto-sans-latin"],
  ["Noto Sans Ext", "noto-sans-latin-ext"],
  ["Noto Sans Devanagari", "noto-sans-devanagari-devanagari"],
]
  .flatMap(([family, file]) =>
    [400, 700].map((weight) => {
      const path = new URL(`../assets/fonts/${file}-${weight}-normal.woff2`, import.meta.url);
      const data = readFileSync(path, "base64");
      return `@font-face { font-family: "${family}"; font-weight: ${weight};
      src: url(data:font/woff2;base64,${data}) format("woff2"); }`;
    }),
  )
  .join("\n");

export function escapeText(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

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

export async function printHtml(html: string, singlePage = false): Promise<Uint8Array> {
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
    const scale = await page.evaluate(async (fitPage) => {
      await document.fonts.ready;
      for (const font of document.fonts) {
        if (font.status === "error") throw new Error("Document font unavailable");
      }
      await Promise.all(Array.from(document.images, (image) => image.decode()));
      // Keep the fee table with unusually long names and addresses on the same sheet.
      if (!fitPage) return 1;
      return Math.min(1, Math.max(0.75, (window.innerHeight - 8) / document.body.offsetHeight));
    }, singlePage);
    return await page.pdf({ scale, preferCSSPageSize: true, printBackground: true });
  } finally {
    await page.close();
  }
}
