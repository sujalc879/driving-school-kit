import { addDays, formatDate, formatTime, istDate, weekday } from "@ds/shared";
import { dateSchema, scheduleSchema, trainersSchema } from "@ds/shared/contract";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, Text, useWindowDimensions, View } from "react-native";
import { useRows, useSettings } from "../../src/api/hooks/owner";
import { scheduleDays } from "../../src/owner/dates";
import { Choices, More, OwnerPage, State, ui } from "../../src/owner/ui";
import { Button, styles } from "../../src/ui/forms";
export default function Schedule() {
  const { data } = useSettings();
  return (
    <OwnerPage title="Schedule" wide>
      {data && <Calendar today={data.today} readOnly={data.readOnly} />}
    </OwnerPage>
  );
}
function Calendar({ today, readOnly }: { today: string; readOnly: boolean }) {
  const router = useRouter(),
    params = useLocalSearchParams<{ trainerId?: string; date?: string }>();
  const wide = useWindowDimensions().width >= 950;
  const [weekly, setWeekly] = useState(wide),
    [date, setDate] = useState(dateSchema.safeParse(params.date).data ?? today);
  const [trainer, setTrainer] = useState(params.trainerId ?? "");
  const week = weekly && wide;
  const days = scheduleDays(date, week);
  const trainers = useRows("trainers", trainersSchema);
  const rows = useRows(
    `schedule?date=${date}&view=${week ? "week" : "day"}${trainer ? `&trainerId=${encodeURIComponent(trainer)}` : ""}`,
    scheduleSchema,
  );
  const step = week ? 7 : 1;
  return (
    <>
      <View style={styles.row}>
        <Button label="‹ Prev" secondary onPress={() => setDate(addDays(date, -step))} />
        <Button label="Today" secondary onPress={() => setDate(today)} />
        <Button label="Next ›" secondary onPress={() => setDate(addDays(date, step))} />
        {wide && (
          <Button label={week ? "Day view" : "Week view"} onPress={() => setWeekly(!weekly)} />
        )}
      </View>
      <Text style={styles.heading}>
        {formatDate(days[0] ?? date)}
        {week ? ` – ${formatDate(days[6] ?? date)}` : ""}
      </Text>
      <State query={trainers} />
      <Choices
        label="Trainer"
        all="All"
        options={trainers.data ?? []}
        selected={trainer}
        change={setTrainer}
      />
      <More query={trainers} label="trainers" />
      <State query={rows} />
      {rows.hasNextPage && (
        <Text style={ui.muted}>More classes are available. Load the next page below.</Text>
      )}
      <View style={[week && { flexDirection: "row" }, { gap: 8 }]}>
        {days.map((day) => {
          const sessions = rows.data?.filter((r) => istDate(new Date(r.startsAt)) === day);
          return (
            <View key={day} style={[week && { flex: 1 }, { gap: 8 }]}>
              <Pressable
                style={[ui.choice, day === today && ui.selected]}
                onPress={() => {
                  setDate(day);
                  setWeekly(false);
                }}
              >
                <Text style={[styles.label, day === today && ui.light]}>
                  {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][weekday(day) - 1]}{" "}
                  {formatDate(day).slice(0, 6)}
                </Text>
              </Pressable>
              {!rows.hasNextPage && sessions?.length === 0 && (
                <Text style={ui.muted}>No classes</Text>
              )}
              {sessions?.map((s) => (
                <View
                  key={s.id}
                  style={[
                    styles.card,
                    {
                      padding: 10,
                      gap: 6,
                      borderLeftWidth: 4,
                      borderLeftColor: s.status === "needs_attention" ? "#a64416" : "#14624d",
                    },
                  ]}
                >
                  <Pressable
                    accessibilityRole="button"
                    style={{ minHeight: 48, gap: 6 }}
                    onPress={() =>
                      router.push({
                        pathname: "/(owner)/students/[id]",
                        params: { id: s.studentId },
                      })
                    }
                  >
                    <Text style={styles.label}>
                      {formatTime(s.startsAt)} – {formatTime(s.endsAt)}
                    </Text>
                    <Text style={styles.heading}>{s.studentName}</Text>
                    <Text style={styles.text}>{s.trainerName}</Text>
                    <Text style={s.status === "needs_attention" ? styles.error : ui.muted}>
                      {s.status === "needs_attention" ? "Needs attention" : s.status}
                    </Text>
                  </Pressable>
                  {s.status === "scheduled" && day >= today && (
                    <Button
                      label="Reschedule"
                      secondary
                      disabled={readOnly}
                      onPress={() =>
                        router.push({
                          pathname: "/(owner)/class-change/[sessionId]",
                          params: { sessionId: s.id, enrollmentId: s.enrollmentId },
                        })
                      }
                    />
                  )}
                  {s.status === "needs_attention" && (
                    <Button
                      secondary
                      label="Resolve"
                      onPress={() => router.push("/(owner)/home")}
                    />
                  )}
                </View>
              ))}
            </View>
          );
        })}
      </View>
      <More query={rows} label="classes" />
    </>
  );
}
