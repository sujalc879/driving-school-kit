import { formatDate, formatINR } from "@ds/shared";
import { type SchoolProfile, updateSchoolProfileSchema } from "@ds/shared/contract";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Text, View } from "react-native";
import { useSupport } from "../../src/admin/support";
import { errorMessage } from "../../src/api/client";
import { useCollections } from "../../src/api/hooks/payments";
import { useSaveProfile, useSchoolProfile } from "../../src/api/hooks/schools";
import { AccountActions } from "../../src/auth/account-actions";
import { Attention } from "../../src/owner/attention";
import { OwnerNavigation } from "../../src/owner/navigation";
import { State, ui } from "../../src/owner/ui";
import { WhatsappSummary } from "../../src/owner/whatsapp/summary";
import { NotificationCard } from "../../src/push";
import { Button, Field, Notice, Page, styles, useAction } from "../../src/ui/forms";

function NameForm({ profile, close }: { profile: SchoolProfile; close: () => void }) {
  const save = useSaveProfile();
  const action = useAction();
  const { handleSubmit, control } = useForm({
    resolver: zodResolver(updateSchoolProfileSchema),
    defaultValues: { name: profile.name },
  });
  return (
    <View style={styles.card}>
      <Field name="name" control={control} label="School name" autoCapitalize="words" />
      <Notice message={action.error} />
      <Button
        label="Save"
        disabled={action.pending}
        onPress={handleSubmit((body) =>
          action.run(async () => {
            await save.mutateAsync(body);
            close();
          }),
        )}
      />
      <Button label="Cancel" secondary disabled={action.pending} onPress={close} />
    </View>
  );
}
function CollectionTiles({ query }: { query: ReturnType<typeof useCollections> }) {
  if (query.error || !query.data) return <State query={query} />;
  const { today, todayPaise, monthPaise, outstandingPaise } = query.data;
  return (
    <>
      <Text style={styles.label}>Collections · {formatDate(today)}</Text>
      <View style={ui.wrap}>
        {(
          [
            ["Today", todayPaise],
            ["This month", monthPaise],
            ["Outstanding", outstandingPaise],
          ] as const
        ).map(([label, amount]) => (
          <View style={ui.tile} key={label}>
            <Text style={ui.muted}>{label}</Text>
            <Text style={ui.total}>{formatINR(amount)}</Text>
          </View>
        ))}
      </View>
    </>
  );
}
export default function Home() {
  const school = useSchoolProfile();
  const collections = useCollections();
  const support = useSupport();
  const [edit, setEdit] = useState(false);
  const action = useAction();
  return (
    <Page title="Home">
      {school.isPending && <Text style={styles.text}>Loading school…</Text>}
      <Notice message={school.error && errorMessage(school.error)} />
      {school.data && (
        <>
          <Text style={styles.heading}>{school.data.name}</Text>
          <NotificationCard />
          <CollectionTiles query={collections} />
          <WhatsappSummary readOnly={school.data.readOnly} />
          <Attention readOnly={school.data.readOnly} />
          <OwnerNavigation readOnly={school.data.readOnly} />
          {edit ? (
            <NameForm profile={school.data} close={() => setEdit(false)} />
          ) : (
            !support && <Button label="Edit school name" onPress={() => setEdit(true)} />
          )}
        </>
      )}
      <Button
        label="Reload school"
        secondary
        disabled={school.isFetching || action.pending}
        onPress={() =>
          void action.run(async () => {
            await Promise.all([
              school.refetch({ throwOnError: true }),
              collections.refetch({ throwOnError: true }),
            ]);
            setEdit(false);
          })
        }
      />
      <AccountActions />
    </Page>
  );
}
