// @vitest-environment jsdom
import { randomUUID } from "node:crypto";
import { feeRange } from "@ds/shared";
import {
  type AdminMessages,
  type AdminTemplates,
  type AuditPage,
  type FailedJobs,
  type FeeReport,
  type SchoolDetail,
  type SchoolList,
  type StudentDetail,
  templateNameSchema,
  type WhatsappState,
} from "@ds/shared/contract";
import { setTestNow } from "@ds/shared/time";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement, type FunctionComponent } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import AdminLayout from "../../app/(admin)/_layout";
import AuditLog from "../../app/(admin)/audit";
import FailedJobsScreen from "../../app/(admin)/jobs";
import Messages from "../../app/(admin)/messages";
import School from "../../app/(admin)/schools/[id]";
import Schools from "../../app/(admin)/schools/index";
import Templates from "../../app/(admin)/templates";
import OwnerLayout from "../../app/(owner)/_layout";
import Courses from "../../app/(owner)/courses/index";
import Fees from "../../app/(owner)/fees";
import Home from "../../app/(owner)/home";
import Lessons from "../../app/(owner)/lessons/[enrollmentId]";
import Settings from "../../app/(owner)/settings/index";
import Student from "../../app/(owner)/students/[id]";
import Students from "../../app/(owner)/students/index";
import Trainers from "../../app/(owner)/trainers/index";
import { ApiError, type RequestApi } from "../api/client";
import { Sessions } from "../auth/session";
import { entryLines, entryTitle } from "./labels";

type Address = string | { pathname: string; params?: Record<string, string> };
const nav = vi.hoisted(() => ({
  path: "",
  params: {} as Record<string, string>,
  sessions: undefined as unknown,
  screens: {} as Record<string, unknown>,
}));
/** The router's part of the job: an address becomes a path without its (group). */
function go(address: Address) {
  const { pathname, params = {} } = typeof address === "string" ? { pathname: address } : address;
  nav.path = pathname;
  nav.params = params;
}
vi.mock("react-native", () => vi.importActual("react-native-web"));
vi.mock("react-native-safe-area-context", async () => ({
  SafeAreaView: (await import("react-native")).View,
}));
vi.mock("expo-crypto", () => ({ randomUUID }));
vi.mock("expo-image-picker", () => ({}));
vi.mock("expo-router", async () => {
  const { createElement } = await import("react");
  const plain = (path: string) => path.replace(/\/\(\w+\)/, "");
  return {
    Slot: () => {
      const screen = nav.screens[nav.path];
      return screen ? createElement(screen as FunctionComponent) : null;
    },
    Redirect: ({ href }: { href: string }) => `Redirect to ${href}`,
    Link: ({ children }: { children?: React.ReactNode }) => children ?? null,
    useLocalSearchParams: () => nav.params,
    usePathname: () => plain(nav.path),
    useIsFocused: () => true,
    useRouter: () => ({ push: go, replace: go, canGoBack: () => false }),
  };
});
vi.mock("../auth/context", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useAuth: () => {
      const sessions = nav.sessions as Sessions;
      return { sessions, state: useSyncExternalStore(sessions.subscribe, sessions.snapshot) };
    },
  };
});

