import { expect, it } from "vitest";
import { z } from "zod";
import { describeError, sentryException } from "./error-report.js";

// None of these may ever leave the program.
const secrets = ["Ravi Kumar", "+919999912345", "9999912345", "hunter2-password", "eyJhbGciOi.a.b"];
const quoted = `Unique failed for ${secrets.join(", ")}`;

function clean(error: unknown) {
  const summary = describeError(error);
  const everything = JSON.stringify([summary, sentryException(summary)]);
  for (const secret of secrets) expect(everything).not.toContain(secret);
  expect(everything).not.toMatch(/Ravi|99999|hunter2|eyJ/);
  return summary;
}

it("describes an error without its text", () => {
  const plain = clean(new TypeError(quoted));
  expect(plain.type).toBe("TypeError");
  expect(plain.places[0]).toMatchObject({ file: "packages/shared/src/error-report.test.ts" });
  expect(plain.places[0]?.line).toBeGreaterThan(10);

  // What Prisma, Postgres, AWS, Node, Redis and Zod really attach.
  const prisma = Object.assign(new Error(`Invalid \`create()\` invocation: ${quoted}`), {
    name: "PrismaClientKnownRequestError",
    code: "P2002",
    meta: {
      modelName: "Student",
      driverAdapterError: {
        cause: {
          originalCode: "23505",
          originalMessage: quoted,
          constraint: { index: "students_school_id_phone_e164_key" },
        },
      },
    },
  });
  expect(clean(prisma)).toMatchObject({
    type: "PrismaClientKnownRequestError",
    code: "P2002 23505 students_school_id_phone_e164_key",
  });
  const aws = Object.assign(new Error(quoted), {
    name: "AccessDenied",
    $metadata: { httpStatusCode: 403, requestId: secrets[4] },
  });
  expect(clean(aws)).toMatchObject({ type: "AccessDenied", code: "403" });
  const redis = Object.assign(new Error(quoted), {
    name: "ReplyError",
    command: { name: "auth", args: [secrets[3]] },
  });
  expect(clean(redis)).toMatchObject({ type: "ReplyError" });
  const network = new TypeError("fetch failed", {
    cause: Object.assign(new Error(quoted), { code: "ECONNREFUSED", address: secrets[1] }),
  });
  expect(clean(network)).toMatchObject({ type: "TypeError", cause: { code: "ECONNREFUSED" } });
  const input = z.object({ phone: z.email() }).safeParse({ phone: secrets[1] }).error;
  expect(clean(input).type).toBe("ZodError");
  const several = clean(new AggregateError([new RangeError(quoted), prisma], quoted));
  expect(several).toMatchObject({ type: "AggregateError", cause: { type: "RangeError" } });

  // Our own classes keep the name "Error". Their class is more helpful.
  class ReceiptNotFound extends Error {}
  expect(clean(new ReceiptNotFound(quoted)).type).toBe("ReceiptNotFound");
});

it("never trusts what an error carries", () => {
  const odd = new Error(`Line one\n    at Ravi (file.js:99999:1)\n${quoted}`);
  expect(clean(odd).places[0]?.file).toBe("packages/shared/src/error-report.test.ts");
  for (const value of [quoted, 9999912345, null, undefined, Symbol("Ravi"), { phone: quoted }, []])
    expect(clean(value).places).toEqual([]);
  expect(clean(quoted).type).toBe("NonError");
  const names = [secrets[0], "x".repeat(65), 5];
  for (const name of names) expect(clean(Object.assign(new Error(), { name })).type).toBe("Error");
  // Long digits could be a phone number, and other shapes could be a password or a token.
  for (const code of ["9999912345", "a_9999912345", "hunter2-password", secrets[4], "", {}])
    expect(clean(Object.assign(new Error(), { code })).code).toBeUndefined();
  const hostile = new Proxy(new Error(quoted), {
    get() {
      throw new Error(quoted);
    },
  });
  expect(clean(hostile)).toEqual({ type: "Error", places: [] });

  const loop = new Error("a");
  loop.cause = loop;
  let depth = 0;
  for (let one = describeError(loop).cause; one; one = one.cause) depth++;
  expect(depth).toBe(3);
});

it("reads the stack of every browser and phone", () => {
  const from = (stack: string) => describeError(Object.assign(new Error(quoted), { stack })).places;
  const page = "https://app.example.test/_expo/static/js/web/entry-1f2e.js";
  expect(from(`Error: ${quoted}\n    at async Home.render (${page}:1:23456)`)).toEqual([
    { fn: "Home.render", file: page, line: 1, column: 23456 },
  ]);
  expect(from(`render@${page}:1:5\n@${page}:2:6`)).toEqual([
    { fn: "render", file: page, line: 1, column: 5 },
    { file: page, line: 2, column: 6 },
  ]);
  expect(from("Error: x\n    at tick (address at index.android.bundle:1:77)")).toEqual([
    { fn: "tick", file: "index.android.bundle", line: 1, column: 77 },
  ]);
  // The address of a page can hold a search or a record, so it is not a place in the code.
  expect(from(`at x (https://app.example.test/students?q=Ravi:1:2)`)).toEqual([]);
  expect(from("at x (https://app.example.test/_expo/a.js?q=Ravi:1:2)")).toEqual([]);
  const deep = `/app/node_modules/.pnpm/pg@8.23.1/node_modules/pg/lib/client.js:9:9`;
  expect(from(`Error\n    at Client.end (${deep})\n    at node:internal/timers:5:1`)).toEqual([
    { fn: "Client.end", file: "node_modules/pg/lib/client.js", line: 9, column: 9 },
    { file: "node:internal/timers", line: 5, column: 1 },
  ]);
  const long = Array.from({ length: 99 }, (_, i) => `    at f (/app/apps/api/a.js:${i + 1}:1)`);
  expect(from(long.join("\n"))).toHaveLength(30);
});

it("gives Sentry the newest place last and the first cause first", () => {
  const cause = Object.assign(new Error(quoted), {
    code: "ECONNREFUSED",
    stack: "Error\n    at connect (node:net:10:1)\n    at open (/app/apps/api/src/a.ts:3:4)",
  });
  const error = new TypeError(quoted, { cause });
  error.stack =
    "TypeError\n    at f (/app/apps/api/src/b.ts:1:2)\n    at g (/app/apps/api/src/c.ts:5:6)";
  expect(sentryException(describeError(error))).toEqual({
    values: [
      {
        type: "Error",
        value: "ECONNREFUSED · open in apps/api/src/a.ts",
        stacktrace: {
          frames: [
            { function: "open", filename: "apps/api/src/a.ts", lineno: 3, colno: 4, in_app: true },
            { function: "connect", filename: "node:net", lineno: 10, colno: 1, in_app: false },
          ],
        },
      },
      {
        type: "TypeError",
        value: "f in apps/api/src/b.ts",
        stacktrace: {
          frames: [
            { function: "g", filename: "apps/api/src/c.ts", lineno: 5, colno: 6, in_app: true },
            { function: "f", filename: "apps/api/src/b.ts", lineno: 1, colno: 2, in_app: true },
          ],
        },
      },
    ],
  });
});
