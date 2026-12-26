import { ownerIdSchema } from "@ds/shared/contract";
import { useLocalSearchParams, usePathname, useRouter } from "expo-router";
import type { PropsWithChildren } from "react";
import { Text, View } from "react-native";
import { useSchoolDetail } from "../api/hooks/admin";
import { Button, Page, styles } from "../ui/forms";

const links = [
  ["Schools", "schools"],
  ["Messages", "messages"],
  ["Failed jobs", "jobs"],
  ["Templates", "templates"],
  ["Audit log", "audit"],
] as const;

export function AdminPage({ title, children }: PropsWithChildren<{ title: string }>) {
  const router = useRouter();
  const [, current] = usePathname().split("/");
  return (
    <Page
      wide
      title={title}
      before={
        <View style={styles.row}>
          {links.map(([label, path]) => (
            <Button
              key={path}
              label={label}
              secondary={path !== current}
              onPress={() => router.push(`/(admin)/${path}`)}
            />
          ))}
        </View>
      }
    >
      {children}
    </Page>
  );
}

/** The school that a link limited this list to. Anything else in the address is ignored. */
export function useSchoolFilter() {
  const { schoolId } = useLocalSearchParams<{ schoolId?: string }>();
  return ownerIdSchema.safeParse({ id: schoolId }).data?.id;
}
export function SchoolFilter({
  schoolId,
  path,
}: {
  schoolId?: string;
  path: "messages" | "audit";
}) {
  const router = useRouter();
  const { data } = useSchoolDetail(schoolId);
  if (!schoolId)
    return (
      <Text style={styles.text}>All schools. To see only one, open it under Schools first.</Text>
    );
  return (
    <View style={styles.row}>
      <Text style={[styles.label, { alignSelf: "center" }]}>
        Only {data?.school.name ?? "this school"}
      </Text>
      <Button
        secondary
        label="Show all schools"
        onPress={() => router.replace(`/(admin)/${path}`)}
      />
    </View>
  );
}
