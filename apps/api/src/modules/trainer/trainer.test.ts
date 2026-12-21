import { withSchool } from "@ds/db";
import { expect, it } from "vitest";
import { classroom } from "./fixtures.js";

const a = classroom(),
  b = classroom();
it("returns only Suresh's Today cards", async () => {
  const ravi = await a.enroll(),
    other = await a.enroll(3, "Other"),
    foreign = await b.enroll();
  const res = await ravi.request("GET", "today");
  expect(res.statusCode).toBe(200);
  expect(res.json().items).toMatchObject([
    { name: "Ravi", startsAt: "2027-01-04T01:30:00.000Z", done: 0, total: 3 },
  ]);
  expect((await ravi.request("GET", ravi.path)).json().lessons).toHaveLength(3);
  expect((await ravi.request("GET", "students")).json().items).toMatchObject([{ name: "Ravi" }]);
  for (const row of [other, foreign]) {
    for (const path of [
      row.path,
      `today?cursor=${row.sessions[0]?.id}`,
      `students?cursor=${row.enrollmentId}`,
    ])
      expect((await ravi.request("GET", path)).statusCode).toBe(404);
  }
  for (const path of [ravi.path, "students", "today"]) {
    expect((await ravi.request("GET", `${path}?schoolId=${b.schoolId}`)).statusCode).toBe(400);
    expect((await ravi.request("GET", path, undefined, "")).statusCode).toBe(401);
    expect((await ravi.request("GET", path, undefined, ravi.token, "bad")).statusCode).toBe(426);
  }
  expect((await a.call("GET", ravi.path)).statusCode).toBe(200);
  expect((await b.call("GET", ravi.path)).statusCode).toBe(404);
  expect((await a.call("GET", ravi.path, undefined, ravi.token)).statusCode).toBe(403);
  const regen = `enrollments/${ravi.enrollmentId}/regenerate`;
  expect((await a.call("POST", regen, {})).json()).toEqual({ scheduled: 0, needsAttention: 0 });
  expect((await b.call("POST", regen, {})).statusCode).toBe(404);
  expect((await a.call("POST", regen, { schoolId: a.schoolId })).statusCode).toBe(400);
  await withSchool(a.schoolId, (tx) =>
    tx.classSession.update({
      where: { id: ravi.sessions[0]?.id },
      data: { status: "needs_attention" },
    }),
  );
  const attention = "schedule/needs-attention";
  expect((await a.call("GET", attention)).json().items).toMatchObject([
    { name: "Ravi", trainerName: "Suresh" },
  ]);
  expect((await b.call("GET", attention)).json().items).toEqual([]);
  expect((await b.call("GET", `${attention}?cursor=${ravi.sessions[0]?.id}`)).statusCode).toBe(404);
  expect((await a.call("GET", attention, undefined, ravi.token)).statusCode).toBe(403);
});
