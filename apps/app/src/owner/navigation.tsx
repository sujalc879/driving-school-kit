import { useRouter } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { Button, styles } from "../ui/forms";
import { ui } from "./ui";

const links = [
  ["Schedule", "Day and week", "schedule"],
  ["Students", "Profiles and progress", "students"],
  ["Fee collection", "Reports and exports", "fees"],
  ["Courses", "Fees and lessons", "courses"],
  ["Trainers", "Staff and availability", "trainers"],
  ["Settings", "School and holidays", "settings"],
] as const;
export function OwnerNavigation({ readOnly }: { readOnly: boolean }) {
  const router = useRouter();
  return (
    <>
      <Button
        label="+ Add student"
        disabled={readOnly}
        onPress={() => router.push("/(owner)/students/new")}
      />
      <View style={ui.wrap}>
        {links.map(([title, subtitle, path]) => (
          <Pressable
            key={path}
            accessibilityRole="button"
            style={ui.tile}
            onPress={() => router.push(`/(owner)/${path}`)}
          >
            <Text style={styles.heading}>{title} ›</Text>
            <Text style={ui.muted}>{subtitle}</Text>
          </Pressable>
        ))}
      </View>
    </>
  );
}
