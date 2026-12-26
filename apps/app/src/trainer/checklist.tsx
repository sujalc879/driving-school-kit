import { formatDate, formatSlot, formatTime, istDate } from "@ds/shared";
import { type Checklist, ownerIdSchema, type Tick } from "@ds/shared/contract";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { ApiError } from "../api/client";
import { useClassActions } from "../api/hooks/class-actions";
import { retryRead, useChecklist, useClassroom } from "../api/hooks/trainer";
import { Choice, State, ui } from "../owner/ui";
import { Button, Notice, Page, styles } from "../ui/forms";
import { Back, Call, look, Progress, ReadOnlyNotice } from "./common";
import { UndoBar } from "./undo";

type Intent = Omit<Tick, "clientRequestId">;
type Lesson = Checklist["lessons"][number];

export default function ChecklistScreen() {
  const { enrollmentId, sessionId } = useLocalSearchParams<{
    enrollmentId: string;
    sessionId?: string;
  }>();
  const owner = useClassroom().role === "owner";
  if (!ownerIdSchema.safeParse({ id: enrollmentId }).success)
    return (
      <Page title="Checklist" before={<Back owner={owner} />}>
        <Notice message="Invalid enrollment" />
      </Page>
    );
  return (
    <ChecklistView key={enrollmentId} id={enrollmentId} owner={owner} initialClass={sessionId} />
  );
}