const city = "11111111-1111-4111-8111-111111111111";
const hill = "22222222-2222-4222-8222-222222222222";
const owner = "33333333-3333-4333-8333-333333333333";
const view = "44444444-4444-4444-8444-444444444444";
const student = "55555555-5555-4555-8555-555555555555";
const at = "2027-01-04T04:30:00.000Z";
const whatsapp: Omit<WhatsappState, "webUrl" | "schoolName" | "readOnly"> = {
  status: "action_needed",
  reason: "template_rejected",
  displayName: "City Driving",
  displayPhone: "+919999980001",
  quality: "GREEN",
  lastCheckedAt: at,
  templates: templateNameSchema.options.map((name, i) => ({
    name,
    language: "en",
    version: 1,
    status: i ? "approved" : "rejected",
    reason: i ? null : "INVALID_FORMAT",
  })),
  billing: "confirmed",
  test: "passed",
  testReason: null,
  failedCount: 2,
  driver: "fake",
};
const summary = {
  id: city,
  name: "City",
  receiptPrefix: "CTY",
  planStatus: "active" as const,
  expiryDate: "2027-03-31",
  readOnly: false,
};
const detail: SchoolDetail = {
  school: summary,
  usage: {
    trainers: 3,
    students: 41,
    activeEnrollments: 38,
    lessons: 260,
    receipts: 27,
    messages: { sent: 300, failed: 2, skipped: 5 },
    phones: { owner: 1, trainers: 2 },
    failedPushes: 4,
    lastActiveAt: at,
  },
  whatsapp,
  users: [{ id: owner, name: "Meera", role: "owner", isActive: true }],
};
const schools: SchoolList = {
  items: [
    { ...summary, whatsapp: "action_needed" },
    {
      ...summary,
      id: hill,
      name: "Hill",
      planStatus: "expired",
      readOnly: true,
      whatsapp: "connected",
    },
  ],
  nextCursor: null,
};
const messages: AdminMessages = {
  items: [
    {
      id: randomUUID(),
      schoolId: city,
      schoolName: "City",
      createdAt: at,
      template: "lesson_completed",
      status: "failed",
      reason: "attempts_exhausted",
      attempt: 2,
    },
  ],
  nextCursor: null,
};
const jobs = (task: FailedJobs["items"][number]["task"], nextPage: number | null): FailedJobs => ({
  counts: { whatsapp: 26, push: 1, receipts: 0, reports: 0, classroom: 0 },
  items: [
    {
      id: "wa-1",
      task,
      schoolId: city,
      schoolName: "City",
      recordId: student,
      tries: 3,
      failedAt: at,
    },
  ],
  nextPage,
});
const templates: AdminTemplates = {
  items: [
    {
      name: "payment_receipt",
      language: "en",
      version: 1,
      text: "Hello {{1}}",
      hasReceipt: true,
      counts: { approved: 7, pending: 1, rejected: 1, paused: 1, disabled: 0 },
      open: [{ schoolId: hill, schoolName: "Hill", status: "pending", reason: null }],
    },
  ],
};
const entry: AuditPage["items"][number] = {
  id: randomUUID(),
  at,
  schoolId: city,
  schoolName: "City",
  actor: { id: owner, name: "Meera", role: "owner" },
  action: "update",
  entity: "student",
  entityId: student,
  before: { name: "Ravi K", feePaise: 500000 },
  after: { name: "Ravi Kumar", feePaise: 500000 },
};

let answers: Record<string, unknown>;
let api: ReturnType<typeof vi.fn<RequestApi>>;
let sessions: Sessions;
let client: QueryClient;
let root: ReturnType<typeof createRoot>;
let container: HTMLDivElement;
beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setTestNow("2027-01-04T10:00:00+05:30");
  nav.screens = {
    "/(admin)/schools": Schools,
    "/(admin)/schools/[id]": School,
    "/(admin)/messages": Messages,
    "/(admin)/jobs": FailedJobsScreen,
    "/(admin)/templates": Templates,
    "/(admin)/audit": AuditLog,
    "/(owner)/home": Home,
    "/(owner)/trainers": Trainers,
    "/(owner)/courses": Courses,
    "/(owner)/students": Students,
    "/(owner)/students/[id]": Student,
    "/(owner)/settings": Settings,
    "/(owner)/fees": Fees,
    "/(owner)/lessons": Lessons,
  };
  answers = {};
  api = vi.fn<RequestApi>(async (path) => {
    // The longest matching address wins, so one entry can cover a list with filters.
    const key = Object.keys(answers)
      .filter((start) => path.startsWith(start))
      .sort((a, b) => b.length - a.length)[0];
    if (!key) throw new ApiError(404, "NOT_FOUND", `No answer for ${path}`);
    const answer = answers[key];
    if (answer instanceof Error) throw answer;
    return answer;
  });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let saved: string | null = null;
  sessions = new Sessions(
    "web",
    api,
    {
      read: async () => saved,
      write: async (value) => {
        saved = value;
      },
      lock: (operation) => operation(),
    },
    () => client.clear(),
  );
  nav.sessions = sessions;
  answers["/v1/admin/auth/totp"] = {
    next: "signed_in",
    platform: "web",
    expiresIn: 900,
    accessToken: "token",
    role: "admin",
  };
  await sessions.totp({});
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  client.clear();
  setTestNow(null);
  vi.unstubAllGlobals();
});

