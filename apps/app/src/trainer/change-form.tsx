import { formatDate, formatSlot, formatTime, istDate } from "@ds/shared";
import {
  type Change,
  type ClassCard,
  changeSchema,
  dateSchema,
  shortText,
} from "@ds/shared/contract";
import { zodResolver } from "@hookform/resolvers/zod";
import { randomUUID } from "expo-crypto";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { Text, View } from "react-native";
import { useChangeSlots, useClassActions } from "../api/hooks/class-actions";
import { Choice, State, ui } from "../owner/ui";
import { Button, Field, Notice, styles } from "../ui/forms";
import { Call } from "./common";

type Item = Pick<ClassCard, "name" | "phone" | "startsAt" | "sessionId">;
type Mode = Change["action"];
const labels = { move: "Move this class", daily: "Change daily time", cancel: "Cancel this class" };
const periods = ["Night", "Morning", "Afternoon", "Evening"];
const periodOf = (time: string) => Math.floor(Number(time.slice(0, 2)) / 6);

export function ChangeForm({
  item,
  initial = "move",
  attention = false,
  close,
}: {
  item: Item;
  initial?: Mode;
  attention?: boolean;
  close: () => void;
}) {
  const [mode, setMode] = useState<Mode>(initial);
  const [period, setPeriod] = useState(1);
  const [contacted, setContacted] = useState(false);
  const defaults = (action: Mode) => {
    const source = { expectedStartsAt: item.startsAt };
    const day = istDate(new Date(item.startsAt));
    if (action === "cancel") return { ...source, action, reason: "", cause: "manual" as const };
    if (action === "daily") return { ...source, action, effectiveOn: day, slotStart: "" };
    return { ...source, action, date: day, slotStart: "" };
  };
  const {
    control,
    watch,
    reset,
    setValue,
    handleSubmit,
    formState: { errors },
  } = useForm<Change>({
    resolver: zodResolver(changeSchema),
    defaultValues: defaults(mode),
  });
  const date = watch(mode === "daily" ? "effectiveOn" : "date") ?? "";
  const slotStart = watch("slotStart");
  const cause = watch("cause");
  const reason = watch("reason");
  const slots = useChangeSlots(item.sessionId, mode, date);
  const expectedSlot = watch("expectedSlot");
  const dailyChanged =
    mode === "daily" && slots.data && (slots.data.effectiveSlot ?? "") !== expectedSlot;
  useEffect(() => {
    if (!dailyChanged) return;
    setValue("slotStart", "");
    setValue("expectedSlot", slots.data?.effectiveSlot ?? "");
    setContacted(false);
  }, [dailyChanged, slots.data?.effectiveSlot, setValue]);
  const validDate = dateSchema.safeParse(date).success;
  const available = validDate ? (slots.data?.slotStarts ?? []) : [];
  const times = available.filter((t) => periodOf(t) === period);
  const action = useClassActions();
  const ready =
    mode === "cancel"
      ? shortText.safeParse(reason).success
      : (mode !== "daily" || !!expectedSlot) &&
        !dailyChanged &&
        !slots.isFetching &&
        !slots.error &&
        available.includes(slotStart);
  const save = handleSubmit((values) =>
    action.run(async () => {
      if (!ready || !values.contacted) return;
      await action.change(item.sessionId, values);
      close();
    }),
  );
  function resetTime() {
    setValue("slotStart", "");
    setContacted(false);
  }
  return (
    <>
      <View style={styles.card}>
        <Text style={styles.heading}>{item.name}</Text>
        <Text style={styles.text}>
          {formatDate(istDate(new Date(item.startsAt)))} · {formatTime(item.startsAt)}
        </Text>
        <Text style={styles.label}>Call the student to agree on the change.</Text>
        <Call phone={item.phone} />
      </View>
      <View style={styles.row}>
        {(["move", "cancel", "daily"] as const).map((m) =>
          attention && m === "daily" ? null : (
            <Choice
              key={m}
              label={labels[m]}
              selected={mode === m}
              disabled={action.pending}
              onPress={() => {
                setMode(m);
                setContacted(false);
                reset(defaults(m));
              }}
            />
          ),
        )}
      </View>
      {mode === "cancel" ? (
        <>
          <Text style={styles.label}>Cancellation cause</Text>
          <View style={styles.row}>
            <Choice
              selected={cause === "manual"}
              label="Other"
              disabled={action.pending}
              onPress={() => {
                setValue("cause", "manual");
                setContacted(false);
              }}
            />
            <Choice
              selected={cause === "trainer_unavailable"}
              label="Trainer unavailable"
              disabled={action.pending}
              onPress={() => {
                setValue("cause", "trainer_unavailable");
                setContacted(false);
              }}
            />
          </View>
          <Field
            control={control}
            name="reason"
            label="Reason"
            maxLength={120}
            editable={!action.pending}
            onChangeText={() => setContacted(false)}
          />
        </>
      ) : (
        <>
          <Field
            control={control}
            key={mode}
            name={mode === "daily" ? "effectiveOn" : "date"}
            label={mode === "daily" ? "Starting on (YYYY-MM-DD)" : "New date (YYYY-MM-DD)"}
            maxLength={10}
            onChangeText={resetTime}
            editable={!action.pending}
          />
          {validDate ? (
            <State query={slots} />
          ) : (
            <Notice message="Enter a valid date as YYYY-MM-DD." />
          )}
          {mode === "daily" && slots.data && !slots.data.effectiveSlot && (
            <Notice message="Could not confirm the current daily time. Refresh and try again." />
          )}
          {validDate &&
            slots.data &&
            !slots.error &&
            (available.length ? (
              <>
                {mode === "daily" && slots.data.effectiveSlot && (
                  <Text style={styles.text}>
                    Current daily time · {formatSlot(slots.data.effectiveSlot)}
                  </Text>
                )}
                <Text style={styles.heading}>Free times · IST</Text>
                <View style={styles.row}>
                  {periods.map((p, i) => (
                    <Choice
                      key={p}
                      label={p}
                      selected={period === i}
                      disabled={action.pending || !available.some((t) => periodOf(t) === i)}
                      onPress={() => {
                        setPeriod(i);
                        resetTime();
                      }}
                    />
                  ))}
                </View>
                <View style={styles.row}>
                  {times.map((t) => (
                    <Choice
                      key={t}
                      label={formatSlot(t)}
                      selected={slotStart === t}
                      disabled={action.pending}
                      onPress={() => {
                        setValue("slotStart", t);
                        setContacted(false);
                      }}
                    />
                  ))}
                  {!times.length && <Text style={ui.muted}>Choose another part of the day.</Text>}
                </View>
                {!!slotStart && !available.includes(slotStart) && (
                  <Notice message="That time is no longer free. Choose another." />
                )}
              </>
            ) : (
              <Notice message="No free times. Try another working day." />
            ))}
        </>
      )}
      <View style={styles.card}>
        {ready && mode !== "cancel" && (
          <Text style={styles.heading}>
            {mode === "daily" ? "Daily from " : ""}
            {formatDate(date)} · {formatSlot(slotStart)}
          </Text>
        )}
        <Text style={styles.text}>No message will be sent. Make sure you've told the student.</Text>
        <Choice
          label="I've told the student"
          selected={contacted}
          disabled={!ready || action.pending}
          onPress={() => {
            if (!contacted) {
              setValue("clientRequestId", randomUUID());
              setValue("contacted", true);
            }
            setContacted(!contacted);
          }}
        />
        <Notice message={action.error || errors.contacted?.message} />
        <Button
          label={mode === "cancel" ? "Confirm cancellation" : "Save change"}
          disabled={action.blocked || !contacted || !ready}
          onPress={() => {
            if (!contacted || !ready) return;
            void save();
          }}
        />
        <Button secondary label="Discard changes" disabled={action.pending} onPress={close} />
      </View>
    </>
  );
}
