import type { Tx } from "./client.js";

export async function takeReceiptNumber(tx: Tx, schoolId: string, year: string): Promise<number> {
  const [counter] = await tx.$queryRaw<{ last_no: number }[]>`
    INSERT INTO receipt_counters (school_id, fy, last_no)
    VALUES (${schoolId}::uuid, ${year}, 1)
    ON CONFLICT (school_id, fy) DO UPDATE SET last_no = receipt_counters.last_no + 1
    RETURNING last_no
  `;
  if (!counter) throw new Error("Receipt counter did not return a number");
  return counter.last_no;
}