function ChecklistView({
  id,
  owner,
  initialClass,
}: {
  id: string;
  owner: boolean;
  initialClass?: string;
}) {
  const query = useChecklist(id);
  const router = useRouter();
  const action = useClassActions();
  const [override, setOverride] = useState(false);
  const [selected, setSelected] = useState(initialClass);
  const [confirm, setConfirm] = useState<Intent>();
  const [last, setLast] = useState<string>();
  const data = query.data;
  const before = <Back owner={owner} />;
  if (!data || (query.error && !retryRead(0, query.error)))
    return (
      <Page title="Checklist" before={before}>
        <State query={query} />
      </Page>
    );
  const day = istDate(new Date(data.serverNow));
  const eligible = data.sessions.filter(
    (s) => s.status !== "absent" && istDate(new Date(s.startsAt)) === day,
  );
  const current =
    eligible.length === 1 ? eligible[0] : eligible.find((s) => s.sessionId === selected);
  const next = data.lessons.find((l) => !l.completedAt);
  const recent = data.lessons.flatMap((l) => {
    if (!l.undo) return [];
    const deadline = data.deadlines[l.undo.tickId];
    return deadline === undefined ? [] : [{ ...l, deadline }];
  });
  const latest =
    recent.find((l) => l.id === last) ?? recent.sort((a, b) => b.deadline - a.deadline)[0];
  const editable = !data.readOnly && (!owner || override);
  const blocked = action.blocked || !editable;
  const undo = (tickId: string) => action.run(() => action.undo(tickId));
  function tick(input: Intent) {
    return action.run(async () => {
      try {
        setConfirm(undefined);
        const result = await action.tick(input);
        setLast(result.lessonId);
      } catch (error) {
        if (error instanceof ApiError && error.code === "SECOND_LESSON_CONFIRMATION_REQUIRED") {
          setConfirm({ ...input, confirmSecond: true });
          return;
        }
        throw error;
      }
    });
  }
  const submit = (lesson: Lesson) =>
    tick({
      enrollmentId: id,
      lessonId: lesson.id,
      sessionId: current?.sessionId,
      confirmSecond: false,
    });
  const footer = (
    <>
      {!!action.error && (
        <View style={{ padding: 12 }}>
          <Notice message={action.error} />
        </View>
      )}
      {confirm && !query.error && (
        <View style={styles.card}>
          <Text style={styles.label}>Record another lesson in this class?</Text>
          <View style={styles.row}>
            <Button
              label="Confirm second lesson"
              disabled={blocked}
              onPress={() => tick(confirm)}
            />
            <Button label="Cancel" secondary onPress={() => setConfirm(undefined)} />
          </View>
        </View>
      )}
      {(!confirm || query.error) && latest && editable && (
        <UndoBar
          key={latest.undo?.tickId}
          lesson={latest}
          deadline={latest.deadline}
          disabled={blocked}
          undo={undo}
        />
      )}
    </>
  );
  if (query.error)
    return (
      <Page title="Checklist" before={before} footer={footer}>
        <State query={query} />
      </Page>
    );
  return (
    <Page title={data.name} before={before} footer={footer}>
      <View style={look.split}>
        <Text style={styles.text}>{formatSlot(data.slotStart)} daily</Text>
        <Call phone={data.phone} />
      </View>
      <Progress student={data} />
      {data.status === "completed" && <Text style={styles.heading}>Course completed</Text>}
      {data.readOnly && <ReadOnlyNotice owner={owner} />}
      {owner && !data.readOnly && (
        <Button
          secondary
          label={override ? "End override" : "Override checklist"}
          disabled={action.pending}
          onPress={() => {
            setOverride(!override);
            setConfirm(undefined);
          }}
        />
      )}
      {data.status === "active" && editable && (
        <>
          {eligible.length === 0 && (
            <Text style={ui.muted}>No eligible class today. A tick records an extra lesson.</Text>
          )}
          {eligible.length > 1 && (
            <View style={look.line}>
              <Text style={styles.label}>Choose today's class</Text>
              <View style={styles.row}>
                {eligible.map((s) => (
                  <Choice
                    key={s.sessionId}
                    label={formatTime(s.startsAt)}
                    selected={current?.sessionId === s.sessionId}
                    disabled={action.pending || !!confirm}
                    onPress={() => setSelected(s.sessionId)}
                  />
                ))}
              </View>
            </View>
          )}
        </>
      )}
      <Text style={styles.heading}>Lesson checklist</Text>
      <View style={look.line}>
        {data.lessons.map((l) => {
          const done = !!l.completedAt;
          const disabled =
            blocked ||
            done ||
            !!confirm ||
            data.status === "completed" ||
            (eligible.length > 1 && !current);
          return (
            <View key={l.id}>
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: done, disabled }}
                disabled={disabled}
                onPress={() => submit(l)}
                style={[
                  styles.card,
                  { padding: 14, gap: 5 },
                  done && look.finished,
                  l === next && look.now,
                ]}
              >
                <Text style={styles.label}>
                  {done ? "✓ " : ""}
                  {l.seq}. {l.title}
                </Text>
                {l.completedAt && (
                  <Text style={ui.muted}>Done {formatDate(istDate(new Date(l.completedAt)))}</Text>
                )}
                {l === next && (
                  <Text style={styles.label}>
                    {editable ? "Next lesson · Tap to tick" : "Next lesson"}
                  </Text>
                )}
              </Pressable>
            </View>
          );
        })}
      </View>
      {data.status === "active" && <Text style={styles.heading}>Classes</Text>}
      {data.sessions.map((s) => (
        <View key={s.sessionId} style={[styles.card, look.split]}>
          <Text style={styles.label}>
            {formatDate(istDate(new Date(s.startsAt)))} · {formatTime(s.startsAt)}
          </Text>
          {s.status === "scheduled" && data.status === "active" ? (
            <Button
              secondary
              label="Reschedule"
              disabled={action.blocked || data.readOnly}
              onPress={() =>
                router.push({
                  pathname: owner
                    ? "/(owner)/class-change/[sessionId]"
                    : "/(trainer)/reschedule/[sessionId]",
                  params: { sessionId: s.sessionId, enrollmentId: id },
                })
              }
            />
          ) : (
            <Text style={ui.muted}>{s.status}</Text>
          )}
        </View>
      ))}
    </Page>
  );
}
