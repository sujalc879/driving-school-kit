const dayMs = 86_400_000;
export const dateOnly = (date: Date) => date.toISOString().slice(0, 10);
export const istDate = (at: Date) => dateOnly(new Date(at.getTime() + 330 * 60000));
export const istInstant = (date: string, time = "00:00") => new Date(`${date}T${time}:00+05:30`);
export const addDays = (date: string, n: number) =>
  dateOnly(new Date(Date.parse(date) + n * dayMs));
export const weekday = (date: string) => new Date(date).getUTCDay() || 7;
export function isMinor(dob: string, admissionDate: string) {
  const years = Number(admissionDate.slice(0, 4)) - Number(dob.slice(0, 4));
  return years < 18 || (years === 18 && admissionDate.slice(5) < dob.slice(5));
}
export function workingDates(
  from: string,
  weekdays: readonly number[],
  holidays: readonly string[],
  count: number,
) {
  if (!weekdays.some((d) => Number.isInteger(d) && d >= 1 && d <= 7))
    throw new Error("Choose working days");
  const skip = new Set(holidays),
    dates: string[] = [];
  for (let day = from; dates.length < count; day = addDays(day, 1)) {
    if (weekdays.includes(weekday(day)) && !skip.has(day)) dates.push(day);
  }
  return dates;
}
const months = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
export function formatDate(date: string) {
  return [date.slice(8, 10), months[Number(date.slice(5, 7)) - 1], date.slice(0, 4)].join(" ");
}
export function formatSlot(time: string) {
  const hour = Number(time.slice(0, 2));
  return (hour % 12 || 12) + time.slice(2, 5) + (hour >= 12 ? " PM" : " AM");
}
export function formatTime(instant: string) {
  return formatSlot(new Date(Date.parse(instant) + 330 * 60000).toISOString().slice(11, 16));
}
