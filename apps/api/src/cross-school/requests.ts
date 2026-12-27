import { randomUUID } from "node:crypto";
import { fakeSignup } from "@ds/shared/contract";
import type { World } from "./world.js";

export type Sample = {
  params?: Record<string, string>;
  query?: Record<string, string>;
  body?: Record<string, unknown>;
  /** The owner's browser. Everything else is sent from a phone. */
  web?: true;
};
export type Requests = Record<string, (world: World) => Sample | Sample[]>;

const id = (value: string) => ({ params: { id: value } });
const request = () => ({ clientRequestId: randomUUID() });
/** Ask for a list once as it opens and once with every ID that it accepts. */
const list = (query: Record<string, string>, ids: Record<string, string>, more: Sample = {}) => [
  { ...more, query },
  { ...more, query: { ...query, ...ids } },
];
const january = { view: "monthly", period: "2027-01" };

/** The three ways to change a class. */
const changes = ({ tomorrow }: World): Sample[] =>
  [
    { action: "move", date: "2027-01-05", slotStart: "15:00" },
    { action: "daily", effectiveOn: "2027-01-05", expectedSlot: "08:00", slotStart: "16:00" },
    { action: "cancel", cause: "manual", reason: "Rain" },
  ].map((change) => ({
    ...id(tomorrow.id),
    body: { ...request(), expectedStartsAt: tomorrow.startsAt, contacted: true, ...change },
  }));
const tick = ({ plain, today }: World): Sample => ({
  body: {
    ...request(),
    enrollmentId: plain.enrollmentId,
    lessonId: plain.lessonId,
    sessionId: today.id,
    confirmSecond: false,
  },
});
const slots = ({ tomorrow }: World): Sample => ({
  ...id(tomorrow.id),
  query: { mode: "move", date: "2027-01-05" },
});

/**
 * One valid request for every address that a school can use, made from the records of any
 * school. A new address belongs here before it can go out: the cross-school test compares
 * this table with the running API. Give every ID that the address accepts, also optional ones.
 */
