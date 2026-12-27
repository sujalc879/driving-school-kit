import { addDays, feeRange, financialYear, formatDate } from "@ds/shared";
import { dateSchema, type Period, periodSchema } from "@ds/shared/contract";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Button, styles } from "../../ui/forms";
import { ui } from "../ui";

type Mode = Period["view"];
const views = { monthly: "Monthly", quarterly: "Quarterly", yearly: "Yearly" } as const;
const modes: Mode[] = ["monthly", "quarterly", "yearly"];

export function periodFor(day: string, view: Mode): Period {
  if (view === "monthly") return { view, period: day.slice(0, 7) };
  const fy = financialYear(day);
  const quarter = 1 + Math.floor(((Number(day.slice(5, 7)) + 8) % 12) / 3);
  return { view, period: view === "yearly" ? fy : `${fy}-Q${quarter}` };
}

function titleOf({ view, period }: Period) {
  if (view === "monthly") return formatDate(`${period}-01`).slice(3);
  if (view === "quarterly") return `${period.slice(-2)} · FY ${period.slice(0, 7)}`;
  return `FY ${period}`;
}

type PickerProps = {
  selection: Period;
  today: string;
  choose: (next: Period) => void;
};
export function PeriodPicker({ selection, today, choose }: PickerProps) {
  const { view } = selection;
  const { start, endExclusive } = feeRange(selection);
  const [expanded, expand] = useState(false);
  function select(next: Period) {
    expand(false);
    choose(next);
  }
  function step(direction: "Previous" | "Next") {
    const earlier = direction === "Previous";
    const date = earlier ? addDays(start, -1) : endExclusive;
    const next = dateSchema.safeParse(date).success
      ? periodSchema.safeParse(periodFor(date, view)).data
      : undefined;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${direction} ${view === "monthly" ? "month" : view === "quarterly" ? "quarter" : "year"}`}
        disabled={!next}
        style={[picker.step, !next && styles.disabled]}
        onPress={() => next && select(next)}
      >
        <Text style={picker.arrow}>{earlier ? "‹" : "›"}</Text>
      </Pressable>
    );
  }
  return (
    <View style={picker.frame}>
      <View style={picker.row}>
        <View style={picker.tabs}>
          {modes.map((mode) => (
            <Pressable
              key={mode}
              accessibilityRole="tab"
              aria-selected={mode === view}
              style={[picker.tab, mode === view && ui.selected]}
              onPress={() => select(periodFor(start, mode))}
            >
              <Text style={[styles.label, mode === view && picker.active]}>{views[mode]}</Text>
            </Pressable>
          ))}
        </View>
        <View style={picker.strip}>
          {step("Previous")}
          <Pressable
            style={picker.period}
            accessibilityRole="button"
            aria-expanded={expanded}
            onPress={() => expand(!expanded)}
          >
            <Text style={styles.label}>
              {titleOf(selection)} {expanded ? "▴" : "▾"}
            </Text>
          </Pressable>
          {step("Next")}
        </View>
        <Text style={ui.muted}>
          {formatDate(start)} – {formatDate(addDays(endExclusive, -1))}
        </Text>
      </View>
      {expanded && <ChoosePeriod selection={selection} today={today} choose={select} />}
    </View>
  );
}

function ChoosePeriod({ selection, today, choose }: PickerProps) {
  const { view, period } = selection;
  const [year, setYear] = useState(Number(financialYear(feeRange(selection).start).slice(0, 4)));
  const forYear = (y: number) => periodFor(`${String(y).padStart(4, "0")}-04-01`, "yearly");
  const annual = forYear(year);
  const dates = feeRange(annual).buckets;
  const options =
    view === "yearly"
      ? Array.from({ length: 5 }, (_, i) => year - 2 + i)
          .filter((y) => y > 0 && y < 9998)
          .map(forYear)
      : dates
          .filter((_, i) => view === "monthly" || i % 3 === 0)
          .map((date) => periodFor(date, view));
  const step = view === "yearly" ? 5 : 1;
  return (
    <View style={[styles.card, { padding: 12 }]}>
      <View style={picker.row}>
        <Button
          secondary
          label="‹ Earlier"
          disabled={year === 1}
          onPress={() => setYear(Math.max(1, year - step))}
        />
        <Text style={styles.label}>{view === "yearly" ? "Financial year" : titleOf(annual)}</Text>
        <Button
          secondary
          label="Later ›"
          disabled={year === 9997}
          onPress={() => setYear(Math.min(9997, year + step))}
        />
      </View>
      <View style={styles.row}>
        {options.map((option) => {
          const selected = period === option.period;
          const { start, endExclusive } = feeRange(option);
          return (
            <Pressable
              key={option.period}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              aria-pressed={selected}
              style={[ui.choice, selected && ui.selected]}
              onPress={() => choose(option)}
            >
              <Text style={[styles.label, selected && picker.active]}>
                {view === "quarterly"
                  ? `${option.period.slice(-2)} · ${formatDate(start).slice(3, 6)}–${formatDate(addDays(endExclusive, -1)).slice(3)}`
                  : titleOf(option)}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Button
        label={
          view === "monthly"
            ? "This month"
            : view === "quarterly"
              ? "This quarter"
              : "This financial year"
        }
        secondary
        onPress={() => choose(periodFor(today, view))}
      />
    </View>
  );
}

const picker = StyleSheet.create({
  frame: { gap: 12 },
  active: { color: "#fff", textDecorationLine: "underline" },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12 },
  tabs: {
    flexDirection: "row",
    flexWrap: "wrap",
    borderRadius: 12,
    padding: 4,
    backgroundColor: "#deede6",
  },
  tab: { minHeight: 48, paddingHorizontal: 10, justifyContent: "center", borderRadius: 9 },
  strip: { flexDirection: "row", alignItems: "center", gap: 6 },
  period: {
    minHeight: 48,
    justifyContent: "center",
    alignItems: "center",
    minWidth: 146,
    paddingHorizontal: 4,
  },
  step: {
    minHeight: 48,
    minWidth: 48,
    borderRadius: 12,
    borderColor: "#b6d1c4",
    borderWidth: 1,
    backgroundColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
  },
  arrow: { fontSize: 28, color: "#155844", fontWeight: "600" },
});
