import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { downloadSchema, paymentFieldsSchema, recordPaymentSchema } from "./contract/index.ts";
import { amountInWords, financialYear, receiptNumber } from "./receipts.ts";

it("numbers by Indian financial year and never truncates", () => {
  expect(financialYear("2027-03-31")).toBe("2026-27");
  expect(financialYear("2027-04-01")).toBe("2027-28");
  expect(financialYear("2099-12-31")).toBe("2099-00");
  expect(receiptNumber("TMS", "2026-27", 1)).toBe("TMS/2026-27/0001");
  expect(receiptNumber("TMS", "2026-27", 10000)).toBe("TMS/2026-27/10000");
  expect(() => receiptNumber("../", "2026-27", 1)).toThrow();
});
it("writes exact integer paise in Indian English", () => {
  expect(amountInWords(200000)).toBe("Rupees Two Thousand Only");
  expect(amountInWords(101)).toBe("Rupee One and One Paisa Only");
  expect(amountInWords(17)).toBe("Rupees Zero and Seventeen Paise Only");
  expect(amountInWords(2147483647)).toBe(
    "Rupees Two Crore Fourteen Lakh Seventy Four Thousand Eight Hundred Thirty Six and Forty Seven Paise Only",
  );
  for (const n of [-1, 0.01, 2147483648]) expect(() => amountInWords(n)).toThrow();
});
it("validates both payment entry points and download destinations", () => {
  const cash = { amountPaise: 1, mode: "cash", paidOn: "2028-02-29" };
  const ids = { enrollmentId: randomUUID(), clientRequestId: randomUUID() };
  for (const invalid of [
    { amountPaise: 0 },
    { amountPaise: 1.5 },
    { amountPaise: 2147483648 },
    { paidOn: "2027-02-29" },
    { upiRef: "ref" },
    { schoolId: randomUUID() },
    { note: " " },
    { note: "a".repeat(501) },
  ]) {
    expect(paymentFieldsSchema.safeParse({ ...cash, ...invalid }).success).toBe(false);
    expect(recordPaymentSchema.safeParse({ ...cash, ...invalid, ...ids }).success).toBe(false);
  }
  expect(recordPaymentSchema.parse({ ...cash, ...ids, mode: "upi", upiRef: "  ABC " }).upiRef).toBe(
    "ABC",
  );
  expect(
    downloadSchema.safeParse({
      kind: "s3",
      url: "http://example.test",
      filename: "x.pdf",
      expiresAt: "2026-01-01T00:00:00Z",
    }).success,
  ).toBe(false);
});
