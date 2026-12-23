import { dateSchema } from "./contract/owner.ts";

export function financialYear(paidOn: string) {
  dateSchema.parse(paidOn);
  const start = Number(paidOn.slice(0, 4)) - (paidOn.slice(5, 7) < "04" ? 1 : 0);
  return `${String(start).padStart(4, "0")}-${String(start + 1)
    .padStart(2, "0")
    .slice(-2)}`;
}

export function receiptNumber(prefix: string, fy: string, sequence: number) {
  if (
    !/^[A-Za-z0-9-]{1,16}$/.test(prefix) ||
    !/^\d{4}-\d{2}$/.test(fy) ||
    !Number.isSafeInteger(sequence) ||
    sequence < 1
  )
    throw new Error("Invalid receipt number");
  return `${prefix}/${fy}/${String(sequence).padStart(4, "0")}`;
}

const units =
  "Zero One Two Three Four Five Six Seven Eight Nine Ten Eleven Twelve Thirteen Fourteen Fifteen Sixteen Seventeen Eighteen Nineteen".split(
    " ",
  );
const tens = "Zero Ten Twenty Thirty Forty Fifty Sixty Seventy Eighty Ninety".split(" ");
const groups = [
  [10000000, "Crore"],
  [100000, "Lakh"],
  [1000, "Thousand"],
  [100, "Hundred"],
] as const;

function words(n: number): string {
  for (const [size, label] of groups) {
    if (n >= size)
      return `${words(Math.trunc(n / size))} ${label}${n % size ? ` ${words(n % size)}` : ""}`;
  }
  if (n < 20) return units[n] ?? "";
  return `${tens[Math.trunc(n / 10)]}${n % 10 ? ` ${words(n % 10)}` : ""}`;
}

export function amountInWords(amountPaise: number) {
  if (!Number.isInteger(amountPaise) || amountPaise < 0 || amountPaise > 2147483647)
    throw new Error("Invalid amount");
  const rupees = Math.trunc(amountPaise / 100),
    paise = amountPaise % 100;
  const whole = `${rupees === 1 ? "Rupee" : "Rupees"} ${words(rupees)}`;
  return `${whole}${paise ? ` and ${words(paise)} ${paise === 1 ? "Paisa" : "Paise"}` : ""} Only`;
}
