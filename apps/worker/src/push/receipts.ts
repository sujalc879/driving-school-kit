import { noJson, type Prisma, withSchool } from "@ds/db";
import { deadPhone, type PushDriver } from "@ds/integrations/push";
import { now } from "@ds/shared/time";
import { z } from "zod";
import { eachSchool, pageSize } from "../paging.js";
import { forgetPhones } from "./deliver.js";

const ticketsSchema = z.array(z.object({ deviceId: z.uuid(), ticket: z.string() }));
// Expo recommends asking after 15 minutes and forgets receipts after a day.
const wait = 15 * 60_000;
const day = 24 * 60 * 60_000;

const due = (at: Date) =>
  ({
    tickets: { not: noJson },
    recordedAt: { lte: new Date(+at - wait) },
  }) satisfies Prisma.PushEventWhereInput;

async function checkSchool(driver: PushDriver, schoolId: string, at: Date) {
  let cursor: string | undefined;
  for (;;) {
    const rows = await withSchool(schoolId, (tx) =>
      tx.pushEvent.findMany({
        where: { ...due(at), id: { gt: cursor } },
        orderBy: { id: "asc" },
        take: pageSize,
        select: { id: true, tickets: true, recordedAt: true },
      }),
    );
    if (!rows.length) return;
    const events = rows.map((row) => ({ ...row, tickets: ticketsSchema.parse(row.tickets) }));
    const receipts = await driver.receipts(
      events.flatMap((event) => event.tickets.map(({ ticket }) => ticket)),
    );
    await withSchool(schoolId, async (tx) => {
      for (const { id, tickets, recordedAt } of events) {
        const sentAt = recordedAt ?? at;
        const answers = tickets.map((t) => ({ ...t, receipt: receipts.get(t.ticket) }));
        const errors = answers.flatMap(({ deviceId, receipt }) =>
          receipt && !receipt.delivered ? [{ deviceId, error: receipt.error }] : [],
        );
        const dead = errors.filter((e) => e.error === deadPhone).map((e) => e.deviceId);
        await forgetPhones(tx, dead, sentAt);
        const open = +at - +sentAt < day ? answers.filter((a) => !a.receipt) : [];
        // It failed only if no phone got it and no answer is still missing.
        const refused = errors.find((e) => e.error !== deadPhone);
        const failed = !!refused && errors.length === answers.length;
        if (refused) console.error(`Push receipt: ${refused.error}`);
        await tx.pushEvent.updateMany({
          where: { id, status: "recorded" },
          data: failed
            ? { status: "failed", reason: refused.error, tickets: noJson }
            : {
                tickets: open.length
                  ? open.map(({ deviceId, ticket }) => ({ deviceId, ticket }))
                  : noJson,
              },
        });
      }
    });
    if (rows.length < pageSize) return;
    cursor = rows.at(-1)?.id;
  }
}

/** Ask Expo what became of earlier pushes, and forget the phones that are gone. */
export async function checkPushReceipts(driver: PushDriver, at = now()) {
  let failed = false;
  await eachSchool(
    async (schoolId) => {
      await checkSchool(driver, schoolId, at).catch(() => {
        failed = true;
      });
    },
    { pushEvents: { some: due(at) } },
  );
  if (failed) throw Error("Push receipts are incomplete");
}
