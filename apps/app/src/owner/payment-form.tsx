import { formatINR } from "@ds/shared";
import {
  type PaymentItem,
  type PaymentPage,
  type Recorded,
  type RecordPayment,
  recordedSchema,
  recordPaymentSchema,
  type Voided,
  voidedSchema,
  voidPaymentSchema,
} from "@ds/shared/contract";
import { zodResolver } from "@hookform/resolvers/zod";
import { randomUUID } from "expo-crypto";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Text, View } from "react-native";
import { useFinancialWrite } from "../api/hooks/payments";
import { Button, Field, Notice, styles } from "../ui/forms";
import { PaymentFields, usePaymentFields } from "./payment-fields";

type Props = { page: PaymentPage; readOnly: boolean; close: (message?: string) => void };

export function PaymentForm({
  page,
  readOnly,
  close,
  enrollmentId,
}: Props & { enrollmentId: string }) {
  const [clientRequestId] = useState(() => randomUUID());
  const input = usePaymentFields(page.today, page.balancePaise);
  const save = useFinancialWrite<RecordPayment, Recorded>(
    "payments",
    recordedSchema,
    readOnly,
    ({ receiptNo }) => close(`Payment recorded · ${receiptNo}`),
  );
  const payable = !page.archived && page.status !== "cancelled" && page.balancePaise > 0;
  return (
    <View style={styles.card}>
      <Text style={styles.heading}>Record payment</Text>
      {save.frozen ? (
        <Text style={styles.text}>
          {formatINR(save.frozen.amountPaise)} may already be recorded. Retry the same payment to
          confirm.
        </Text>
      ) : payable ? (
        <PaymentFields input={input} pending={save.pending} />
      ) : (
        <Notice message="This enrollment has no payable balance." />
      )}
      <Notice message={save.error} />
      <Button
        label={save.pending ? "Saving…" : save.retry ? "Retry payment" : "Save payment"}
        disabled={save.disabled || (!payable && !save.retry)}
        onPress={
          save.retry ??
          (() =>
            save.submit(async () =>
              recordPaymentSchema.parse({
                ...(await input.build()),
                enrollmentId,
                clientRequestId,
              }),
            ))
        }
      />
      {!save.retry && (
        <Button secondary label="Cancel" disabled={save.pending} onPress={() => close()} />
      )}
    </View>
  );
}

export function VoidForm({ page, readOnly, close, item }: Props & { item: PaymentItem }) {
  const { handleSubmit, control } = useForm({
    resolver: zodResolver(voidPaymentSchema),
    defaultValues: { reason: "" },
  });
  const save = useFinancialWrite<{ reason: string }, Voided>(
    `payments/${item.id}/void`,
    voidedSchema,
    readOnly,
    () => close(`Receipt ${item.receiptNo} voided. The original is preserved.`),
  );
  return (
    <View style={styles.field}>
      <Text style={styles.heading}>Void {item.receiptNo}?</Text>
      <Text style={styles.text}>
        {page.archived ? "This student is archived. " : ""}
        This reverses {formatINR(item.amountPaise)}. It cannot be undone.
        {item.files.some((file) => file.kind === "original" && !file.missingInputs)
          ? " A separate VOID copy will be issued."
          : " A VOID PDF is unavailable for this historical receipt."}
      </Text>
      {save.frozen ? (
        <Text style={styles.text}>
          Retry with the same reason to confirm the reversal · {save.frozen.reason}
        </Text>
      ) : (
        <Field
          control={control}
          name="reason"
          label="Reason for void"
          maxLength={120}
          editable={!save.pending}
        />
      )}
      <Notice message={save.error} />
      <Button
        label={save.pending ? "Voiding…" : save.retry ? "Retry void" : "Confirm void"}
        disabled={save.disabled}
        onPress={save.retry ?? handleSubmit((body) => save.submit(() => body))}
      />
      {!save.retry && (
        <Button secondary label="Cancel" disabled={save.pending} onPress={() => close()} />
      )}
    </View>
  );
}