async function settle() {
  await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
}
/** Show the page at the current address inside its real layout. */
async function render() {
  const layout = nav.path.startsWith("/(owner)") ? OwnerLayout : AdminLayout;
  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(layout, { key: nav.path + JSON.stringify(nav.params) }),
      ),
    ),
  );
  await settle();
  return container.textContent ?? "";
}
async function visit(address: Address) {
  go(address);
  return render();
}
const find = (label: string) =>
  Array.from(container.querySelectorAll<HTMLElement>("[role=button],[role=checkbox]")).find(
    (node) => node.textContent?.replace("✓ ", "") === label,
  );
async function press(label: string) {
  const node = find(label);
  if (!node) throw Error(`No button: ${label}`);
  await act(async () => node.click());
  await settle();
}
const asked = () => api.mock.calls.map(([path]) => path);
const lastAsked = (start: string) =>
  asked()
    .filter((path) => path.startsWith(start))
    .at(-1);

it("shows every school with its plan and WhatsApp state", async () => {
  answers["/v1/admin/schools"] = schools;
  answers[`/v1/admin/schools/${city}`] = detail;
  const list = await visit("/(admin)/schools");
  expect(list).toContain("active · Can make changes · CTY · Last usable day 31 Mar 2027");
  expect(list).toContain("WhatsApp · Needs attention");
  expect(list).toContain("expired · Read-only");
  for (const link of ["Schools", "Messages", "Failed jobs", "Templates", "Audit log"])
    expect(find(link), link).toBeDefined();
  await press("Open school");
  expect(nav).toMatchObject({ path: "/(admin)/schools/[id]", params: { id: city } });

  const text = await render();
  for (const part of [
    "Current students41",
    "Lessons, 30 days260",
    "300 sent · 2 failed · 5 not sent",
    "Owner 1 · Trainers 2",
    "Failed pushes, 7 days4",
    "Last activity04 Jan 2027 · 10:00 AM",
    "WhatsApp · Needs attention",
    "Quality green",
    "Meta rejected a message template",
    "Rejected · Meta's reason: invalid format",
  ])
    expect(text, part).toContain(part);
  await press("Messages of this school");
  expect(nav).toMatchObject({ path: "/(admin)/messages", params: { schoolId: city } });
  // An address that names no school asks nothing.
  const before = asked().length;
  expect(await visit({ pathname: "/(admin)/schools/[id]", params: { id: "../jobs" } })).toContain(
    "This school does not exist",
  );
  expect(asked()).toHaveLength(before);
});

