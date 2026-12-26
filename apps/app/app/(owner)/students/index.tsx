import { formatINR } from "@ds/shared";
import { coursesSchema, studentsSchema, trainersSchema } from "@ds/shared/contract";
import { useRouter } from "expo-router";
import { useState } from "react";
import { FlatList, Pressable, Text, TextInput, View } from "react-native";
import { useRows, useSearchTerm, useSettings } from "../../../src/api/hooks/owner";
import { Choice, Choices, More, OwnerPage, State, ui } from "../../../src/owner/ui";
import { Button, styles } from "../../../src/ui/forms";
export default function Students() {
  const [search, setSearch] = useState(""),
    [filter, setFilter] = useState(false);
  const router = useRouter(),
    courses = useRows("courses", coursesSchema, filter),
    trainers = useRows("trainers", trainersSchema, filter);
  const [course, setCourse] = useState(""),
    [trainer, setTrainer] = useState(""),
    [status, setStatus] = useState("");
  const [due, setDue] = useState(false),
    [archived, setArchived] = useState(false);
  const readOnly = useSettings().data?.readOnly;
  const params = new URLSearchParams();
  const term = useSearchTerm(search);
  if (term) params.set("q", term);
  if (course) params.set("courseId", course);
  if (trainer) params.set("trainerId", trainer);
  if (status) params.set("status", status);
  if (due) params.set("balanceDue", "true");
  if (archived) params.set("archived", "true");
  const students = useRows(
    params.toString() ? `students?${params.toString()}` : "students",
    studentsSchema,
  );
  return (
    <OwnerPage
      title="Students"
      renderList={(header) => (
        <FlatList
          data={students.data ?? []}
          keyExtractor={(s) => s.id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            padding: 20,
            paddingVertical: 36,
            width: "100%",
            maxWidth: 680,
            alignSelf: "center",
          }}
          ListHeaderComponent={header}
          ListFooterComponent={
            <View style={{ marginTop: 16 }}>
              <More query={students} label="students" />
            </View>
          }
          renderItem={({ item: s }) => (
            <Pressable
              accessibilityRole="button"
              style={[styles.card, { marginTop: 16 }]}
              onPress={() =>
                router.push({ pathname: "/(owner)/students/[id]", params: { id: s.id } })
              }
            >
              <Text style={styles.heading}>{s.name} ›</Text>
              <Text style={ui.muted}>
                {s.phone} · {formatINR(s.balancePaise)} due
              </Text>
            </Pressable>
          )}
        />
      )}
    >
      <Button
        label="+ Add student"
        disabled={readOnly}
        onPress={() => router.push("/(owner)/students/new")}
      />
      <TextInput
        style={styles.input}
        placeholder="Search name or phone"
        accessibilityLabel="Search students"
        value={search}
        onChangeText={setSearch}
      />
      <View style={styles.row}>
        <Button
          secondary
          label={filter ? "Hide filters" : "Filters"}
          onPress={() => setFilter(!filter)}
        />
        <Choice label="Archived" selected={archived} onPress={() => setArchived(!archived)} />
      </View>
      {filter && (
        <View style={styles.card}>
          <State query={courses} />
          <Choices
            label="Course"
            all="All"
            options={courses.data ?? []}
            selected={course}
            change={setCourse}
          />
          <More query={courses} label="courses" />
          <State query={trainers} />
          <Choices
            label="Trainer"
            all="All"
            options={trainers.data ?? []}
            selected={trainer}
            change={setTrainer}
          />
          <More query={trainers} label="trainers" />
          <Choices
            label="Enrollment"
            all="All"
            options={["active", "completed", "cancelled"].map((id) => ({ id, name: id }))}
            selected={status}
            change={setStatus}
          />
          <Choice label="Balance due" selected={due} onPress={() => setDue(!due)} />
        </View>
      )}
      <State query={students} empty="No students found." />
    </OwnerPage>
  );
}
