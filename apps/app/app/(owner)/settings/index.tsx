import {
  logoSchema,
  type Settings,
  settingsSchema,
  updateSettingsSchema,
} from "@ds/shared/contract";
import { zodResolver } from "@hookform/resolvers/zod";
import { launchImageLibraryAsync } from "expo-image-picker";
import { useRouter } from "expo-router";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Image, Text, View } from "react-native";
import { useOwner, useSettings, useWrite } from "../../../src/api/hooks/owner";
import { Holidays } from "../../../src/owner/holidays";
import { Choice, OwnerPage, State } from "../../../src/owner/ui";
import { NotificationSetting } from "../../../src/push";
import { Button, Field, Notice, styles } from "../../../src/ui/forms";
export default function SettingsPage() {
  const { data } = useSettings();
  return (
    <OwnerPage title="Settings">
      {data && (
        <>
          <School settings={data} />
          <Whatsapp />
          <NotificationSetting />
          <Logo visible={data.hasLogo} readOnly={data.readOnly} />
          <Holidays today={data.today} readOnly={data.readOnly} />
        </>
      )}
    </OwnerPage>
  );
}
function Whatsapp() {
  const router = useRouter();
  return (
    <View style={styles.card}>
      <Text style={styles.heading}>WhatsApp</Text>
      <Text style={styles.text}>
        Send receipts and lesson updates from the school's own number.
      </Text>
      <Button label="WhatsApp settings" onPress={() => router.push("/(owner)/settings/whatsapp")} />
    </View>
  );
}
function editable({ name, phone, address, receiptPrefix, workingDays }: Settings) {
  return { name, phone, address, receiptPrefix, workingDays };
}
function School({ settings: s }: { settings: Settings }) {
  const action = useWrite(),
    [saved, setSaved] = useState(false);
  const {
    control,
    watch,
    setValue,
    handleSubmit,
    reset,
    formState: { errors, dirtyFields, isDirty },
  } = useForm({
    resolver: zodResolver(updateSettingsSchema),
    defaultValues: editable(s),
  });
  const days = watch("workingDays") ?? [];
  return (
    <View style={styles.card}>
      <Text style={styles.heading}>School profile</Text>
      <Field name="name" control={control} label="School name" />
      <Field name="address" control={control} label="Address" nullable multiline />
      <Field name="phone" control={control} label="Phone" nullable keyboardType="phone-pad" />
      <Field
        name="receiptPrefix"
        control={control}
        label="Receipt prefix"
        autoCapitalize="characters"
      />
      <Text style={styles.label}>Working days</Text>
      <View style={styles.row}>
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day, i) => (
          <Choice
            key={day}
            label={day}
            selected={days.includes(i + 1)}
            onPress={() => {
              setSaved(false);
              setValue(
                "workingDays",
                days.includes(i + 1) ? days.filter((d) => d !== i + 1) : [...days, i + 1].sort(),
                { shouldValidate: true, shouldDirty: true },
              );
            }}
          />
        ))}
      </View>
      <Notice message={errors.workingDays?.message ?? action.error} />
      {saved && !isDirty && !action.error && <Text style={styles.text}>Settings saved</Text>}
      <Button
        label="Save settings"
        disabled={action.pending || s.readOnly || !isDirty}
        onPress={handleSubmit((input) =>
          action.run(async () => {
            setSaved(false);
            const patch = Object.fromEntries(
              Object.entries(input).filter(([key]) => Object.hasOwn(dirtyFields, key)),
            );
            const updated = await action.send(
              "PATCH",
              "settings",
              updateSettingsSchema.parse(patch),
              settingsSchema,
            );
            if (updated) reset(editable(updated));
            setSaved(true);
          }),
        )}
      />
    </View>
  );
}
function Logo({ visible, readOnly }: { visible: boolean; readOnly: boolean }) {
  const path = "settings/logo",
    logo = useOwner(path, logoSchema, visible),
    action = useWrite();
  return (
    <View style={styles.card}>
      <Text style={styles.heading}>School logo</Text>
      {visible && <State query={logo} />}
      {visible && logo.data && (
        <Image
          accessibilityLabel="School logo"
          resizeMode="contain"
          style={{ height: 100, width: 160 }}
          source={{ uri: `data:${logo.data.mimeType};base64,${logo.data.base64}` }}
        />
      )}
      <Text style={styles.text}>PNG or JPEG up to 512 KiB</Text>
      <Button
        label="Choose logo"
        disabled={action.pending || readOnly}
        onPress={() =>
          action.run(async () => {
            const result = await launchImageLibraryAsync({
              mediaTypes: ["images"],
              base64: true,
              quality: 0.85,
            });
            if (result.canceled) return;
            const base64 = result.assets[0]?.base64;
            if (!base64 || base64.length > 699052)
              throw new Error("Choose a PNG or JPEG up to 512 KiB");
            await action.send(
              "PUT",
              path,
              logoSchema.parse({
                base64,
                mimeType: base64.startsWith("iVBOR") ? "image/png" : "image/jpeg",
              }),
            );
          })
        }
      />
      {visible && (
        <Button
          label="Remove logo"
          secondary
          disabled={action.pending || readOnly}
          onPress={() => action.run(() => action.send("DELETE", path))}
        />
      )}
      <Notice message={action.error} />
    </View>
  );
}
