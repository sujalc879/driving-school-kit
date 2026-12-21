// @vitest-environment jsdom
import { randomUUID } from "node:crypto";
import {
  focusManager,
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { act, type ComponentType, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Checklist from "../../app/(trainer)/checklist/[enrollmentId]";
import Reschedule from "../../app/(trainer)/reschedule/[sessionId]";
import Today from "../../app/(trainer)/today";
import { ApiError } from "../api/client";

const mocks = vi.hoisted(() => ({
  params: { enrollmentId: crypto.randomUUID(), sessionId: crypto.randomUUID() },
  role: "trainer",
  platform: "web",
  openURL: vi.fn(),
  request: vi.fn(),
  router: { push: vi.fn(), canGoBack: () => true, back: vi.fn() },
}));
vi.mock("react-native", async () => ({
  ...(await vi.importActual<typeof import("react-native")>("react-native-web")),
  Platform: {
    get OS() {
      return mocks.platform;
    },
  },
  Linking: { openURL: mocks.openURL },
}));
vi.mock("react-native-safe-area-context", async () => ({
  SafeAreaView: (await import("react-native")).View,
}));
vi.mock("expo-router", () => ({
  useRouter: () => mocks.router,
  useLocalSearchParams: () => mocks.params,
  Link: ({ href, children }: { href: string; children: React.ReactNode }) =>
    createElement("a", { href }, children),
}));
vi.mock("expo-crypto", () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock("../auth/context", () => ({
  useAuth: () => ({
    state: { next: "signed_in", role: mocks.role },
    sessions: { identity: 1, request: mocks.request },
  }),
}));
const { enrollmentId, sessionId } = mocks.params;
const day = "2027-01-04",
  serverNow = "2027-01-04T01:25:00.000Z";
const student = {
  name: "Ravi",
  studentId: randomUUID(),
  enrollmentId,
  slotStart: "07:00",
  phone: "+919999980003",
  done: 0,
  total: 1,
};
const card = {
  ...student,
  startsAt: "2027-01-04T01:30:00.000Z",
  endsAt: "2027-01-04T02:00:00.000Z",
  sessionId,
  status: "scheduled",
};
const lessonId = randomUUID(),
  tickId = randomUUID();
const undo = { tickId, undoUntil: "2027-01-04T01:26:00.000Z" };
const receipt = {
  ...undo,
  lessonId,
  enrollmentId,
  serverNow,
  completedAt: serverNow,
  courseCompleted: true,
};
function checklist(done = false) {
  return {
    ...student,
    readOnly: false,
    serverNow,
    status: done ? "completed" : "active",
    done: done ? 1 : 0,
    sessions: [{ ...card, status: done ? "completed" : "scheduled" }],
    lessons: [
      {
        id: lessonId,
        seq: 1,
        title: "Mirrors",
        completedAt: done ? serverNow : null,
        undo: done ? undo : null,
      },
    ],
  };
}
let client: QueryClient;
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  mocks.role = "trainer";
  mocks.platform = "web";
  mocks.openURL.mockReset();
  mocks.request.mockReset();
  client = new QueryClient();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  client.clear();
  container.remove();
  onlineManager.setOnline(true);
  focusManager.setFocused(undefined);
  vi.useRealTimers();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});
const advance = async (ms = 25) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
async function render(Component: ComponentType) {
  await act(async () =>
    root.render(createElement(QueryClientProvider, { client }, createElement(Component))),
  );
  await advance();
}
function button(label: string) {
  const el = Array.from(
    container.querySelectorAll<HTMLElement>("[role=button],[role=checkbox],button"),
  ).find((x) => x.textContent === label || x.textContent?.startsWith(label));
  if (!el) throw Error(`Missing ${label} on ${container.textContent}`);
  return el;
}
async function click(label: string, twice = false) {
  const el = button(label);
  await act(async () => {
    el.click();
    if (twice) el.click();
  });
  await advance();
}
it("renders Today and Checklist with a timed Undo", async () => {
  let done = false;
  const cursor = randomUUID();
  mocks.request.mockImplementation(async (path: string, request: { body?: object }) => {
    if (path.includes("today"))
      return {
        items: [path.includes("cursor") ? { ...card, name: "Second", sessionId: cursor } : card],
        day,
        serverNow,
        readOnly: false,
        nextCursor: path.includes("cursor") ? null : cursor,
      };
    if (path.endsWith("/checklist")) return checklist(done);
    if (path.endsWith("/ticks")) {
      expect(request.body).toMatchObject({
        lessonId,
        enrollmentId,
        sessionId,
        confirmSecond: false,
      });
      done = true;
      return receipt;
    }
    if (path.endsWith(`/ticks/${tickId}`)) {
      done = false;
      return { enrollmentId, lessonId };
    }
    throw Error(path);
  });
  await render(Today);
  expect(container.textContent).toContain("7:00 AM");
  expect(container.textContent).toContain("Ravi");
  expect(container.textContent).not.toMatch(/fee|payment|balance/i);
  expect(container.querySelector("a")?.getAttribute("href")).toBe(`tel:${student.phone}`);
  await click("Load more classes");
  expect(container.textContent).toContain("Second");
  await click("Tick lesson");
  expect(mocks.router.push).toHaveBeenCalledWith({
    pathname: "/(trainer)/checklist/[enrollmentId]",
    params: mocks.params,
  });
  await render(Checklist);
  expect(container.textContent).toContain("Next lesson");
  await click("1. Mirrors", true);
  expect(mocks.request.mock.calls.filter((c) => c[0].endsWith("/ticks"))).toHaveLength(1);
  expect(container.textContent).toContain("Course completed");
  expect(container.textContent).toContain("Done 04 Jan 2027");
  expect(container.textContent).toContain("Undo");
  await click("Undo");
  expect(container.textContent).toContain("Next lesson");
  await click("1. Mirrors");
  await advance(61000);
  expect(container.textContent).not.toContain("Undo");
  expect(container.textContent).not.toMatch(/fee|payment|balance/i);
});
it("can undo the last tick while the checklist refresh is still pending", async () => {
  let release!: () => void;
  const delayed = new Promise<void>((resolve) => {
    release = resolve;
  });
  mocks.request
    .mockResolvedValueOnce(checklist())
    .mockResolvedValueOnce(receipt)
    .mockImplementationOnce(async () => {
      await delayed;
      return checklist(true);
    })
    .mockResolvedValueOnce({ enrollmentId, lessonId })
    .mockResolvedValueOnce(checklist());
  await render(Checklist);
  await click("1. Mirrors");
  expect(client.isFetching()).toBe(1);
  expect(container.textContent).toContain("Course completed");
  expect(container.textContent).toContain("60s");
  await advance(55000);
  expect(container.textContent).toContain("5s");
  await click("Undo");
  expect(mocks.request).toHaveBeenCalledWith(
    `/v1/trainer/ticks/${tickId}`,
    expect.objectContaining({ method: "DELETE" }),
  );
  release();
  await advance();
  expect(container.textContent).not.toContain("Undo");
  expect(container.textContent).toContain("Next lesson");
});

it.each([403, 404, 503])("protects checklist data after a %i refresh failure", async (status) => {
  mocks.request
    .mockResolvedValueOnce(checklist())
    .mockResolvedValueOnce(receipt)
    .mockRejectedValue(new ApiError(status, "READ_FAILED", "Refresh failed"));
  await render(Checklist);
  await click("1. Mirrors");
  await advance(8000);
  expect(container.textContent).toContain("Refresh failed");
  expect(container.textContent).not.toContain("Ravi");
  if (status === 503) {
    mocks.request
      .mockResolvedValueOnce({ enrollmentId, lessonId })
      .mockResolvedValueOnce(checklist());
    await click("Undo");
    expect(container.textContent).toContain("Next lesson");
  } else {
    expect(container.textContent).not.toContain("Undo");
  }
});

it("requires second-lesson confirmation and gates owner overrides, offline and read-only actions", async () => {
  mocks.role = "owner";
  let readOnly = false;
  mocks.request.mockImplementation(
    async (path: string, req: { body?: { confirmSecond: boolean } }) => {
      if (path.endsWith("/checklist")) return { ...checklist(), readOnly };
      if (path.endsWith("/ticks") && !req.body?.confirmSecond)
        throw new ApiError(409, "SECOND_LESSON_CONFIRMATION_REQUIRED", "Confirm second");
      return receipt;
    },
  );
  await render(Checklist);
  expect(button("1. Mirrors").getAttribute("aria-disabled")).toBe("true");
  await click("Override checklist");
  await click("1. Mirrors");
  await click("Cancel");
  expect(container.textContent).not.toContain("Confirm second lesson");
  await click("1. Mirrors");
  await click("Confirm second lesson");
  expect(mocks.request).toHaveBeenCalledWith(
    "/v1/owner/ticks",
    expect.objectContaining({ body: expect.objectContaining({ confirmSecond: true }) }),
  );
  await act(async () => onlineManager.setOnline(false));
  expect(button("1. Mirrors").getAttribute("aria-disabled")).toBe("true");
  readOnly = true;
  await act(async () => onlineManager.setOnline(true));
  await advance();
  expect(container.textContent).toContain("read-only");
  expect(button("1. Mirrors").getAttribute("aria-disabled")).toBe("true");
});
it.each(["move", "daily", "cancel"])(
  "requires contact before %s and reuses the ID on retry",
  async (mode) => {
    const writes: object[] = [];
    mocks.request.mockImplementation(async (path: string, req: { body: object }) => {
      if (path.endsWith("checklist")) return checklist();
      if (path.includes("free-slots"))
        return { dates: [day], slotStarts: ["08:00", "17:00"], effectiveSlot: "07:00" };
      writes.push(req.body);
      if (writes.length === 1) throw new TypeError("Lost response");
      return { sessionId, enrollmentId };
    });
    await render(Reschedule);
    expect(container.textContent).toContain(
      "No message will be sent. Make sure you've told the student.",
    );
    if (mode === "move") {
      await click("Afternoon");
      await click("5:00 PM");
    }
    if (mode === "daily") {
      await click("Change daily time");
      await click("8:00 AM");
    }
    if (mode === "cancel") {
      await click("Cancel this class");
      const reason = container.querySelector("input");
      if (!reason) throw Error("Missing reason");
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
          reason,
          "Agreed",
        );
        reason.dispatchEvent(new Event("input", { bubbles: true }));
      });
    }
    const save = mode === "cancel" ? "Confirm cancellation" : "Save change";
    expect(button(save).getAttribute("aria-disabled")).toBe("true");
    await click("I've told the student");
    await click(save);
    expect(writes[0]).toMatchObject({
      action: mode,
      expectedStartsAt: card.startsAt,
      contacted: true,
      clientRequestId: expect.any(String),
    });
    if (mode === "daily") expect(writes[0]).toMatchObject({ expectedSlot: "07:00" });
    await click(save);
    expect(writes[1]).toEqual(writes[0]);
    expect(mocks.router.back).toHaveBeenCalledOnce();
  },
);

