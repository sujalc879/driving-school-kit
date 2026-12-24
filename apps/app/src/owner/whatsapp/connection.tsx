import { formatDate, formatTime, istDate } from "@ds/shared";
import type { WhatsappState } from "@ds/shared/contract";
import { Linking, Text, View } from "react-native";
import type { useOwnerTest } from "../../api/hooks/whatsapp";
import { Button, Notice, styles, useAction } from "../../ui/forms";
import { ui } from "../ui";
import { checklist, connectionLabel, connectionText, reasonText, templateText } from "./labels";

// Meta's guide for customers of a Tech Provider sends them to this overview page.
const managerUrl = "https://business.facebook.com/wa/manage/home";

export function Connection({ state }: { state: WhatsappState }) {
  const steps = checklist(state);
  const action = useAction();
  const waiting = state.templates.filter((t) => t.status !== "approved");
  return (
    <View style={styles.card}>
      <Text style={styles.heading}>{connectionLabel[state.status]}</Text>
      {state.driver === "fake" && (
        <Text style={styles.label}>Simulation · Nothing is sent to Meta or to any phone.</Text>
      )}
      {state.reason && (
        <Text accessibilityLiveRegion="polite" style={styles.text}>
          {connectionText(state)}
        </Text>
      )}
      {state.displayPhone && (
        <Text style={styles.text}>
          {state.displayName} · {state.displayPhone}
        </Text>
      )}
      {state.displayPhone &&
        steps.map(({ label, done, text }) => (
          <Text key={label} style={styles.text}>
            {done ? "✓ Done" : "• To do"} · {label} · {text}
          </Text>
        ))}
      {waiting.map((t) => (
        <Text key={t.name} style={ui.muted}>
          {templateText(t)}
        </Text>
      ))}
      {/* A simulation never opens Meta. */}
      {state.driver === "meta" && state.displayPhone && state.billing !== "confirmed" && (
        <>
          <Text style={styles.text}>
            The school pays Meta directly. In WhatsApp Manager, choose "Add payment method" on the
            Overview page.
          </Text>
          <Button
            secondary
            label="Open WhatsApp Manager"
            onPress={() => action.run(() => Linking.openURL(managerUrl))}
          />
        </>
      )}
      <Notice message={action.error} />
      {state.lastCheckedAt && (
        <Text style={ui.muted}>
          Checked {formatDate(istDate(new Date(state.lastCheckedAt)))} ·{" "}
          {formatTime(state.lastCheckedAt)}
          {state.quality ? ` · Quality ${state.quality.toLowerCase()}` : ""}
        </Text>
      )}
    </View>
  );
}

export function OwnerTest({
  state,
  test,
}: {
  state: WhatsappState;
  test: ReturnType<typeof useOwnerTest>;
}) {
  const { challenge, start, disabled, error } = test;
  if (state.test === "passed") return null;
  return (
    <View style={styles.card}>
      <Text style={styles.heading}>Owner test</Text>
      <Text style={styles.text}>
        Send a short phrase to the school's number from a different WhatsApp account. The school
        replies once. This proves that messages arrive before any student gets one.
      </Text>
      {state.test === "sent" ? (
        <Text accessibilityLiveRegion="polite" style={styles.text}>
          The reply is on its way. This page updates when it arrives.
        </Text>
      ) : challenge ? (
        <>
          <Text style={styles.text}>Send exactly this to {state.displayPhone}:</Text>
          <Text selectable style={ui.total}>
            {challenge.phrase}
          </Text>
          <Text style={ui.muted}>Valid until {formatTime(challenge.expiresAt)}</Text>
        </>
      ) : null}
      {state.test === "failed" && !challenge && <Notice message={reasonText(state.testReason)} />}
      <Notice message={error} />
      <Button
        secondary={!!challenge || state.test === "sent"}
        label={challenge || state.test !== "pending" ? "Start a new test" : "Start test"}
        disabled={disabled || state.readOnly}
        onPress={start}
      />
    </View>
  );
}
