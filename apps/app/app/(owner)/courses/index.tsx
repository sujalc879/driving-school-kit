import { defaultLessons, formatINR, parsePaise, rupeeText } from "@ds/shared";
import { type Course, courseSchema, coursesSchema, createCourseSchema } from "@ds/shared/contract";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Text, TextInput, View } from "react-native";
import { useRows, useSettings, useWrite } from "../../../src/api/hooks/owner";
import { Choice, More, OwnerPage, State } from "../../../src/owner/ui";
import { Button, Field, Notice, styles } from "../../../src/ui/forms";
export default function Courses() {
  const rows = useRows("courses", coursesSchema);
  const readOnly = useSettings().data?.readOnly;
  const [editing, setEditing] = useState<Course | "new" | null>(null);
  return (
    <OwnerPage title="Courses">
      {editing ? (
        <Editor course={editing === "new" ? undefined : editing} close={() => setEditing(null)} />
      ) : (
        <>
          <Button label="Add course" disabled={readOnly} onPress={() => setEditing("new")} />
          <State query={rows} empty="Add a course to start admissions." />
          {rows.data?.map((c) => (
            <View key={c.id} style={styles.card}>
              <Text style={styles.heading}>
                {c.name}
                {!c.isActive ? " · Inactive" : ""}
              </Text>
              <Text style={styles.text}>
                {formatINR(c.feePaise)} · {c.classMinutes} min · {c.lessons.length} lessons
              </Text>
              <Button label="Edit course" secondary onPress={() => setEditing(c)} />
            </View>
          ))}
          <More query={rows} label="courses" />
        </>
      )}
    </OwnerPage>
  );
}
const formSchema = createCourseSchema.pick({ name: true });
function Editor({ course, close }: { course?: Course; close: () => void }) {
  const action = useWrite();
  // The editor still opens, because it is the place to see a course's lessons.
  const readOnly = useSettings().data?.readOnly;
  const { control, handleSubmit } = useForm({
    resolver: zodResolver(formSchema),
    defaultValues: { name: course?.name ?? "" },
  });
  const [fee, setFee] = useState(course ? rupeeText(course.feePaise) : ""),
    [minutes, setMinutes] = useState(String(course?.classMinutes ?? 30));
  const [lessons, setLessons] = useState(() =>
      [...(course?.lessons ?? defaultLessons)].map((title, key) => ({ title, key })),
    ),
    [active, setActive] = useState(course?.isActive ?? true);
  const [expanded, setExpanded] = useState(false);
  function move(from: number, to: number) {
    const next = [...lessons],
      item = next.splice(from, 1)[0];
    if (item !== undefined) next.splice(to, 0, item);
    setLessons(next);
  }
  return (
    <View style={styles.card}>
      <Field control={control} name="name" label="Course name" />
      <Text style={styles.label}>Fee (₹)</Text>
      <TextInput
        style={styles.input}
        accessibilityLabel="Fee"
        value={fee}
        keyboardType="decimal-pad"
        onChangeText={setFee}
      />
      <Text style={styles.label}>Class length (minutes)</Text>
      <TextInput
        style={styles.input}
        accessibilityLabel="Class length"
        value={minutes}
        keyboardType="number-pad"
        onChangeText={setMinutes}
      />
      <Choice
        label="Available for admission"
        selected={active}
        onPress={() => setActive(!active)}
      />
      <Button
        label={expanded ? "Hide lessons" : `Edit lessons (${lessons.length})`}
        secondary
        onPress={() => setExpanded(!expanded)}
      />
      {expanded && (
        <>
          {lessons.map(({ title, key }, i) => (
            <View key={key} style={{ gap: 6 }}>
              <Text style={styles.label}>Lesson {i + 1}</Text>
              <TextInput
                accessibilityLabel={`Lesson ${i + 1}`}
                style={styles.input}
                value={title}
                onChangeText={(value) =>
                  setLessons(lessons.map((l, n) => (n === i ? { ...l, title: value } : l)))
                }
              />
              <View style={styles.row}>
                <Button secondary label="↑ Up" disabled={!i} onPress={() => move(i, i - 1)} />
                <Button
                  secondary
                  label="↓ Down"
                  disabled={i === lessons.length - 1}
                  onPress={() => move(i, i + 1)}
                />
                <Button
                  secondary
                  label="Remove"
                  disabled={lessons.length === 1}
                  onPress={() => setLessons(lessons.filter((_, n) => n !== i))}
                />
              </View>
            </View>
          ))}
          <Button
            label="Add lesson"
            secondary
            onPress={() =>
              setLessons([
                ...lessons,
                { title: "", key: 1 + Math.max(...lessons.map((l) => l.key)) },
              ])
            }
          />
        </>
      )}
      <Notice message={action.error} />
      <Button
        label="Save course"
        disabled={action.pending || readOnly}
        onPress={handleSubmit(({ name }) =>
          action.run(async () => {
            const body = createCourseSchema.safeParse({
              name,
              feePaise: parsePaise(fee),
              classMinutes: Number(minutes),
              lessons: lessons.map((l) => l.title),
              isActive: active,
            });
            if (!body.success)
              throw new Error("Check class length (1–1440 minutes) and enter each lesson title.");
            await action.send(
              course ? "PATCH" : "POST",
              course ? `courses/${course.id}` : "courses",
              body.data,
              courseSchema,
            );
            close();
          }),
        )}
      />
      <Button label="Cancel" secondary disabled={action.pending} onPress={close} />
    </View>
  );
}
