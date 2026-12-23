import { PDFParse } from "pdf-parse";
import { afterAll, expect, it } from "vitest";
import { closePdfBrowser, renderPdf } from "./pdf.js";
import { type ReceiptDocument, receiptHtml } from "./template.js";

afterAll(closePdfBrowser);
const original = {
  version: 1,
  origin: "payment",
  schoolName: "Test Motor School",
  address: "21 Practice Road, Kolhapur, Maharashtra",
  studentName: "Ravi राज",
  courseName: "Beginner LMV",
  feePaise: 650000,
  discountPaise: 50000,
  paidPaise: 200000,
  balancePaise: 400000,
  receiptNo: "TMS/2026-27/0001",
  paidOn: "2027-01-04",
  mode: "cash",
  upiRef: null,
  amountPaise: 200000,
  kind: "original",
} as const satisfies ReceiptDocument;
// A 64 × 64 synthetic PNG divided into two solid triangles.
const logo = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAABHUlEQVR42u3P2Q0CQQwE0QmDIMiIb9IjL7IACYljd3YOj+3ulpAqgHrlfjtLV/4AZKfLtUjfCwNe96qA970k4PteD7C5FwPs75UA1XsZwNG9BqBxLwBo37MDuvfUgJF7XsDgPSlg/J4RMHVPB5i95wIY7okAtnsWgPmeArByjwcs3oMB6/dIgMs9DOB1jwE43gMAvvfZAPf7VEDEfR4g6D4JEHefAQi9DwdE38cCEu4DATn3UYC0+xBA5r0/IPneGZB/7wmA3LsBUPc+AOC9AwB7vwqA3y8BGO7tAJJ7I4Dn3gKgup8GsN3PAQjvJwCc96MA2vshAPN9H0B+3wHw37cAEveHAJX7OkDovgLQut8C5O5/AIr3H4Do/RPwANolMHGiAWTlAAAAAElFTkSuQmCC",
  "base64",
);
const reversed = {
  ...original,
  kind: "void",
  voidReason: "Wrong amount",
  voidedAt: "2027-01-04T20:45:00.000Z",
} as const;

async function inspect(bytes: Uint8Array) {
  const pdf = new PDFParse({ data: new Uint8Array(bytes) });
  try {
    const { total, text } = await pdf.getText();
    const { pages } = await pdf.getImage({ imageThreshold: 1 });
    expect(total).toBe(1);
    return { text: text.replace(/\s+/g, " "), images: pages[0]?.images.length };
  } finally {
    await pdf.destroy();
  }
}

it("embeds local fonts and branding, prints original totals and marks only the VOID copy", async () => {
  // An original may render after the payment has already been voided.
  const snapshot = { ...reversed, kind: "original" as const, note: "private note" };
  const [payment, reversal] = await Promise.all([
    renderPdf(snapshot, logo),
    renderPdf(reversed, logo),
  ]);
  const raw = Buffer.from(payment).toString("latin1");
  expect(raw).toContain("NotoSans-Bold");
  expect(raw).toContain("NotoSansDevanagari-Regular");
  const first = await inspect(payment);
  const second = await inspect(reversal);
  for (const { text, images } of [first, second]) {
    expect(images).toBe(1);
    for (const value of [
      original.schoolName,
      original.address,
      original.receiptNo,
      original.studentName,
      original.courseName,
      "04 Jan 2027",
      "Cash",
      "₹2,000",
      "Rupees Two Thousand Only",
      "Course fee ₹6,500",
      "Discount ₹500",
      "Net fee ₹6,000",
      "Total paid ₹2,000",
      "Balance due ₹4,000",
    ])
      expect(text).toContain(value);
  }
  expect(first.text).not.toMatch(/VOID|Wrong amount|private note|UPI/);
  expect(second.text.match(/VOID/g)).toHaveLength(2); // Reversal heading and watermark.
  expect(second.text).toContain("Reversed on 05 Jan 2027 at 2:15 AM IST");
  expect(second.text).toContain("Wrong amount");
  expect(second.text).toContain("Original figures at issue");
}, 30_000);

it("fits long names, UPI reference, address and crore amounts with paise on A4", async () => {
  const max = 2147483647;
  const bytes = await renderPdf(
    {
      ...reversed,
      schoolName: "M".repeat(120),
      address: "K".repeat(500),
      studentName: "R".repeat(120),
      courseName: "C".repeat(120),
      voidReason: "V".repeat(120),
      mode: "upi",
      upiRef: "U".repeat(120),
      amountPaise: max,
      feePaise: max,
      discountPaise: 0,
      paidPaise: max,
      balancePaise: 0,
    },
    null,
  );
  const { text, images } = await inspect(bytes);
  expect(images).toBe(0);
  const compact = text.replaceAll(" ", "");
  for (const letter of "MRCVU") expect(compact).toContain(letter.repeat(120));
  expect(compact).toContain("K".repeat(500));
  // Linux PDF extraction may insert spaces inside letter-spaced headings.
  expect(compact).toContain("UPIREFERENCE");
  expect(text).toContain("₹2,14,74,836.47");
  expect(text).toContain("Two Crore Fourteen Lakh");
  expect(text).toContain("Forty Seven Paise Only");
  expect(text).toContain("Balance due ₹0");
}, 30_000);

it("treats all school and payment text as plain text", () => {
  const attack = '<img src="https://example.invalid/logo"><script>alert(1)</script>&';
  const html = receiptHtml(
    {
      ...reversed,
      address: attack,
      schoolName: attack,
      courseName: attack,
      studentName: attack,
      voidReason: attack,
      mode: "upi",
      upiRef: attack,
    },
    null,
  );
  expect(html).not.toMatch(/<img|<script/);
  expect(html.match(/&lt;img/g)).toHaveLength(6);
  expect(html).toContain("default-src 'none'");
});

it("rejects invalid logo types and fails when a stored image cannot decode", async () => {
  await expect(renderPdf(original, Buffer.from("<svg/>"))).rejects.toThrow("Invalid receipt logo");
  const broken = Buffer.concat([logo.subarray(0, 32), logo.subarray(-12)]);
  await expect(renderPdf(original, broken)).rejects.toThrow();
}, 30_000);