it("filters messages, failed jobs and the audit log", async () => {
  answers["/v1/admin/schools"] = schools;
  answers[`/v1/admin/schools/${city}`] = detail;
  answers["/v1/admin/messages"] = messages;
  const log = await visit("/(admin)/messages");
  expect(log).toContain("City · Lesson update");
  expect(log).toContain("attempt 2");
  expect(log).toContain("Failed · it could not be sent after several tries");
  await press("Needs attention");
  expect(lastAsked("/v1/admin/messages")).toBe("/v1/admin/messages?limit=25&show=attention");
  await visit({ pathname: "/(admin)/messages", params: { schoolId: city } });
  expect(lastAsked("/v1/admin/messages")).toBe(`/v1/admin/messages?limit=25&schoolId=${city}`);
  expect(container.textContent).toContain("Only City");
  await press("Show all schools");
  expect(nav).toMatchObject({ path: "/(admin)/messages", params: {} });

  answers["/v1/admin/jobs"] = jobs("whatsapp.send", 1);
  answers["/v1/admin/jobs?queue=push"] = jobs("push.send", null);
  const failed = await visit("/(admin)/jobs");
  expect(failed).toContain("Send a WhatsApp message · City");
  expect(failed).toContain("3 tries");
  expect(failed).toContain(`Record ${student}`);
  expect(find("WhatsApp (26)")).toBeDefined();
  await press("Older jobs");
  expect(lastAsked("/v1/admin/jobs")).toBe("/v1/admin/jobs?queue=whatsapp&page=1");
  await press("Push (1)");
  expect(lastAsked("/v1/admin/jobs")).toBe("/v1/admin/jobs?queue=push&page=0");
  expect(container.textContent).toContain("Send a push");
  const buttons = Array.from(container.querySelectorAll("[role=button]"), (b) => b.textContent);
  expect(buttons.join()).not.toMatch(/retry|again|run/i);

  answers["/v1/admin/templates"] = templates;
  const wording = await visit("/(admin)/templates");
  expect(wording).toContain("Hello {{1}}");
  expect(wording).toContain("Approved in 7 · waiting in 1 · refused or stopped in 2");
  expect(wording).toContain("Hill · Payment receipt · Waiting for approval");

  answers["/v1/admin/audit"] = { items: [entry], nextCursor: null };
  const audit = await visit({ pathname: "/(admin)/audit", params: { schoolId: city } });
  expect(audit).toContain("Student · changed");
  expect(audit).toContain("04 Jan 2027 · 10:00 AM · City · Meera (owner)");
  expect(audit).toContain("name: Ravi K → Ravi Kumar");
  expect(audit).toContain("fee: ₹5,000");
  await press("Payment");
  expect(lastAsked("/v1/admin/audit")).toBe(
    `/v1/admin/audit?limit=25&schoolId=${city}&entity=payment`,
  );
  await press("Meera (owner)");
  expect(lastAsked("/v1/admin/audit")).toMatch(`&actorId=${owner}&entity=payment`);
  await press("Only this record");
  expect(lastAsked("/v1/admin/audit")).toMatch(`&entityId=${student}`);
  expect(find("Only this record")).toBeUndefined();
});

it("describes each kind of audit entry", () => {
  expect(entryTitle({ entity: "support_view", action: "start" })).toBe("Support view · opened");
  expect(entryTitle({ entity: "device_token", action: "message_failed" })).toBe(
    "Device token · failed",
  );
  expect(
    entryLines({
      before: { expiryDate: "2027-01-03", isActive: true, phone: "x" },
      after: { expiryDate: null, isActive: false, expiresAt: at, days: [1, 2], other: { a: 1 } },
    }),
  ).toEqual([
    "expiry date: 03 Jan 2027 → none",
    "is active: yes → no",
    "phone: was x",
    "expires at: 04 Jan 2027 · 10:00 AM",
    "days: 1, 2",
    'other: {"a":1}',
  ]);
  expect(entryLines({ before: null, after: null })).toEqual([]);
});

