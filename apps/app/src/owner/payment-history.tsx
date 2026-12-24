import { formatDate, formatINR, istDate } from "@ds/shared";
import type { MessageView, PaymentItem, PaymentPage } from "@ds/shared/contract";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Platform, Text, View } from "react-native";
import { useOnline, useReceiptDownload } from "../api/hooks/payments";
import { useReceiptStatuses } from "../api/hooks/whatsapp";
import { Button, Notice, styles } from "../ui/forms";
import { PaymentForm, VoidForm } from "./payment-form";
import { ui } from "./ui";
import { messageText } from "./whatsapp/labels";
import { Resend } from "./whatsapp/messages";

type DocumentsProps = { item: PaymentItem; message?: MessageView | null; readOnly: boolean };
function Documents({ item, message, readOnly }: DocumentsProps) {
  const { download, disabled, error } = useReceiptDownload();
  const action = Platform.OS === "web" ? "Download" : "Share";
  return (
    <>
      <View style={styles.row}>
        {item.files.map((file) => {
          const name = file.kind === "original" ? "original" : "VOID";
          if (file.renderStatus === "ready")
            return (
              <Button
                key={file.id}
                label={`${action} ${name} PDF`}
                disabled={disabled}
                onPress={() => download(file.id)}
              />
            );
          if (file.missingInputs)
            return (
              <Text key={file.id} style={ui.muted}>
                Historical receipt unavailable · {name}
              </Text>
            );
          if (file.renderStatus === "failed")
            return (
              <Notice key={file.id} message={`Failed to create ${name} PDF. Contact support.`} />
            );
          return (
            <Text key={file.id} style={ui.muted}>
              Preparing {name} PDF…
            </Text>
          );
        })}
      </View>
      <Notice message={error} />
      {message && (
        <>
          <Text style={ui.muted}>WhatsApp · {messageText(message)}</Text>
          <View style={styles.row}>
            <Resend key={message.id} message={message} readOnly={readOnly} />
          </View>
        </>
      )}
    </>
  );
}

type Props = {
  page: PaymentPage;
  items: PaymentItem[];
  enrollmentId: string;
  record: boolean;
  readOnly: boolean;
  refreshing: boolean;
};

export function PaymentHistory({ page, enrollmentId, items, record, readOnly, refreshing }: Props) {
  const router = useRouter();
  const online = useOnline();
  // Receipts stay available when this separate status can't be loaded.
  const messages = useReceiptStatuses(items.map((item) => item.id));
  const payable = !page.archived && page.status !== "cancelled" && page.balancePaise > 0;
  const [intent, setIntent] = useState<string | null>(
    record && payable && !readOnly ? "record" : null,
  );
  const [message, setMessage] = useState("");
  function close(result = "") {
    setMessage(result);
    setIntent(null);
  }
  function start(value: string) {
    setMessage("");
    setIntent(value);
  }
  return (
    <>
      <View style={styles.card}>
        <Text style={styles.heading}>
          {page.studentName}
          {page.archived ? " · Archived" : ""}
        </Text>
        <Text style={styles.text}>
          {page.courseName} · {page.status}
        </Text>
        <Text style={ui.total}>{formatINR(page.balancePaise)} due</Text>
        <Text style={styles.text}>
          Fee {formatINR(page.feePaise)} · Discount {formatINR(page.discountPaise)} · Paid{" "}
          {formatINR(page.paidPaise)}
        </Text>
        <Button
          label="Student profile"
          secondary
          onPress={() =>
            router.replace({ pathname: "/(owner)/students/[id]", params: { id: page.studentId } })
          }
        />
      </View>
      {!!message && (
        <Text accessibilityLiveRegion="polite" style={styles.label}>
          {message}
        </Text>
      )}
      {intent === "record" && (
        <PaymentForm page={page} readOnly={readOnly} close={close} enrollmentId={enrollmentId} />
      )}
      {!intent && payable && (
        <Button
          label="Record payment"
          disabled={readOnly || !online || (!!message && refreshing)}
          onPress={() => start("record")}
        />
      )}
      <Text style={styles.heading}>Payment history</Text>
      {!items.length && <Text style={ui.muted}>No payments recorded.</Text>}
      {items.map((item) => (
        <View style={styles.card} key={item.id}>
          <Text style={styles.heading}>
            {formatINR(item.amountPaise)} · {item.mode === "upi" ? "UPI" : "Cash"}
            {item.status === "void" ? " · VOID" : ""}
          </Text>
          <Text style={styles.label}>
            {item.receiptNo} · {formatDate(item.paidOn)}
          </Text>
          {!!item.upiRef && <Text style={styles.text}>UPI reference · {item.upiRef}</Text>}
          {!!item.note && <Text style={styles.text}>Private note · {item.note}</Text>}
          {item.voidedAt && (
            <Text style={styles.text}>
              Voided {formatDate(istDate(new Date(item.voidedAt)))} · {item.voidReason}
            </Text>
          )}
          <Documents item={item} message={messages.data?.get(item.id)} readOnly={readOnly} />
          {item.status === "valid" && !intent && (
            <Button
              secondary
              label="Void"
              disabled={readOnly || !online || (!!message && refreshing)}
              onPress={() => start(item.id)}
            />
          )}
          {intent === item.id && (
            <VoidForm page={page} item={item} readOnly={readOnly} close={close} />
          )}
        </View>
      ))}
    </>
  );
}
