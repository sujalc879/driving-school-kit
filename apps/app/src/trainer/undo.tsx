import type { Checklist } from "@ds/shared/contract";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { Button, styles } from "../ui/forms";
import { look } from "./common";

type Lesson = Checklist["lessons"][number];

export function UndoBar({
  lesson,
  deadline,
  disabled,
  undo,
}: {
  lesson: Lesson;
  deadline: number;
  disabled: boolean;
  undo: (id: string) => void;
}) {
  const ref = lesson.undo;
  const [elapsed, setElapsed] = useState(() => performance.now());
  const remaining = Math.ceil((deadline - elapsed) / 1000);
  useEffect(() => {
    const start = performance.now();
    setElapsed(start);
    if (start >= deadline) return;
    const timer = setInterval(() => {
      const current = performance.now();
      setElapsed(current);
      if (current >= deadline) clearInterval(timer);
    }, 250);
    return () => clearInterval(timer);
  }, [deadline]);
  if (!ref || remaining <= 0) return null;
  return (
    <View style={look.bar}>
      <View style={[styles.shell, look.split]}>
        <Text style={look.light}>
          Lesson {lesson.seq} complete · {remaining}s
        </Text>
        <Button
          secondary
          label="Undo"
          disabled={disabled}
          onPress={() => {
            if (performance.now() < deadline) undo(ref.tickId);
          }}
        />
      </View>
    </View>
  );
}
