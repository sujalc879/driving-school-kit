import type { AuditEntry } from "@ds/shared/contract";

type Recorded = NonNullable<AuditEntry["after"]>;
type Value = Recorded[string];

const hidden = "Hidden";
// The code never writes a secret to the audit log. This is the second lock on the door.
const secretName =
  /token|secret|passw|hash|digest|cipher|phrase|credential|signature|cookie|authorization|^pin$|enc$/i;
const secretValue =
  /^v1\.[\w.+/=-]{16,}|Expo(nent)?PushToken\[|^\$argon2|^ey[\w-]+\.[\w-]+\.|^[a-f0-9]{64}$|-----BEGIN/;

function clean(value: unknown, depth = 0): Value {
  if (typeof value === "string") {
    if (secretValue.test(value)) return hidden;
    return value.length > 500 ? `${value.slice(0, 499)}…` : value;
  }
  if (typeof value === "number" || typeof value === "boolean" || value === null) return value;
  if (depth > 4) return "…";
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => clean(item, depth + 1));
  if (typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        secretName.test(key) ? hidden : clean(item, depth + 1),
      ]),
    );
  return null;
}

/** One side of an audit entry. Lesson ticks store a digest there, which says nothing. */
export function recorded(value: unknown): AuditEntry["before"] {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  return clean(value) as Recorded;
}
