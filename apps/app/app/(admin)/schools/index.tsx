import { useRouter } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import { AdminPage } from "../../../src/admin/page";
import { errorMessage } from "../../../src/api/client";
import { useSchools } from "../../../src/api/hooks/schools";
import { AccountActions } from "../../../src/auth/account-actions";
import { useAuth } from "../../../src/auth/context";
import { connectionLabel } from "../../../src/owner/whatsapp/labels";
import { CreateSchool } from "../../../src/schools/create-school";
import { EditPlan } from "../../../src/schools/edit-plan";
import { planText } from "../../../src/schools/plan-text";
import { Button, Notice, styles } from "../../../src/ui/forms";

export default function Schools() {
  const router = useRouter();
  const { state } = useAuth();
  const list = useSchools();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  return (
    <AdminPage title="Schools">
      {state.next === "signed_in" && state.supportEnded && (
        <Notice message="The support view ended. Open the school again if you still need it." />
      )}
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
            <Text style={styles.text}>{planText(school)}</Text>
            <Text style={styles.text}>WhatsApp · {connectionLabel[school.whatsapp]}</Text>
            {editing === school.id ? (
              <EditPlan school={school} close={() => setEditing(null)} />
            ) : (
              <View style={styles.row}>
                <Button
                  label="Open school"
                  onPress={() =>
                    router.push({ pathname: "/(admin)/schools/[id]", params: { id: school.id } })
                  }
                />
                <Button
                  secondary
                  label="Edit plan"
                  onPress={() => {
                    setCreating(false);
                    setEditing(school.id);
                  }}
                />
              </View>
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
    </AdminPage>
  );
}
