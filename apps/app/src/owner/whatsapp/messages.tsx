import { formatDate, formatTime, istDate } from "@ds/shared";
import type { MessageView } from "@ds/shared/contract";
import { Text, View } from "react-native";
import { useMessageHistory, useResendMessage } from "../../api/hooks/whatsapp";
import { Button, Notice, styles } from "../../ui/forms";
import { More, State, ui } from "../ui";
import { messageText, templateLabel } from "./labels";

const when = (createdAt: string) =>
  `${formatDate(istDate(new Date(createdAt)))} · ${formatTime(createdAt)}`;

/** Offer another attempt only when the server says this message can be sent again. */
export function Resend({ message, readOnly }: { message: MessageView; readOnly: boolean }) {
  const { resend, disabled, error, unanswered } = useResendMessage(message.id);
  // If the answer was lost and this can't be sent again, the server did accept it.
  const accepted = unanswered && !message.canResend;
  return (
    <>
      {message.canResend && (
        <Button
          label={`Resend ${templateLabel[message.template].toLowerCase()}`}
          disabled={disabled || readOnly}
          onPress={resend}
        />
      )}
      <Notice message={accepted ? "" : error} />
    </>
  );
}

export function MessageRow({
  message,
  readOnly,
  children,
}: {
  message: MessageView;
  readOnly: boolean;
  children?: React.ReactNode;
}) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>
        {message.studentName ? `${message.studentName} · ` : ""}
        {templateLabel[message.template]}
      </Text>
      <Text style={ui.muted}>{when(message.createdAt)}</Text>
      <Text style={styles.text}>{messageText(message)}</Text>
      <View style={styles.row}>
        <Resend message={message} readOnly={readOnly} />
        {children}
      </View>
    </View>
  );
}

export function MessageHistory({ studentId, readOnly }: { studentId: string; readOnly: boolean }) {
  const history = useMessageHistory(studentId);
  const items = history.data?.pages.flatMap((page) => page.items);
  return (
    <View style={styles.card}>
      <Text style={styles.heading}>WhatsApp messages</Text>
      <State query={{ ...history, data: items }} empty="No messages yet." />
      {items?.map((message) => (
        <MessageRow key={message.id} message={message} readOnly={readOnly} />
      ))}
      <More query={history} label="messages" />
      {history.error && (
        <Button secondary label="Try again" onPress={() => void history.refetch()} />
      )}
    </View>
  );
}
