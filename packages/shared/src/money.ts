export function parsePaise(input: string) {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(input.trim());
  if (!match) throw new Error("Enter rupees with at most two decimal places");
  const amount = Number(match[1] + (match[2] ?? "").padEnd(2, "0"));
  if (amount > 2147483647) throw new Error("Amount too large");
  return amount;
}
export function rupeeText(paise: number) {
  if (!Number.isSafeInteger(paise) || paise < 0) throw new Error("Invalid amount");
  return (
    String(Math.trunc(paise / 100)) +
    (paise % 100 ? `.${String(paise % 100).padStart(2, "0")}` : "")
  );
}
export function formatINR(paise: number) {
  const [whole, fraction] = rupeeText(paise).split(".");
  return `₹${Number(whole).toLocaleString("en-IN")}${fraction ? `.${fraction}` : ""}`;
}
