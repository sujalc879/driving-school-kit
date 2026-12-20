import { useState } from "react";
import { Text, View } from "react-native";
import { errorMessage } from "../../src/api/client";
import { useSchools } from "../../src/api/hooks/schools";
import { AccountActions } from "../../src/auth/account-actions";
import { CreateSchool } from "../../src/schools/create-school";
import { EditPlan } from "../../src/schools/edit-plan";
import { Button, Notice, Page, styles } from "../../src/ui/forms";

const displayDate = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
export default function Schools() {
  const list = useSchools();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  return (
    <Page title="Schools">
      {creating ? (
        <CreateSchool
          done={(name) => {
            setCreating(false);
            setMessage(`${name} created`);
          }}
          cancel={() => setCreating(false)}
        />
      ) : (
        <Button
          label="Create school"
          onPress={() => {
            setMessage("");
            setEditing(null);
            setCreating(true);
          }}
        />
      )}
      {message.length > 0 && (
        <Text accessibilityLiveRegion="polite" style={styles.text}>
          {message}
        </Text>
      )}
      <Notice message={list.error && errorMessage(list.error)} />
      {list.isPending && <Text style={styles.text}>Loading schools…</Text>}
      {list.data?.pages[0]?.items.length === 0 && <Text style={styles.text}>No schools yet.</Text>}
      {list.data?.pages
        .flatMap((page) => page.items)
        .map((school) => (
          <View key={school.id} style={styles.card}>
            <Text style={styles.heading}>{school.name}</Text>
            <Text style={styles.text}>
              {school.planStatus} · {school.readOnly ? "Read-only" : "Can make changes"} ·{" "}
              {school.receiptPrefix}
            </Text>
            <Text style={styles.text}>
              {school.expiryDate
                ? `Last usable day ${displayDate.format(new Date(`${school.expiryDate}T00:00:00Z`))}`
                : "No expiry date"}
            </Text>
            {editing === school.id ? (
              <EditPlan school={school} close={() => setEditing(null)} />
            ) : (
              <Button
                secondary
                label="Edit plan"
                onPress={() => {
                  setCreating(false);
                  setEditing(school.id);
                }}
              />
            )}
          </View>
        ))}
      {list.hasNextPage && (
        <Button
          label="More schools"
          secondary
          disabled={list.isFetching}
          onPress={() => void list.fetchNextPage()}
        />
      )}
      <Button
        label="Reload schools"
        secondary
        disabled={list.isFetching}
        onPress={() => void list.refetch()}
      />
      <AccountActions />
    </Page>
  );
}
