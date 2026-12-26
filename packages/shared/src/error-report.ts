/** One place in the code. It never holds data. */
export type Place = { fn?: string; file: string; line: number; column: number };
/** Everything about an error that may leave the program. Its text is not part of it. */
export type ErrorSummary = {
  type: string;
  code?: string;
  /** Where it was thrown comes first. */
  places: Place[];
  cause?: ErrorSummary;
};

const maxPlaces = 30;
const maxDepth = 3;
const typeName = /^[A-Za-z_$][\w$]{0,63}$/;
// ECONNREFUSED or P2002, a Postgres code, an HTTP status, or a name like students_phone_key.
// Seven digits in a row could be part of a phone number.
const shortCode =
  /^(?!.*\d{7})(?:[A-Z][A-Z0-9_]{1,63}|[0-9A-Z]{5}|[1-5]\d\d|[a-z][a-z0-9_]{1,62})$/;

type Bag = Record<string, unknown>;
function bag(value: unknown): Bag {
  return typeof value === "object" && value !== null ? (value as Bag) : {};
}
/** A property can be a getter that throws. */
function read(value: Bag, key: string): unknown {
  try {
    return value[key];
  } catch {
    return undefined;
  }
}

function typeOf(error: unknown): string {
  if (typeof error !== "object" || error === null) return "NonError";
  const name = read(error as Bag, "name");
  // Our own classes keep the name "Error".
  const made = read(error as Bag, "constructor");
  const known = [name === "Error" ? null : name, typeof made === "function" ? made.name : null];
  return (
    known.find((one): one is string => typeof one === "string" && typeName.test(one)) ?? "Error"
  );
}

/** Prisma keeps the Postgres code and the constraint's name in different places. */
function codesOf(error: Bag) {
  const meta = bag(read(error, "meta"));
  const driver = bag(bag(read(meta, "driverAdapterError")).cause ?? read(error, "cause"));
  const found = [
    read(error, "code"),
    read(meta, "code"),
    read(driver, "originalCode"),
    bag(read(driver, "constraint")).index,
    bag(read(error, "$metadata")).httpStatusCode,
  ];
  const codes = found
    .map((code) => (typeof code === "number" ? String(code) : code))
    .filter((code): code is string => typeof code === "string" && shortCode.test(code));
  return [...new Set(codes)].join(" ") || undefined;
}

// Chrome, Node and Hermes write "at name (file:1:2)". Firefox and Safari write "name@file:1:2".
const frame =
  /^\s*(?:at (?:(?:async |new )*([\w$.<>]{1,80})(?: \[as [\w$]+\])? \()?|([\w$.<>/]{0,80})@)(?:address at )?([\w$:/.@+%()[\]-]{1,300}?):(\d{1,7}):(\d{1,9})\)?\s*$/;
const codeFile = /\.(?:[cm]?[jt]sx?|bundle)$|^node:[\w/]+$/;

/** Keep the part of a path that names our code, not the computer's folders. */
function fileOf(path: string) {
  if (/^https?:/.test(path)) return path;
  const inside = /(?:^|\/)((?:apps|packages|node_modules)\/.*)$/.exec(path)?.[1];
  // pnpm repeats the package's name behind its version.
  if (inside) return inside.replace(/^.*node_modules\//, "node_modules/");
  return path.startsWith("node:") ? path : (path.split("/").at(-1) ?? path);
}

function placesOf(error: Bag) {
  const stack = read(error, "stack");
  const text = read(error, "message");
  if (typeof stack !== "string") return [];
  // The stack repeats the text first. Someone could have typed a line that looks like a place.
  const start = typeof text === "string" && text ? stack.indexOf(text) : -1;
  const places: Place[] = [];
  for (const line of stack.slice(start < 0 ? 0 : start + String(text).length).split("\n")) {
    const [, chrome, firefox, path, row, column] = frame.exec(line.slice(0, 500)) ?? [];
    if (!path || !codeFile.test(path)) continue;
    const fn = chrome || firefox || undefined;
    places.push({
      ...(fn ? { fn } : {}),
      file: fileOf(path),
      line: Number(row),
      column: Number(column),
    });
    if (places.length === maxPlaces) break;
  }
  return places;
}

/**
 * Describe an error without its text. Texts of libraries can quote a phone number, a name,
 * a search, a password or a token, and no filter finds every name. The place in the code
 * shows which error it was.
 */
export function describeError(error: unknown, depth = 0): ErrorSummary {
  const fields = bag(error);
  const code = codesOf(fields);
  const many = read(fields, "errors");
  const cause = read(fields, "cause") ?? (Array.isArray(many) ? many[0] : undefined);
  return {
    type: typeOf(error),
    ...(code ? { code } : {}),
    places: placesOf(fields),
    ...(cause !== undefined && cause !== null && depth < maxDepth
      ? { cause: describeError(cause, depth + 1) }
      : {}),
  };
}

/** The summary in the form that Sentry reads. Its newest place comes last. */
export function sentryException(summary: ErrorSummary) {
  const values = [];
  for (let one: ErrorSummary | undefined = summary; one; one = one.cause) {
    const at = one.places.find((place) => !/^node[:_]/.test(place.file)) ?? one.places[0];
    values.push({
      type: one.type,
      value: [one.code, at && `${at.fn ?? "code"} in ${at.file}`].filter(Boolean).join(" · "),
      stacktrace: {
        frames: one.places
          .map(({ fn, file, line, column }) => ({
            function: fn ?? "?",
            filename: file,
            ...(/^https?:/.test(file) ? { abs_path: file } : {}),
            lineno: line,
            colno: column,
            in_app: !/^node[:_]/.test(file),
          }))
          .reverse(),
      },
    });
  }
  return { values: values.reverse() };
}
