import type { Prisma, Tx } from "@ds/db";
import type { WhatsappServer } from "@ds/integrations/whatsapp";
import { studentMessageTypes } from "@ds/shared";
import { templateNameSchema, type WhatsappState } from "@ds/shared/contract";
import { isSchoolReadOnly } from "@ds/shared/schools";
import type { Actor } from "../common.js";

const working = ["submitted", "exchanged", "bound", "subscribed", "registered"];

/**
 * Failures the owner can still act on: the latest attempt of a recent message to a current
 * student who still accepts WhatsApp. Turning WhatsApp off for the student clears them.
 */
export const unresolvedFailures = (at: Date): Prisma.MessageWhereInput => ({
  relatedType: { in: [...studentMessageTypes] },
  createdAt: { gte: new Date(+at - 30 * 86_400_000) },
  retry: { is: null },
  student: { archivedAt: null, optedOutAt: null, whatsappOptIn: true },
  OR: [{ status: "failed" }, { uncertainAt: { not: null } }],
});

type OwnerTest = { stage: string; expiresAt: Date; errorCode: string | null };
function testState(
  passed: boolean,
  test: OwnerTest | null,
  at: Date,
): Pick<WhatsappState, "test" | "testReason"> {
  if (passed) return { test: "passed", testReason: null };
  if (test?.stage === "sent") return { test: "sent", testReason: null };
  if (!test || test.stage === "matched" || (test.stage === "pending" && test.expiresAt > at))
    return { test: "pending", testReason: null };
  return { test: "failed", testReason: test.errorCode ?? "test_expired" };
}

/** Everything the Settings screen shows. It never includes a code, token or provider ID. */
export async function whatsappState(
  tx: Tx,
  { at }: Actor,
  { driver }: WhatsappServer,
  webUrl: string,
): Promise<WhatsappState> {
  const school = await tx.school.findFirstOrThrow({
    select: { name: true, planStatus: true, planExpiresAt: true },
  });
  // An account that belongs to another driver cannot send from this server.
  const account = await tx.whatsappAccount.findFirst({
    where: { driver, status: { not: "disconnected" }, generationId: { not: null } },
  });
  const signup = await tx.whatsappAttempt.findFirst({
    where: { kind: "signup", stage: { in: [...working, "completed", "failed"] } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true, stage: true, errorCode: true, createdAt: true },
  });
  const connecting = working.includes(signup?.stage ?? "");
  const base = {
    schoolName: school.name,
    failedCount: await tx.message.count({ where: unresolvedFailures(at) }),
    readOnly: isSchoolReadOnly(school.planStatus, school.planExpiresAt, at),
    driver,
    webUrl,
  };
  if (!account)
    return {
      ...base,
      status: connecting ? "connecting" : "disconnected",
      reason: signup?.errorCode ?? null,
      displayName: null,
      displayPhone: null,
      quality: null,
      lastCheckedAt: null,
      templates: [],
      billing: "unknown",
      test: "pending",
      testReason: null,
    };
  const templates = await tx.whatsappTemplate.findMany();
  const test = await tx.whatsappAttempt.findFirst({
    where: { kind: "test", generationId: account.generationId, stage: { not: "superseded" } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { stage: true, expiresAt: true, errorCode: true },
  });
  // A working connection stays in use while a new sign-up runs or after it fails. Mention a
  // failed try for one day. The sign-up behind this account has no say once the account works.
  const recent = signup && +signup.createdAt > +at - 86_400_000;
  const failure = recent && signup.id !== account.generationId ? signup.errorCode : null;
  return {
    ...base,
    status: account.status,
    reason: account.statusReason ?? (connecting ? "setup_in_progress" : failure),
    displayName: account.displayName,
    displayPhone: account.displayPhone,
    quality: account.qualityRating,
    lastCheckedAt: account.lastCheckedAt?.toISOString() ?? null,
    templates: templateNameSchema.options.flatMap((name) => {
      const row = templates.find((t) => t.name === name);
      if (!row) return [];
      const { language, version, status, rejectReason } = row;
      return [{ name, language, version, status, reason: rejectReason }];
    }),
    billing: account.billingStatus as WhatsappState["billing"],
    ...testState(!!account.testPassedAt, test, at),
  };
}
