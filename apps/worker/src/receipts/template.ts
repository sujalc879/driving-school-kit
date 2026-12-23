import { readFileSync } from "node:fs";
import { validatedLogo } from "@ds/integrations/storage";
import { amountInWords, formatDate, formatINR, formatTime, istDate } from "@ds/shared";
import type { ReceiptInput } from "@ds/shared/contract";

export type ReceiptDocument = ReceiptInput & {
  receiptNo: string;
  paidOn: string;
  mode: "cash" | "upi";
  upiRef: string | null;
  amountPaise: number;
} & ({ kind: "original" } | { kind: "void"; voidedAt: string; voidReason: string });

const fonts = [
  ["Noto Sans", "noto-sans-latin"],
  ["Noto Sans Ext", "noto-sans-latin-ext"],
  ["Noto Sans Devanagari", "noto-sans-devanagari-devanagari"],
]
  .flatMap(([family, file]) =>
    [400, 700].map((weight) => {
      const path = new URL(`../../assets/fonts/${file}-${weight}-normal.woff2`, import.meta.url);
      const data = readFileSync(path, "base64");
      return `@font-face { font-family: "${family}"; font-weight: ${weight};
      src: url(data:font/woff2;base64,${data}) format("woff2"); }`;
    }),
  )
  .join("\n");

function escapeText(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function logoImage(logo: Uint8Array | null) {
  if (!logo) return "";
  const mime = logo[0] === 0x89 ? "image/png" : "image/jpeg";
  if (!validatedLogo(logo, mime)) throw new Error("Invalid receipt logo");
  return `<img alt="School logo" src="data:${mime};base64,${Buffer.from(logo).toString("base64")}">`;
}

function reversal(doc: ReceiptDocument) {
  if (doc.kind !== "void") return "";
  const day = formatDate(istDate(new Date(doc.voidedAt)));
  return `<div class="watermark">VOID</div>
    <aside>
      <strong>VOID &nbsp; / &nbsp; Reversed on ${day} at ${formatTime(doc.voidedAt)} IST</strong>
      <div>Reason &mdash; ${escapeText(doc.voidReason)}</div>
    </aside>`;
}

export function receiptHtml(doc: ReceiptDocument, logo: Uint8Array | null) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'">
  <title>Payment receipt</title>
  <style>
    ${fonts}
    @page { size: A4; margin: 15mm 16mm; }
    body {
      margin: 0;
      font: 15px/1.45 "Noto Sans", "Noto Sans Ext", "Noto Sans Devanagari", sans-serif;
      color: #162b39;
      overflow-wrap: anywhere;
      font-variant-numeric: tabular-nums;
      -webkit-print-color-adjust: exact;
    }
    header, section, aside, table { break-inside: avoid; }
    header { display: flex; gap: 18px; align-items: center; padding: 22px 0; border-top: 6px solid #116c68; }
    img { width: 72px; height: 72px; object-fit: contain; }
    h1 { font-size: 1.45em; margin: 0; }
    address { color: #475e6b; font-size: .9em; font-style: normal; margin-top: 4px; }
    .title { padding: 14px 0; border-block: 1px solid #cad7df; display: flex; justify-content: space-between; align-items: baseline; }
    h2 { font-size: 1.25em; margin: 0; }
    .number { font-weight: 700; color: #116c68; }
    aside { background: #fcecea; color: #942d2d; padding: 12px 16px; margin-top: 16px; }
    .watermark { position: fixed; top: 50%; left: 50%; transform: translate(-50%,-50%) rotate(-30deg);
      white-space: nowrap; color: #b01c24; opacity: .16; font-size: 10em; font-weight: 700; letter-spacing: .08em; }
    dl { display: grid; grid-template-columns: 1fr 1fr; gap: 16px 30px; margin: 24px 0; }
    dt, .label { font-size: .8em; font-weight: 700; text-transform: uppercase; letter-spacing: .07em; color: #475e6b; }
    dd { margin: 3px 0 0; }
    .reference { grid-column: 1 / -1; }
    .amount { padding: 18px 22px; border-left: 5px solid #116c68; background: #e9f5f2; }
    .amount strong { display: block; font-size: 2em; color: #115451; }
    table { border-collapse: collapse; width: 100%; }
    caption { text-align: left; margin: 24px 0 6px; font-weight: 700; }
    th, td { border-bottom: 1px solid #d9e3e8; padding: 10px 0; }
    th { text-align: left; font-weight: 400; }
    td { text-align: right; }
    tfoot th, tfoot td { border: none; font-weight: 700; color: #115451; font-size: 1.12em; }
  </style>
</head>
<body>
  <header>
    ${logoImage(logo)}
    <div>
      <h1>${escapeText(doc.schoolName)}</h1>
      ${doc.address ? `<address>${escapeText(doc.address)}</address>` : ""}
    </div>
  </header>
  <section class="title"><h2>Payment receipt</h2><span class="number">${escapeText(doc.receiptNo)}</span></section>
  ${reversal(doc)}
  <section>
    <dl>
      <div><dt>Student</dt><dd>${escapeText(doc.studentName)}</dd></div>
      <div><dt>Course</dt><dd>${escapeText(doc.courseName)}</dd></div>
      <div><dt>Payment date</dt><dd>${escapeText(formatDate(doc.paidOn))}</dd></div>
      <div><dt>Payment mode</dt><dd>${doc.mode === "cash" ? "Cash" : "UPI"}</dd></div>
      ${doc.upiRef ? `<div class="reference"><dt>UPI reference</dt><dd>${escapeText(doc.upiRef)}</dd></div>` : ""}
    </dl>
  </section>
  <section class="amount">
    <div class="label">${doc.kind === "void" ? "Original amount" : "Amount received"}</div>
    <strong>${formatINR(doc.amountPaise)}</strong>
    ${amountInWords(doc.amountPaise)}
  </section>
  <table>
    <caption>${doc.kind === "void" ? "Original figures at issue" : "Fee summary at issue"}</caption>
    <tbody>
      <tr><th>Course fee</th><td>${formatINR(doc.feePaise)}</td></tr>
      <tr><th>Discount</th><td>${formatINR(doc.discountPaise)}</td></tr>
      <tr><th>Net fee</th><td>${formatINR(doc.feePaise - doc.discountPaise)}</td></tr>
      <tr><th>Total paid</th><td>${formatINR(doc.paidPaise)}</td></tr>
    </tbody>
    <tfoot><tr><th>Balance due</th><td>${formatINR(doc.balancePaise)}</td></tr></tfoot>
  </table>
</body>
</html>`;
}
