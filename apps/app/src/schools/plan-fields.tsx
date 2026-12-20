import { type PlanStatus, planStatusSchema } from "@ds/shared/contract";
import { Text, View } from "react-native";
import { Button, styles } from "../ui/forms";

export function PlanStatusField({
  value,
  onChange,
}: {
  value: PlanStatus | undefined;
  onChange: (status: PlanStatus) => void;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>Plan status · {value}</Text>
      <View style={styles.row}>
        {planStatusSchema.options.map((status) => (
          <Button
            key={status}
            label={status[0]?.toUpperCase() + status.slice(1)}
            secondary={status !== value}
            onPress={() => onChange(status)}
          />
        ))}
      </View>
    </View>
  );
}
