import { formatDate, formatINR, formatSlot, parsePaise } from "@ds/shared";
import {
  admissionSchema,
  admittedSchema,
  coursesSchema,
  type StudentInput,
  type Admission as Submission,
  slotQuerySchema,
  slotsSchema,
  trainersSchema,
} from "@ds/shared/contract";
import { randomUUID } from "expo-crypto";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Text, TextInput, View } from "react-native";
import { useOwner, useRows, useSettings } from "../../../src/api/hooks/owner";
import { useFinancialWrite } from "../../../src/api/hooks/payments";
import { PaymentFields, usePaymentFields } from "../../../src/owner/payment-fields";
import { StudentForm } from "../../../src/owner/student-form";
import { Choice, Choices, More, OwnerPage, State, ui } from "../../../src/owner/ui";
import { Notice, styles } from "../../../src/ui/forms";
export default function NewStudent() {
  const s = useSettings();
  return (
    <OwnerPage title="Add student">
      {s.data && <Admission today={s.data.today} readOnly={s.data.readOnly} />}
    </OwnerPage>
  );
}
function Admission({ today, readOnly }: { today: string; readOnly: boolean }) {
  const router = useRouter();
  const courses = useRows("courses", coursesSchema),
    trainers = useRows("trainers", trainersSchema);
  const [clientRequestId] = useState(() => randomUUID());
  const [courseId, setCourse] = useState(""),
    [trainerId, setTrainer] = useState("");
  const [startDate, setDate] = useState(today),
    [slotStart, setSlot] = useState("");
  const [discount, setDiscount] = useState(""),
    [period, setPeriod] = useState(1);
  const options = courses.data?.filter((c) => c.isActive) ?? [],
    staff = trainers.data?.filter((t) => t.isActive) ?? [];
  const course = options.find((c) => c.id === courseId);
  const query = { trainerId, courseId, startDate };
  const ready = !!course && slotQuerySchema.safeParse(query).success && startDate >= today;
  const slots = useOwner(`free-slots?${new URLSearchParams(query).toString()}`, slotsSchema, ready);
  const available = ready ? (slots.data?.slotStarts ?? []) : [];
  let discountPaise = 0;
  try {
    discountPaise = parsePaise(discount || "0");
  } catch {
    discountPaise = -1;
  }
  const due = course && discountPaise >= 0 ? course.feePaise - discountPaise : -1;
  const [withPayment, setPayment] = useState(false);
  const payment = usePaymentFields(today, due);
  const action = useFinancialWrite<Submission, ReturnType<typeof admittedSchema.parse>>(
    "admissions",
    admittedSchema,
    readOnly,
    (ids) => {
      if (withPayment) {
        router.replace({
          pathname: "/(owner)/payments/[enrollmentId]",
          params: { enrollmentId: ids.enrollmentId },
        });
      } else {
        router.replace({ pathname: "/(owner)/students/[id]", params: { id: ids.studentId } });
      }
    },
    (error) => {
      if (error.code === "SLOT_TAKEN") setSlot("");
    },
  );
  function save(student: StudentInput) {
    return action.submit(async () => {
      if (!ready) throw new Error("Choose a course, trainer and valid start date.");
      if (due < 0) throw new Error("Enter a valid discount up to the course fee.");
      if (!available.includes(slotStart)) throw new Error("Choose a free daily time.");
      return admissionSchema.parse({
        ...query,
        student,
        slotStart,
        discountPaise,
        clientRequestId,
        ...(withPayment ? { firstPayment: await payment.build() } : {}),
      });
    });
  }
  return (
    <StudentForm
      today={today}
      pending={action.pending}
      error={action.error}
      save={save}
      retry={action.retry}
      disabled={action.disabled}
    >
      <View style={styles.card}>
        <State query={courses} />
        <Choices
          label="Course"
          selected={courseId}
          options={options}
          change={(id) => {
            setCourse(id);
            setSlot("");
          }}
        />
        <More query={courses} label="courses" />
        {!courses.isPending && !courses.hasNextPage && !options.length && (
          <Text style={styles.text}>Create an active course first.</Text>
        )}
        {course && (
          <>
            <Text style={styles.text}>
              {formatINR(course.feePaise)} · {course.lessons.length} lessons · {course.classMinutes}{" "}
              min
            </Text>
            <Text style={styles.label}>Discount (₹)</Text>
            <TextInput
              accessibilityLabel="Discount"
              style={styles.input}
              value={discount}
              onChangeText={setDiscount}
              placeholder="0"
              keyboardType="decimal-pad"
            />
            {due < 0 ? (
              <Notice message="Check discount" />
            ) : (
              <Text style={ui.total}>{formatINR(due)} due</Text>
            )}
          </>
        )}
        <State query={trainers} />
        <Choices
          label="Trainer"
          options={staff}
          selected={trainerId}
          change={(id) => {
            setTrainer(id);
            setSlot("");
          }}
        />
        <More query={trainers} label="trainers" />
        {!trainers.isPending && !trainers.hasNextPage && !staff.length && (
          <Text style={styles.text}>Add an active trainer first.</Text>
        )}
        <Text style={styles.label}>Start date (YYYY-MM-DD)</Text>
        <TextInput
          style={styles.input}
          accessibilityLabel="Start date"
          value={startDate}
          maxLength={10}
          onChangeText={(value) => {
            setDate(value);
            setSlot("");
          }}
        />
        {ready && (
          <>
            <State query={slots} />
            {slots.data && (
              <>
                <Text style={styles.heading}>
                  Daily time{slotStart ? ` · ${formatSlot(slotStart)}` : ""}
                </Text>
                <Text style={ui.muted}>
                  Free across {slots.data.dates.length} working days from{" "}
                  {formatDate(slots.data.dates[0] ?? startDate)} IST
                </Text>
                <View style={styles.row}>
                  {["Midnight", "Morning", "Afternoon", "Evening"].map((name, i) => (
                    <Choice
                      label={name}
                      selected={period === i}
                      key={name}
                      onPress={() => setPeriod(i)}
                    />
                  ))}
                </View>
                <View style={styles.row}>
                  {available
                    .filter((t) => Math.floor(Number(t.slice(0, 2)) / 6) === period)
                    .map((t) => (
                      <Choice
                        key={t}
                        label={formatSlot(t)}
                        selected={t === slotStart}
                        onPress={() => setSlot(t)}
                      />
                    ))}
                </View>
                {!available.length && (
                  <Notice message="No free times. Try another trainer or start date." />
                )}
              </>
            )}
          </>
        )}
      </View>
      {(withPayment || due > 0) && (
        <View style={styles.card}>
          <Choice
            label="Record first payment"
            selected={withPayment}
            disabled={action.pending || readOnly}
            onPress={() => setPayment(!withPayment)}
          />
          {withPayment && <PaymentFields input={payment} pending={action.pending} />}
        </View>
      )}
    </StudentForm>
  );
}
