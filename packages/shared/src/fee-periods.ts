import { addDays } from "./calendar.ts";
import { financialYear } from "./receipts.ts";

type Selection = { view: "monthly" | "quarterly" | "yearly"; period: string };
export type Range = { start: string; endExclusive: string; buckets: string[] };

// Use month offsets rather than timestamps, including Q4 of the following calendar year.
function monthStart(year: number, month: number) {
  return `${String(year + Math.floor(month / 12)).padStart(4, "0")}-${String((month % 12) + 1).padStart(2, "0")}-01`;
}

export function validPeriod({ view, period }: Selection) {
  const year = Number(period.slice(0, 4));
  if (!Number.isInteger(year) || year < 1 || year > 9998) return false;
  if (view === "monthly") return /^\d{4}-(0[1-9]|1[0-2])$/.test(period) && period !== "9998-12";
  if (year === 9998 || !/^\d{4}-\d{2}(-Q[1-4])?$/.test(period)) return false;
  const fy = financialYear(monthStart(year, 3));
  return view === "yearly" ? period === fy : period.length === 10 && period.startsWith(`${fy}-Q`);
}

export function feeRange(selection: Selection): Range {
  if (!validPeriod(selection)) throw new Error("Invalid fee period");
  const { view, period } = selection;
  const year = Number(period.slice(0, 4));
  const first =
    view === "monthly"
      ? Number(period.slice(5)) - 1
      : view === "quarterly"
        ? Number(period.slice(-1)) * 3
        : 3;
  const length = view === "monthly" ? 1 : view === "quarterly" ? 3 : 12;
  const start = monthStart(year, first);
  const endExclusive = monthStart(year, first + length);
  const buckets: string[] = [];
  if (view === "monthly") {
    for (let day = start; day < endExclusive; day = addDays(day, 1)) buckets.push(day);
  } else {
    for (let i = 0; i < length; i++) buckets.push(monthStart(year, first + i));
  }
  return { start, endExclusive, buckets };
}
