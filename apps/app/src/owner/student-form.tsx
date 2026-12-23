import { isMinor } from "@ds/shared";
import { dateSchema, type StudentDetail, type StudentInput, studentAt } from "@ds/shared/contract";
import { zodResolver } from "@hookform/resolvers/zod";
import type { PropsWithChildren } from "react";
import { useForm } from "react-hook-form";
import { Text, View } from "react-native";
import { Button, Field, Notice, styles } from "../ui/forms";
import { Choice } from "./ui";

type Props = {
  today: string;
  initial?: StudentDetail;
  pending: boolean;
  disabled?: boolean;
  error: string;
  retry?: () => Promise<void>;
  save: (input: StudentInput) => Promise<void>;
};
export function StudentForm({
  initial,
  today,
  pending,
  disabled,
  error,
  retry,
  save,
  children,
}: PropsWithChildren<Props>) {
  const {
    control,
    watch,
    setValue,
    handleSubmit,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(studentAt(today)),
    defaultValues: {
      name: initial?.name ?? "",
      phone: initial?.phone ?? "",
      address: initial?.address ?? null,
      dob: initial?.dob ?? "",
      whatsappOptIn: initial?.whatsappOptIn ?? false,
      guardianName: initial?.guardianName ?? null,
      guardianPhone: initial?.guardianPhone ?? null,
      guardianConsent: !!initial?.guardianConsentAt,
    },
  });
  const dob = watch("dob"),
    minor = dateSchema.safeParse(dob).success && isMinor(dob, today);
  const opt = watch("whatsappOptIn"),
    guardian = watch("guardianConsent");
  const clearGuardian = () => setValue("guardianConsent", false);
  if (retry)
    return (
      <View style={styles.card}>
        <Text style={styles.text}>
          The admission may already be saved. Retry the same details to confirm.
        </Text>
        <Notice message={error} />
        <Button
          disabled={pending || disabled}
          label={pending ? "Checking…" : "Retry admission"}
          onPress={retry}
        />
      </View>
    );
  return (
    <>
      <View style={styles.card}>
        <Field name="name" label="Student name" control={control} autoCapitalize="words" />
        <Field
          name="phone"
          onChangeText={() => setValue("whatsappOptIn", false)}
          label="Phone"
          control={control}
          keyboardType="phone-pad"
        />
        <Field
          name="dob"
          label="Date of birth (YYYY-MM-DD)"
          control={control}
          placeholder="2000-06-15"
          maxLength={10}
        />
        {minor && (
          <>
            <Text style={styles.heading}>Guardian required</Text>
            <Field
              name="guardianName"
              onChangeText={clearGuardian}
              control={control}
              label="Guardian name"
              nullable
            />
            <Field
              name="guardianPhone"
              onChangeText={clearGuardian}
              control={control}
              label="Guardian phone"
              nullable
              keyboardType="phone-pad"
            />
            <Choice
              selected={!!guardian}
              label="The guardian has consented to enrollment and data use"
              onPress={() => setValue("guardianConsent", !guardian, { shouldValidate: true })}
            />
            <Notice message={errors.guardianConsent?.message} />
          </>
        )}
        <Field name="address" label="Address (optional)" control={control} nullable />
        <Choice
          selected={opt}
          label="Consent to WhatsApp class and fee updates"
          onPress={() => setValue("whatsappOptIn", !opt)}
        />
      </View>
      {children}
      <Notice
        message={Object.keys(errors).length ? "Check the highlighted student details." : error}
      />
      <Button
        disabled={pending || disabled}
        label={pending ? "Saving…" : "Save"}
        onPress={handleSubmit((s) =>
          save(
            minor ? s : { ...s, guardianName: null, guardianPhone: null, guardianConsent: false },
          ),
        )}
      />
    </>
  );
}
