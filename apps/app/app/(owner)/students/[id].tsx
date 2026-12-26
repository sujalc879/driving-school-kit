import { formatDate, formatINR, formatSlot, istDate } from "@ds/shared";
import {
  deleteStudentSchema,
  reassignedSchema,
  type StudentDetail,
  studentDetailSchema,
  trainersSchema,
  updateStudentSchema,
} from "@ds/shared/contract";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Linking, Text, View } from "react-native";
import { useClassActions } from "../../../src/api/hooks/class-actions";
import { useOwner, useRows, useSettings, useWrite } from "../../../src/api/hooks/owner";
import { useOnline } from "../../../src/api/hooks/payments";
import { StudentForm } from "../../../src/owner/student-form";
import { Choices, More, OwnerPage, State, ui } from "../../../src/owner/ui";
import { MessageHistory } from "../../../src/owner/whatsapp/messages";
import { Button, Notice, styles } from "../../../src/ui/forms";
export default function Student() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const student = useOwner(`students/${encodeURIComponent(id)}`, studentDetailSchema);
  const { data } = useSettings();
  return (
    <OwnerPage title="Student profile">
      <State query={student} />
      {student.data && data && (
        <Profile key={id} student={student.data} today={data.today} readOnly={data.readOnly} />
      )}
    </OwnerPage>
  );
}
type ProfileProps = { student: StudentDetail; today: string; readOnly: boolean };
function Profile({ student: s, today, readOnly }: ProfileProps) {
  const [edit, setEdit] = useState(false),
    [confirm, setConfirm] = useState(false);
  const router = useRouter(),
    action = useWrite();
  const path = `students/${s.id}`;
  if (edit)
    return (
      <>
        <StudentForm
          initial={s}
          today={today}
          pending={action.pending}
          error={action.error}
          save={(input) =>
            action.run(async () => {
              const guardianChanged =
                input.guardianName !== s.guardianName || input.guardianPhone !== s.guardianPhone;
              const patch = updateStudentSchema.parse({
                ...input,
                ...(input.phone !== s.phone && input.whatsappOptIn
                  ? { confirmNewPhone: true }
                  : {}),
                ...(guardianChanged && input.guardianConsent ? { confirmNewGuardian: true } : {}),
              });
              await action.send("PATCH", path, patch, studentDetailSchema);
              setEdit(false);
            })
          }
        />
        <Button label="Cancel" secondary onPress={() => setEdit(false)} />
      </>
    );
  return (
    <>
      <View style={styles.card}>
        <Text style={styles.title}>
          {s.name}
          {s.archivedAt ? " · Archived" : ""}
        </Text>
        <Text style={ui.total}>{formatINR(s.balancePaise)} due</Text>
        <Text style={styles.text}>
          {s.phone} · Born {formatDate(s.dob)}
        </Text>
        {s.address && <Text style={styles.text}>{s.address}</Text>}
        {s.guardianName && (
          <Text style={styles.text}>
            Guardian · {s.guardianName} · {s.guardianPhone} ·{" "}
            {s.guardianConsentAt ? "Consent recorded" : "No consent"}
          </Text>
        )}
        <Text style={styles.text}>
          WhatsApp · {s.optedOutAt ? "Opted out" : s.whatsappOptIn ? "Opted in" : "No consent"}
        </Text>
        {s.optedOutAt && (
          <Text style={ui.muted}>
            This student sent STOP on {formatDate(istDate(new Date(s.optedOutAt)))}. They get no
            more WhatsApp messages from this school.
          </Text>
        )}
        <View style={styles.row}>
          <Button
            label="Call"
            onPress={() => action.run(() => Linking.openURL(`tel:${s.phone}`))}
          />
          {!s.archivedAt && (
            <Button
              secondary
              label="Edit details"
              disabled={readOnly}
              onPress={() => setEdit(true)}
            />
          )}
          <Button secondary label="Students" onPress={() => router.replace("/(owner)/students")} />
        </View>
      </View>
      {s.enrollments.map((e) => (
        <Enrollment key={e.id} enrollment={e} archived={!!s.archivedAt} />
      ))}
      <MessageHistory studentId={s.id} readOnly={readOnly} />
      {!s.archivedAt &&
        (confirm ? (
          <View style={styles.card}>
            <Notice
              message={
                s.hasPaymentHistory
                  ? "Payment history will be kept. Active enrollments and future classes will be cancelled."
                  : "Permanently delete this student, all progress and class history? This cannot be undone."
              }
            />
            <Button
              disabled={action.pending}
              label={s.hasPaymentHistory ? "Confirm archive" : "Delete permanently"}
              onPress={() =>
                action.run(async () => {
                  await action.send("DELETE", path, undefined, deleteStudentSchema);
                  router.replace("/(owner)/students");
                })
              }
            />
            <Button secondary label="Cancel" onPress={() => setConfirm(false)} />
          </View>
        ) : (
          <Button
            secondary
            label={s.hasPaymentHistory ? "Archive student" : "Delete student"}
            disabled={readOnly}
            onPress={() => setConfirm(true)}
          />
        ))}
      <Notice message={action.error} />
    </>
  );
}
function Enrollment({
  enrollment: e,
  archived,
}: {
  enrollment: StudentDetail["enrollments"][number];
  archived: boolean;
}) {
  const online = useOnline();
  const router = useRouter(),
    action = useWrite();
  const [expanded, setExpanded] = useState(false),
    [changing, setChanging] = useState(false),
    [selected, setSelected] = useState("");
  const { data } = useSettings();
  const classes = useClassActions();
  const [summary, setSummary] = useState("");
  const trainers = useRows("trainers", trainersSchema, changing);
  return (
    <View style={styles.card}>
      <Text style={styles.heading}>
        {e.courseName} · {e.status}
      </Text>
      <Text style={styles.text}>
        {e.trainerName} · {formatSlot(e.slotStart)} daily · {e.slotMinutes} min
      </Text>
      <Text style={styles.text}>
        From {formatDate(e.startDate)} · Fee {formatINR(e.feePaise)} · Discount{" "}
        {formatINR(e.discountPaise)}
      </Text>
      <Text style={ui.total}>{formatINR(e.balancePaise)} due</Text>
      <View style={styles.row}>
        {!archived && e.status !== "cancelled" && e.balancePaise > 0 && (
          <Button
            label="Record payment"
            disabled={data?.readOnly || !online}
            onPress={() =>
              router.push({
                pathname: "/(owner)/payments/[enrollmentId]",
                params: { enrollmentId: e.id, record: "yes" },
              })
            }
          />
        )}
        <Button
          secondary
          label="Payments and receipts"
          onPress={() =>
            router.push({
              pathname: "/(owner)/payments/[enrollmentId]",
              params: { enrollmentId: e.id },
            })
          }
        />
      </View>
      <Text style={styles.label}>
        {e.lessons.filter((l) => l.completedAt).length} of {e.lessons.length} lessons completed
      </Text>
      <View style={styles.row}>
        <Button
          label="Schedule"
          onPress={() =>
            router.push({
              pathname: "/(owner)/schedule",
              params: { date: e.startDate, trainerId: e.trainerId },
            })
          }
        />
        <Button
          secondary
          label={expanded ? "Hide checklist" : "Checklist"}
          onPress={() => setExpanded(!expanded)}
        />
        {e.status === "active" && (
          <Button
            secondary
            label="Reassign trainer"
            disabled={data?.readOnly}
            onPress={() => setChanging(!changing)}
          />
        )}
      </View>
      {e.status === "active" && (
        <>
          <Button
            secondary
            disabled={classes.blocked || data?.readOnly}
            label="Regenerate"
            onPress={() =>
              classes.run(async () => {
                setSummary("");
                const result = await classes.regenerate(e.id);
                setSummary(
                  `${result.scheduled} new classes · ${result.needsAttention} new clashes`,
                );
              })
            }
          />
          {!!summary && <Text style={styles.text}>{summary}</Text>}
          <Notice message={classes.error} />
        </>
      )}
      {expanded && e.status !== "cancelled" && (
        <Button
          secondary
          label="Open lesson checklist"
          onPress={() =>
            router.push({
              pathname: "/(owner)/lessons/[enrollmentId]",
              params: { enrollmentId: e.id },
            })
          }
        />
      )}
      {changing && (
        <>
          <State query={trainers} />
          <Choices
            label="New trainer"
            options={trainers.data?.filter((t) => t.isActive && t.id !== e.trainerId) ?? []}
            selected={selected}
            change={setSelected}
          />
          <More query={trainers} label="trainers" />
          <Button
            label="Confirm reassignment"
            disabled={!selected || action.pending}
            onPress={() =>
              action.run(async () => {
                await action.send(
                  "PATCH",
                  `enrollments/${e.id}/trainer`,
                  { trainerId: selected },
                  reassignedSchema,
                );
                setChanging(false);
                setSelected("");
              })
            }
          />
          <Notice message={action.error} />
        </>
      )}
      {expanded &&
        e.lessons.map((l) => (
          <Text key={l.seq} style={styles.text}>
            {l.seq}. {l.title}
            {l.completedAt ? ` · Done ${formatDate(istDate(new Date(l.completedAt)))}` : ""}
          </Text>
        ))}
    </View>
  );
}
