import { withUnscopedUser } from "./client.js";

// Meta names a school only by its phone number ID (RESEARCH_NOTES §1.1). Call this
// after verifying the signature, then recheck the account under withSchool.
export async function findSchoolForWhatsapp(phoneNumberId: string): Promise<string | null> {
  const [row] = await withUnscopedUser(
    (tx) =>
      tx.$queryRaw<{ schoolId: string | null }[]>`
      SELECT public.whatsapp_find_school(${phoneNumberId}) AS "schoolId"`,
  );
  return row?.schoolId ?? null;
}
