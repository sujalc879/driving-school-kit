import type { AuditEntry } from "@ds/shared/contract";
import { useState } from "react";
import { Text, View } from "react-native";
import { entryActor, entryLines, entryTitle, recordTypes, when } from "../../src/admin/labels";
import { AdminPage, SchoolFilter, useSchoolFilter } from "../../src/admin/page";
import { useAudit, useSchoolDetail } from "../../src/api/hooks/admin";
import { Choices, More, State, ui } from "../../src/owner/ui";
import { Button, styles } from "../../src/ui/forms";

function Entry({ entry, only }: { entry: AuditEntry; only?: () => void }) {
  return (
    <View style={styles.card}>
      <Text style={styles.label}>{entryTitle(entry)}</Text>
      <Text style={ui.muted}>
        {when(entry.at)} · {entry.schoolName} · {entryActor(entry)}
      </Text>
      {entryLines(entry).map((line) => (
        <Text key={line} style={styles.text}>
          {line}
        </Text>
      ))}
      {only && (
        <View style={styles.row}>
          <Button secondary label="Only this record" onPress={only} />
        </View>
      )}
    </View>
  );
}

export default function AuditLog() {
  const schoolId = useSchoolFilter();
  const people = useSchoolDetail(schoolId).data?.users ?? [];
  const [actorId, setActor] = useState("");
  const [entity, setEntity] = useState("");
  const [entityId, setRecord] = useState("");
  const rows = useAudit({ schoolId, actorId, entity, entityId });
  return (
    <AdminPage title="Audit log">
      <SchoolFilter schoolId={schoolId} path="audit" />
      {entityId ? (
        <View style={styles.row}>
          <Text style={[styles.label, { alignSelf: "center" }]}>Only one record</Text>
          <Button secondary label="Show all records" onPress={() => setRecord("")} />
        </View>
      ) : (
        <Choices
          label="Record"
          all="All"
          options={recordTypes}
          selected={entity}
          change={setEntity}
        />
      )}
      {people.length > 0 && (
        <Choices
          label="Person"
          all="Everyone"
          options={people.map(({ id, name, role }) => ({ id, name: `${name} (${role})` }))}
          selected={actorId}
          change={setActor}
        />
      )}
      <State query={rows} empty="No entries here." />
      {rows.data?.map((entry) => (
        <Entry
          key={entry.id}
          entry={entry}
          only={entityId ? undefined : () => setRecord(entry.entityId)}
        />
      ))}
      <More query={rows} label="entries" />
      <Button
        secondary
        label="Refresh"
        disabled={rows.isFetching}
        onPress={() => void rows.refetch()}
      />
    </AdminPage>
  );
}
