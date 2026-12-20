import { addDays, weekday } from "@ds/shared";
export function scheduleDays(date: string, week: boolean) {
  return week ? Array.from({ length: 7 }, (_, i) => addDays(date, 1 - weekday(date) + i)) : [date];
}