export const requests: Requests = {
  "GET /v1/owner/access": () => ({}),
  "GET /v1/owner/collections": () => ({}),
  "GET /v1/owner/school-profile": () => ({}),
  "PATCH /v1/owner/school-profile": () => ({ body: { name: "New name" } }),
  "GET /v1/owner/settings": () => ({}),
  "PATCH /v1/owner/settings": () => ({ body: { address: "New address" } }),
  "GET /v1/owner/settings/logo": () => ({}),
  "PUT /v1/owner/settings/logo": () => ({
    body: {
      mimeType: "image/png",
      base64:
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    },
  }),
  "DELETE /v1/owner/settings/logo": () => ({}),

  "GET /v1/owner/courses": (w) => list({}, { cursor: w.courseId }),
  "GET /v1/owner/courses/:id": (w) => id(w.courseId),
  "POST /v1/owner/courses": () => ({ body: { name: "Second course", feePaise: 100 } }),
  "PATCH /v1/owner/courses/:id": (w) => ({ ...id(w.courseId), body: { name: "Changed" } }),

  "GET /v1/owner/trainers": (w) => list({}, { cursor: w.trainerId }),
  "POST /v1/owner/trainers": (w) => ({
    body: { name: "New", phone: w.newPhone, temporaryPassword: "first-password" },
  }),
  "PATCH /v1/owner/trainers/:id": (w) => ({
    ...id(w.spareTrainerId),
    body: { name: "Changed", phone: w.newPhone },
  }),
  "POST /v1/owner/trainers/:id/reset-password": (w) => ({
    ...id(w.trainerId),
    body: { temporaryPassword: "second-password" },
  }),
  "POST /v1/owner/trainers/:id/deactivate": (w) => ({ ...id(w.spareTrainerId), body: {} }),

  "GET /v1/owner/holidays": (w) => list({}, { cursor: w.holidayId }),
  "POST /v1/owner/holidays": () => ({ body: { date: "2027-01-06", reason: "Fair" } }),
  "PATCH /v1/owner/holidays/:id": (w) => ({ ...id(w.holidayId), body: { reason: "Changed" } }),
  "DELETE /v1/owner/holidays/:id": (w) => id(w.holidayId),

  "GET /v1/owner/students": (w) =>
    list(
      {},
      { cursor: w.paid.studentId, trainerId: w.trainerId, courseId: w.courseId, status: "active" },
    ),
  "GET /v1/owner/students/:id": (w) => id(w.paid.studentId),
  "PATCH /v1/owner/students/:id": (w) => ({ ...id(w.paid.studentId), body: { name: "Changed" } }),
  "DELETE /v1/owner/students/:id": (w) => id(w.paid.studentId),
  "GET /v1/owner/students/:id/messages": (w) =>
    list({}, { cursor: w.messageId }, id(w.paid.studentId)),
  "POST /v1/owner/admissions": (w) => ({
    body: {
      ...request(),
      trainerId: w.spareTrainerId,
      courseId: w.courseId,
      startDate: "2027-01-05",
      slotStart: "09:00",
      student: { name: "New", phone: w.newPhone, dob: "2000-01-01", whatsappOptIn: false },
      firstPayment: { amountPaise: 100, mode: "cash", paidOn: "2027-01-04" },
    },
  }),
  "PATCH /v1/owner/enrollments/:id/trainer": (w) => ({
    ...id(w.plain.enrollmentId),
    body: { trainerId: w.spareTrainerId },
  }),
  "POST /v1/owner/enrollments/:id/regenerate": (w) => ({ ...id(w.plain.enrollmentId), body: {} }),
  "GET /v1/owner/enrollments/:id/checklist": (w) => id(w.paid.enrollmentId),

  "GET /v1/owner/schedule": (w) =>
    list({ date: "2027-01-04", view: "week" }, { cursor: w.today.id, trainerId: w.trainerId }),
  "GET /v1/owner/schedule/needs-attention": (w) => list({}, { cursor: w.clashId }),
  "GET /v1/owner/free-slots": (w) => ({
    query: { trainerId: w.spareTrainerId, courseId: w.courseId, startDate: "2027-01-05" },
  }),
  "GET /v1/owner/sessions/:id/free-slots": slots,
  "POST /v1/owner/sessions/:id/reschedule": changes,
  "POST /v1/owner/ticks": tick,
  "DELETE /v1/owner/ticks/:id": (w) => id(w.ownerTickId),

  "GET /v1/owner/enrollments/:id/payments": (w) =>
    list({}, { cursor: w.paymentId }, id(w.paid.enrollmentId)),
  "POST /v1/owner/payments": (w) => ({
    body: {
      ...request(),
      enrollmentId: w.paid.enrollmentId,
      amountPaise: 100,
      mode: "cash",
      paidOn: "2027-01-04",
    },
  }),
  "POST /v1/owner/payments/:id/void": (w) => ({ ...id(w.paymentId), body: { reason: "Wrong" } }),
  "GET /v1/owner/receipt-files/:id/download": (w) => id(w.receiptFileId),
  "GET /v1/owner/fee-reports": (w) => list(january, { cursor: w.paymentId, status: "valid" }),
  "POST /v1/owner/fee-reports/exports": () => ({
    body: { ...january, ...request(), format: "xlsx" },
  }),
  "GET /v1/owner/fee-reports/exports/:id": (w) => id(w.exportId),
  "GET /v1/owner/fee-reports/exports/:id/download": (w) => id(w.exportId),

  "GET /v1/owner/whatsapp": () => ({}),
  "GET /v1/owner/whatsapp/failures": (w) => list({}, { cursor: w.messageId }),
  "GET /v1/owner/whatsapp/receipts": (w) => ({ query: { paymentIds: w.paymentId } }),
  "POST /v1/owner/whatsapp/signup": () => ({ web: true, body: request() }),
  "POST /v1/owner/whatsapp/connect": ({ signup }) =>
    (["coexistence", "new"] as const).map((mode) => ({
      web: true,
      body: {
        ...signup,
        ...fakeSignup(signup.attemptId, mode),
        mode,
        ...(mode === "new" ? { pin: "012345" } : {}),
      },
    })),
  "POST /v1/owner/whatsapp/test": () => ({ web: true, body: request() }),
  "POST /v1/owner/messages/:id/resend": (w) => ({ ...id(w.messageId), body: request() }),

  "GET /v1/trainer/today": (w) => list({}, { cursor: w.today.id }),
  "GET /v1/trainer/students": (w) => list({}, { cursor: w.paid.enrollmentId }),
  "GET /v1/trainer/enrollments/:id/checklist": (w) => id(w.paid.enrollmentId),
  "GET /v1/trainer/sessions/:id/free-slots": slots,
  "POST /v1/trainer/sessions/:id/reschedule": changes,
  "POST /v1/trainer/sessions/:id/absent": (w) => ({
    ...id(w.today.id),
    body: { ...request(), expectedStartsAt: w.today.startsAt },
  }),
  "POST /v1/trainer/ticks": tick,
  "DELETE /v1/trainer/ticks/:id": (w) => id(w.trainerTickId),

  // A phone belongs to whoever signed in on it last, also across schools. See ADR-030.
  "POST /v1/devices": (w) => ({ body: { expoPushToken: `ExponentPushToken[new-${w.mark}]` } }),
  "DELETE /v1/devices": () => ({}),
};

/** The only addresses without a signed-in school or admin, and what protects them. */
export const publicAddresses = new Set([
  // The browser asks before it sends a request to another address. No data.
  "OPTIONS *",
  // "ok" or "unavailable". No data.
  "GET /health",
  // Meta proves itself with a token or a signature over the exact bytes.
  "GET /v1/webhooks/whatsapp",
  "POST /v1/webhooks/whatsapp",
  // Each of these checks a password, a one-time ticket, a code or a refresh token itself.
  "POST /v1/auth/login",
  "POST /v1/auth/refresh",
  "POST /v1/auth/logout",
  "POST /v1/auth/change-password",
  "POST /v1/admin/auth/refresh",
  "POST /v1/admin/auth/logout",
  "POST /v1/admin/auth/change-password",
  "POST /v1/admin/auth/totp",
]);