const january = { view: "monthly", period: "2027-01" } as const;
const { start, endExclusive, buckets } = feeRange(january);
const nothing = { collectedPaise: 0, cashPaise: 0, upiPaise: 0, receiptCount: 0 };
const report: FeeReport = {
  ...january,
  start,
  endExclusive,
  ...nothing,
  breakdown: buckets.map((bucket) => ({ bucket, ...nothing })),
  courses: [],
  voidCount: 0,
  items: [],
  nextCursor: null,
};
const ravi: StudentDetail = {
  id: student,
  name: "Ravi",
  phone: "+919999980003",
  balancePaise: 650000,
  archivedAt: null,
  hasPaymentHistory: false,
  dob: "2000-01-01",
  address: null,
  guardianName: null,
  guardianPhone: null,
  guardianConsentAt: null,
  whatsappOptIn: true,
  optInAt: at,
  optedOutAt: null,
  enrollments: [
    {
      id: student,
      courseId: city,
      courseName: "Car",
      trainerId: owner,
      trainerName: "Asha",
      status: "active",
      startDate: "2027-01-04",
      slotStart: "07:00",
      slotMinutes: 30,
      feePaise: 650000,
      discountPaise: 0,
      balancePaise: 650000,
      lessons: [{ seq: 1, title: "Steering", completedAt: null }],
    },
  ],
};
const school = `/v1/admin/support/${view}/owner/`;
function serveSchool() {
  answers[`/v1/admin/schools/${city}/support`] = {
    id: view,
    schoolName: "City",
    expiresAt: "2027-01-04T05:00:00.000Z",
  };
  const settings = {
    name: "City",
    address: null,
    phone: null,
    workingDays: [1, 2, 3, 4, 5, 6],
    receiptPrefix: "CTY",
    readOnly: true,
    hasLogo: true,
    today: "2027-01-04",
  };
  Object.assign(answers, {
    [`${school}settings`]: settings,
    [`${school}school-profile`]: { name: "City", readOnly: true },
    [`${school}collections`]: {
      today: "2027-01-04",
      todayPaise: 150000,
      monthPaise: 150000,
      outstandingPaise: 990000,
    },
    [`${school}access`]: { readOnly: true, reason: null, lastUsableDate: null },
    [`${school}fee-reports`]: report,
    [`${school}settings/logo`]: { mimeType: "image/png", base64: "iVBORw0KGgo=" },
    [`${school}students/${student}`]: ravi,
    [`${school}students/${student}/messages`]: { items: [], nextCursor: null },
    [`${school}students?`]: { items: [], nextCursor: null },
    [`${school}holidays`]: {
      items: [{ id: student, date: "2027-01-20", reason: "Fair" }],
      nextCursor: null,
    },
    [`${school}courses`]: {
      items: [
        {
          id: student,
          name: "Car",
          feePaise: 500000,
          classMinutes: 30,
          lessons: ["Steering"],
          isActive: true,
        },
      ],
      nextCursor: null,
    },
    [`${school}trainers`]: {
      items: [
        {
          id: owner,
          name: "Asha",
          phone: "+919999980002",
          isActive: true,
          activeEnrollmentCount: 2,
        },
      ],
      nextCursor: null,
    },
  });
}

