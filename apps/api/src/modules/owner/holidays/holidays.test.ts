import { expect, it } from "vitest";
import { fixture } from "../fixtures.js";

const a = fixture(),
  b = fixture();
it("isolates dates and rejects invalid calendars", async () => {
  const holiday = { date: "2027-01-06", reason: "Closed" };
  const created = await a.call("POST", "holidays", holiday);
  expect(created.statusCode).toBe(201);
  const path = `holidays/${created.json().id}`;
  expect((await a.call("POST", "holidays", holiday)).statusCode).toBe(409);
  expect((await b.call("GET", "holidays")).json().items).toEqual([]);
  expect((await b.call("PATCH", path, { reason: "Other" })).statusCode).toBe(404);
  expect((await b.call("DELETE", path)).statusCode).toBe(404);
  expect((await a.call("PATCH", path, { reason: "Break" })).json().reason).toBe("Break");
  expect((await a.call("DELETE", path)).statusCode).toBe(204);
  expect((await a.call("PATCH", "settings", { workingDays: [] })).statusCode).toBe(400);
  expect((await a.call("PATCH", "settings", { workingDays: [2, 4] })).json().workingDays).toEqual([
    2, 4,
  ]);
});