it("clears a stale daily choice and acknowledgement after availability changes", async () => {
  let effectiveSlot = "07:00";
  mocks.request.mockImplementation(async (path: string) =>
    path.endsWith("/checklist")
      ? checklist()
      : { dates: [day], slotStarts: ["08:00"], effectiveSlot },
  );
  await render(Reschedule);
  await click("Change daily time");
  await click("8:00 AM");
  await click("I've told the student");
  expect(container.textContent).toContain("✓ I've told the student");
  effectiveSlot = "09:00";
  await act(async () => {
    await client.invalidateQueries({ queryKey: ["trainer"] });
  });
  await advance();
  expect(container.textContent).toContain("Current daily time · 9:00 AM");
  expect(container.textContent).not.toContain("✓ I've told the student");
  expect(container.textContent).not.toContain("✓ 8:00 AM");
  expect(button("Save change").getAttribute("aria-disabled")).toBe("true");
});

it.each(["android", "ios"])(
  "opens the dialler on %s only on an explicit Call tap",
  async (platform) => {
    mocks.platform = platform;
    mocks.openURL.mockResolvedValue(undefined);
    mocks.request.mockImplementation(async (path: string) =>
      path.endsWith("checklist") ? checklist() : { dates: [day], slotStarts: ["08:00"] },
    );
    await render(Reschedule);
    expect(mocks.openURL).not.toHaveBeenCalled();
    await click("Call", true);
    expect(mocks.openURL).toHaveBeenCalledExactlyOnceWith(`tel:${student.phone}`);
    expect(container.textContent).not.toContain("✓ I've told the student");
    expect(button("Save change").getAttribute("aria-disabled")).toBe("true");
  },
);