it("opens a school read-only and leaves it again", async () => {
  answers[`/v1/admin/schools/${city}`] = detail;
  serveSchool();
  await visit({ pathname: "/(admin)/schools/[id]", params: { id: city } });
  await press("Open read-only view");
  expect(container.textContent).toContain("Say why you need to look");
  expect(asked().filter((path) => path.endsWith("/support"))).toEqual([]);
  const reason = container.querySelector<HTMLInputElement>('[aria-label="Reason"]');
  if (!reason) throw Error("No reason field");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
      reason,
      "Owner asked about a receipt",
    );
    reason.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await press("Open read-only view");
  expect(api).toHaveBeenCalledWith(`/v1/admin/schools/${city}/support`, {
    method: "POST",
    body: { reason: "Owner asked about a receipt" },
    accessToken: "token",
  });
  expect(container.textContent).toBe("Redirect to /(owner)/home");

  const home = await visit("/(owner)/home");
  expect(home).toMatch(/^Support view · City · read-only · ends 10:30 AMLeave/);
  expect(home).toContain("₹9,900");
  // A healthy school does not get the banner about an ended plan.
  expect(home).not.toMatch(/plan|renew/);
  for (const hidden of ["Edit school name", "Change password", "Sign out"])
    expect(find(hidden), hidden).toBeUndefined();
  expect(off("+ Add student")).toBe(true);
  expect(await visit("/(owner)/trainers")).toContain("Asha");
  expect(await visit("/(owner)/fees")).toContain("Only the owner can export a report.");
  expect(find("Export Excel")).toBeUndefined();
  // The lesson pages are shared with the trainer app. Here they read as the owner's.
  await visit({ pathname: "/(owner)/lessons", params: { enrollmentId: student } });
  expect(asked().at(-1)).toMatch(`${school}enrollments/${student}/checklist`);
  const owned = asked().filter((path) => path.includes("/owner/"));
  expect(owned.every((path) => path.startsWith(school))).toBe(true);
  // The admin's own pages are closed while the view is open.
  expect(await visit("/(admin)/audit")).toBe("Redirect to /(owner)/home");

  await visit("/(owner)/home");
  await press("Leave");
  expect(api).toHaveBeenCalledWith(`/v1/admin/support/${view}`, {
    method: "DELETE",
    accessToken: "token",
  });
  expect(container.textContent).toBe("Redirect to /(admin)/schools");
  expect(client.getQueryCache().getAll()).toEqual([]);
});

const off = (label: string) => {
  const button = find(label);
  if (!button) throw Error(`No button: ${label}`);
  return button.getAttribute("aria-disabled") === "true";
};
it("switches off the buttons that save in a read-only school", async () => {
  serveSchool();
  sessions.enterSupport({ id: view, schoolName: "City", expiresAt: "2027-01-04T05:00:00.000Z" });
  const settings = answers[`${school}settings`];
  for (const readOnly of [true, false]) {
    answers[`${school}settings`] = Object.assign({}, settings, { readOnly });
    client.clear();
    await visit("/(owner)/trainers");
    for (const label of ["Add trainer", "Edit", "Reset password", "Deactivate"])
      expect(off(label), label).toBe(readOnly);
    expect(off("Schedule")).toBe(false);
    await visit({ pathname: "/(owner)/students/[id]", params: { id: student } });
    for (const label of ["Edit details", "Record payment", "Reassign trainer", "Delete student"])
      expect(off(label), label).toBe(readOnly);
    expect(off("Payments and receipts")).toBe(false);
    await visit("/(owner)/students");
    expect(off("+ Add student")).toBe(readOnly);
    await visit("/(owner)/settings");
    for (const label of ["Choose logo", "Remove logo", "Edit reason", "Remove", "Add holiday"])
      expect(off(label), label).toBe(readOnly);
    await visit("/(owner)/courses");
    expect(off("Add course")).toBe(readOnly);
    // The editor opens, because it is the only place that lists a course's lessons.
    await press("Edit course");
    await press("Edit lessons (1)");
    expect(off("Save course")).toBe(readOnly);
  }
});

it("returns to the admin screens when the 30 minutes are over", async () => {
  serveSchool();
  answers["/v1/admin/schools"] = schools;
  setTestNow("2027-01-04T10:29:59.950+05:30");
  sessions.enterSupport({ id: view, schoolName: "City", expiresAt: "2027-01-04T05:00:00.000Z" });
  expect(await visit("/(owner)/home")).toContain("Support view · City");
  // Nobody touches the page. The server says that the view is over.
  for (const path of Object.keys(answers).filter((key) => key.startsWith(school)))
    answers[path] = new ApiError(403, "SUPPORT_VIEW_ENDED", "The support view ended.");
  await act(async () => new Promise((resolve) => setTimeout(resolve, 1200)));
  expect(container.textContent).toBe("Redirect to /(admin)/schools");
  expect(await visit("/(admin)/schools")).toContain(
    "The support view ended. Open the school again if you still need it.",
  );
});
