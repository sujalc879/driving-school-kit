import {
  acceptedSchema,
  type Connect as ConnectInput,
  fakeSignup,
  type SignupAttempt,
  signupAttemptSchema,
  type WhatsappState,
} from "@ds/shared/contract";
import { useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useEffect, useRef, useState } from "react";
import { Text, TextInput, View } from "react-native";
import { useOnline } from "../../api/hooks/payments";
import { unconfirmed } from "../../api/hooks/whatsapp";
import { useAuth } from "../../auth/context";
import { Button, Notice, styles, useAction } from "../../ui/forms";
import { Choice } from "../ui";
import { type FacebookSdk, loadMeta, openSignup } from "./meta-signup";

const path = "/v1/owner/whatsapp";
type Mode = ConnectInput["mode"];
type Ready = { attempt: SignupAttempt; sdk?: FacebookSdk };

type Props = { state: WhatsappState; onSubmitted?: () => void };

/** Connect a number in the browser. The server verifies it before anything changes. */
export function Connect({ state, onSubmitted }: Props) {
  const { sessions } = useAuth();
  const cache = useQueryClient();
  const action = useAction();
  const online = useOnline();
  const [mode, setMode] = useState<Mode>("coexistence");
  const [pin, setPin] = useState("");
  const [ready, setReady] = useState<Ready>();
  // Meta's answer works once. Keep it until the server confirms, and send the same one again.
  const [answer, setAnswer] = useState<ConnectInput>();
  const popup = useRef<AbortController>(null);
  useEffect(() => () => popup.current?.abort(), []);
  const simulated = state.driver === "fake";
  const locked = state.readOnly || !online || action.pending;
  const invalidPin = mode === "new" && !/^\d{6}$/.test(pin);

  async function submit(input: ConnectInput) {
    setAnswer(input);
    try {
      acceptedSchema.parse(
        await sessions.request(`${path}/connect`, { method: "POST", body: input }),
      );
    } catch (error) {
      if (unconfirmed(error)) throw new Error("The server did not confirm this. Try again.");
      setAnswer(undefined);
      setReady(undefined);
      throw error;
    } finally {
      void cache.invalidateQueries({ queryKey: ["owner", "whatsapp"] });
    }
    setAnswer(undefined);
    setReady(undefined);
    setPin("");
    onSubmitted?.();
  }
  const build = (attempt: SignupAttempt, result: ReturnType<typeof fakeSignup>): ConnectInput => {
    const input = { attemptId: attempt.attemptId, state: attempt.state, ...result };
    return mode === "new" ? { ...input, mode, pin } : { ...input, mode };
  };

  // Prepare first. The popup itself has to open directly from the second press.
  const start = () =>
    action.run(async () => {
      const attempt = signupAttemptSchema.parse(
        await sessions.request(`${path}/signup`, {
          method: "POST",
          body: { clientRequestId: randomUUID() },
        }),
      );
      if (simulated) return submit(build(attempt, fakeSignup(attempt.attemptId, mode)));
      setReady({ attempt, sdk: await loadMeta(attempt) });
    });
  const open = () =>
    action.run(async () => {
      if (!ready?.sdk) return;
      const controller = new AbortController();
      popup.current = controller;
      const result = await openSignup(ready.sdk, ready.attempt, mode, controller.signal);
      if (!result) {
        setReady(undefined);
        throw new Error("Sign-up was closed before it finished.");
      }
      await submit(build(ready.attempt, result));
    });

  return (
    <View style={styles.card}>
      <Text style={styles.heading}>Connect WhatsApp for {state.schoolName}</Text>
      {state.status === "connected" && (
        <Text style={styles.text}>
          The current number stays in use until the new one is verified.
        </Text>
      )}
      <View style={styles.row}>
        <Choice
          label="Keep using the WhatsApp Business app (recommended)"
          selected={mode === "coexistence"}
          disabled={!!ready || locked}
          onPress={() => setMode("coexistence")}
        />
        <Choice
          label="Use a new number that is not on WhatsApp"
          selected={mode === "new"}
          disabled={!!ready || locked}
          onPress={() => setMode("new")}
        />
      </View>
      {mode === "new" && (
        <View style={styles.field}>
          <Text style={styles.label}>Six-digit PIN</Text>
          <TextInput
            accessibilityLabel="Six-digit PIN"
            style={styles.input}
            inputMode="numeric"
            maxLength={6}
            autoComplete="off"
            value={pin}
            editable={!ready && !locked}
            onChangeText={(value) => setPin(value.replace(/\D/g, "").slice(0, 6))}
          />
          <Text style={styles.text}>
            Choose a PIN and keep it safe. Meta asks for it if you move this number later.
          </Text>
        </View>
      )}
      <Notice message={action.error} />
      {answer && !action.pending ? (
        <Button
          label="Try again"
          disabled={locked}
          onPress={() => action.run(() => submit(answer))}
        />
      ) : ready ? (
        <Button label="Continue with Facebook" disabled={locked} onPress={open} />
      ) : (
        <Button
          label={simulated ? "Simulate connection" : "Connect WhatsApp"}
          disabled={locked || invalidPin}
          onPress={start}
        />
      )}
      {!simulated && (
        <Text style={styles.text}>
          Have the phone with this number ready. Sign in with the Facebook account that manages your
          business.
        </Text>
      )}
    </View>
  );
}