it("never extends an existing tick on foreground resume, remount or stale refetch", async () => {
  mocks.platform = "android";
  let reading = serverNow;
  let currentId = tickId;
  mocks.request.mockImplementation(async () => {
    const result = checklist(true);
    return {
      ...result,
      serverNow: reading,
      lessons: result.lessons.map((l) => ({ ...l, undo: { ...undo, tickId: currentId } })),
    };
  });
  await render(Checklist);
  expect(container.textContent).toContain("60s");
  await act(async () => focusManager.setFocused(false));
  await advance(20000);
  await act(async () => focusManager.setFocused(true));
  await advance();
  expect(mocks.request).toHaveBeenCalledTimes(2);
  expect(container.textContent).toContain("40s");
  await render(() => null);
  await advance(10000);
  await render(Checklist);
  expect(container.textContent).toContain("30s");
  const refresh = async () => {
    await act(async () => {
      await client.invalidateQueries({ queryKey: ["trainer"] });
    });
    await advance();
  };
  reading = "2027-01-04T01:25:50.000Z";
  await refresh();
  expect(container.textContent).toContain("10s");
  reading = serverNow;
  await refresh();
  expect(container.textContent).toContain("10s");
  await advance(10000);
  await refresh();
  expect(container.textContent).not.toContain("Undo");
  currentId = randomUUID();
  await refresh();
  expect(container.textContent).toContain("60s");
});

it("blocks daily edits when the effective time is missing", async () => {
  mocks.request.mockImplementation(async (path: string) =>
    path.endsWith("checklist") ? checklist() : { dates: [day], slotStarts: ["08:00"] },
  );
  await render(Reschedule);
  await click("Change daily time");
  await click("8:00 AM");
  expect(container.textContent).toContain("Could not confirm the current daily time");
  expect(button("I've told the student").getAttribute("aria-disabled")).toBe("true");
  expect(button("Save change").getAttribute("aria-disabled")).toBe("true");
});
