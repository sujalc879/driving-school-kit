import { formatINR, parsePaise } from "@ds/shared";
import { paymentFieldsSchema } from "@ds/shared/contract";
import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { Text, TextInput, View } from "react-native";
import { Field, styles } from "../ui/forms";
import { Choice, ui } from "./ui";

export function usePaymentFields(today: string, due: number) {
  const [amount, setAmount] = useState("");
  const { control, getValues, getFieldState, setValue, trigger, watch } = useForm({
    resolver: zodResolver(paymentFieldsSchema),
    defaultValues: { mode: "cash", paidOn: today },
  });
  const mode = watch("mode");
  useEffect(() => {
    if (!getFieldState("paidOn").isDirty) setValue("paidOn", today);
  }, [getFieldState, setValue, today]);

  let amountPaise = 0;
  let error = "";
  try {
    amountPaise = parsePaise(amount || "0");
    if (!amountPaise) error = "Enter a payment above zero.";
    if (due < 0) error = "Check the fee and discount first.";
    else if (amountPaise > due) error = `Payment exceeds the balance of ${formatINR(due)}.`;
  } catch {
    error = "Enter a valid amount with up to two decimal places.";
  }
  function choose(value: typeof mode) {
    setValue("mode", value);
    if (value === "cash") setValue("upiRef", undefined);
  }
  async function build() {
    if (error) throw new Error(error);
    setValue("amountPaise", amountPaise);
    if (!(await trigger())) throw new Error("Check the payment details.");
    const payment = paymentFieldsSchema.parse(getValues());
    if (payment.paidOn > today) throw new Error("Payment date cannot be in the future.");
    return payment;
  }
  return { amount, setAmount, mode, choose, control, error, remaining: due - amountPaise, build };
}

export function PaymentFields({
  input,
  pending,
}: {
  input: ReturnType<typeof usePaymentFields>;
  pending: boolean;
}) {
  return (
    <>
      <View style={styles.field}>
        <Text style={styles.label}>Amount (₹)</Text>
        <TextInput
          accessibilityLabel="Amount (₹)"
          style={styles.input}
          keyboardType="decimal-pad"
          placeholder="0.00"
          value={input.amount}
          editable={!pending}
          onChangeText={input.setAmount}
        />
        {!!input.amount && !input.error && (
          <Text style={ui.total}>{formatINR(input.remaining)} remaining</Text>
        )}
      </View>
      <View style={styles.row}>
        <Choice
          label="Cash"
          selected={input.mode === "cash"}
          onPress={() => input.choose("cash")}
          disabled={pending}
        />
        <Choice
          label="UPI"
          selected={input.mode === "upi"}
          onPress={() => input.choose("upi")}
          disabled={pending}
        />
      </View>
      {input.mode === "upi" && (
        <Field
          control={input.control}
          name="upiRef"
          label="UPI reference (optional)"
          maxLength={120}
          optional
          editable={!pending}
        />
      )}
      <Field
        control={input.control}
        name="paidOn"
        label="Payment date (YYYY-MM-DD)"
        maxLength={10}
        editable={!pending}
      />
      <Field
        control={input.control}
        name="note"
        label="Private note (optional)"
        maxLength={500}
        optional
        editable={!pending}
      />
    </>
  );
}
