import { courseSchema } from "@ds/shared/contract";
import { expect, it } from "vitest";
import { fixture } from "../fixtures.js";

const a = fixture(),
  b = fixture();
it("edits only this school's course and replaces the ordered list", async () => {
  const create = await a.call("POST", "courses", { name: "City", feePaise: 650000 });
  expect(create.statusCode).toBe(201);
  const c = courseSchema.parse(create.json());
  expect(c.lessons).toHaveLength(25);
  const path = `courses/${c.id}`;
  expect((await b.call("GET", path)).statusCode).toBe(404);
  expect((await b.call("PATCH", path, { name: "Foreign" })).statusCode).toBe(404);
  expect((await b.call("GET", "courses")).json().items).toHaveLength(0);
  expect((await a.call("PATCH", path, { lessons: [] })).statusCode).toBe(400);
  const lessons = ["Start", "Stop"];
  expect((await a.call("PATCH", path, { lessons })).json()).toMatchObject({ lessons });
  expect((await a.call("GET", path)).json()).toMatchObject({ lessons, feePaise: 650000 });
});
