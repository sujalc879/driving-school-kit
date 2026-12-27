import { execFileSync } from "node:child_process";
import { randomInt } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { TOTP } from "otpauth";

const root = fileURLToPath(new URL("..", import.meta.url));
const rehearsal = (...words: string[]) =>
  execFileSync("bash", ["scripts/rehearsal.sh", ...words], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });

// Everything that belongs to a person. None of it may appear in any log.
const run = String(randomInt(1000, 9999));
const phone = (last: number) => `99999${run}${last}`;
const people = {
  admin: { email: `admin${run}@example.test`, password: `admin-own-password-${run}` },
  owner: {
    name: "Meera Kulkarni",
    email: `owner${run}@example.test`,
    temporary: `owner-first-password-${run}`,
    password: `owner-own-password-${run}`,
  },
  trainer: {
    name: "Suresh Patil",
    phone: phone(1),
    temporary: `trainer-first-password-${run}`,
    password: `trainer-own-password-${run}`,
  },
  student: { name: "Ravi Deshmukh", phone: phone(2), born: "2001-05-17" },
};
const school = `Rehearsal Motor School ${run}`;
const note = "Paid by his uncle";

const problems: string[] = [];
/** A person with a browser of their own. Anything that a browser complains about fails the test. */
async function person(browser: Browser, name: string, phoneSized = false) {
  const context = await browser.newContext(
    phoneSized ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : {},
  );
  const page = await context.newPage();
  page.on("pageerror", (error) => problems.push(`${name}: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(`${name}: ${message.text()}`);
  });
  page.on("requestfailed", (request) => {
    // Leaving a screen ends its open requests.
    if (request.failure()?.errorText !== "net::ERR_ABORTED")
      problems.push(`${name}: ${request.url()} ${request.failure()?.errorText}`);
  });
  return page;
}
const press = (page: Page, name: string | RegExp) => page.getByRole("button", { name }).click();
const title = (page: Page, name: string | RegExp) =>
  expect(page.getByRole("heading", { name })).toBeVisible();
const choose = (page: Page, name: string | RegExp) =>
  page.getByRole("checkbox", { name }).first().click();

async function signIn(page: Page, login: string, password: string) {
  await page.goto("/");
  await page.getByLabel("Email or Indian phone number").fill(login);
  await page.getByLabel("Password").fill(password);
  await press(page, "Sign in");
}
async function replacePassword(page: Page, password: string) {
  await title(page, "Change password");
  await page.getByLabel(/^New password/).fill(password);
  await press(page, "Save password");
}

test("a school's first day", async ({ browser }) => {
  let setupKey = "";
  let temporary = "";

  await test.step("the first admin pairs an authenticator and creates a school", async () => {
    const answer = rehearsal("admin", people.admin.email);
    temporary = /\n {2}(\S{20})\n/.exec(answer)?.[1] ?? "";
    expect(temporary, "a one-time password").toBeTruthy();
    const page = await person(browser, "admin");
    await signIn(page, people.admin.email, temporary);
    await title(page, "Set up your authenticator");
    setupKey = (await page.getByText(/^[A-Z2-7]{32}$/).textContent()) ?? "";
    await page.getByLabel("Six-digit code").fill(new TOTP({ secret: setupKey }).generate());
    await press(page, "Verify code");
    await replacePassword(page, people.admin.password);
    await title(page, "Schools");
    await press(page, "Create school");
    await page.getByLabel("School name").fill(school);
    await page.getByLabel("Receipt prefix").fill("RMS");
    await page.getByLabel("Owner name").fill(people.owner.name);
    await page.getByLabel("Owner email").fill(people.owner.email);
    await page.getByLabel(/^Temporary password/).fill(people.owner.temporary);
    await press(page, "Create school and owner");
    await expect(page.getByText(school, { exact: true })).toBeVisible();
    await page.context().close();
  });

  const owner = await person(browser, "owner");
  await test.step("the owner adds a course and a trainer", async () => {
    await signIn(owner, people.owner.email, people.owner.temporary);
    await replacePassword(owner, people.owner.password);
    await title(owner, "Home");
    await press(owner, /^Courses/);
    await press(owner, "Add course");
    await owner.getByLabel("Course name").fill("Car, 25 lessons");
    await owner.getByLabel(/^Fee/).fill("6500");
    await press(owner, "Save course");
    await expect(owner.getByText("Car, 25 lessons")).toBeVisible();
    await owner.goto("/trainers");
    await press(owner, "Add trainer");
    await owner.getByLabel("Trainer name").fill(people.trainer.name);
    await owner.getByLabel("Phone", { exact: true }).fill(people.trainer.phone);
    await owner.getByLabel("Temporary password").fill(people.trainer.temporary);
    await press(owner, "Save trainer");
    await expect(owner.getByText(people.trainer.name)).toBeVisible();
  });

  await test.step("the owner admits a student", async () => {
    await owner.goto("/students/new");
    await owner.getByLabel("Student name").fill(people.student.name);
    await owner.getByLabel("Phone", { exact: true }).fill(people.student.phone);
    await owner.getByLabel(/^Date of birth/).fill(people.student.born);
    await choose(owner, "Car, 25 lessons");
    await choose(owner, people.trainer.name);
    // From tomorrow, every time of the day is still free. So this test works at any hour.
    const tomorrow = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
      Date.now() + 86_400_000,
    );
    await owner.getByLabel("Start date").fill(tomorrow);
    await choose(owner, "Morning");
    await choose(owner, "7:00 AM");
    await press(owner, "Save");
    await title(owner, "Student profile");
    await expect(owner.getByText(people.student.name).first()).toBeVisible();
  });

  await test.step("the trainer ticks a lesson, undoes it and ticks again", async () => {
    const trainer = await person(browser, "trainer", true);
    await signIn(trainer, people.trainer.phone, people.trainer.temporary);
    await replacePassword(trainer, people.trainer.password);
    await title(trainer, "Today");
    await press(trainer, /^My students/);
    await trainer.getByText(people.student.name).first().click();
    await title(trainer, people.student.name);
    const first = trainer.getByRole("checkbox", { name: /1\. / }).first();
    await expect(first).not.toBeChecked();
    await first.click();
    await expect(trainer.getByText(/^Lesson 1 complete/)).toBeVisible();
    await expect(first).toBeChecked();
    await press(trainer, "Undo");
    await expect(first).not.toBeChecked();
    await first.click();
    await expect(first).toBeChecked();
    // A trainer never sees money.
    await expect(trainer.locator("body")).not.toContainText("₹");
    await trainer.context().close();
  });

  await test.step("the owner records a payment and downloads its receipt", async () => {
    await press(owner, "Record payment");
    await owner.getByLabel(/^Amount/).fill("2000");
    await choose(owner, "Cash");
    await owner.getByLabel(/^Private note/).fill(note);
    await press(owner, "Save payment");
    await expect(owner.getByText(/RMS\/\d{4}-\d{2}\/0001/).first()).toBeVisible();
    await expect(owner.getByText("₹4,500").first()).toBeVisible();
    // The worker prints the PDF. The screen offers it as soon as it is ready.
    const button = owner.getByRole("button", { name: /^Download .*PDF$/ });
    await expect(button).toBeEnabled({ timeout: 45_000 });
    const waiting = owner.waitForEvent("download");
    await button.click();
    const file = readFileSync(await (await waiting).path());
    expect(file.subarray(0, 5).toString()).toBe("%PDF-");
    expect(file.length).toBeGreaterThan(5_000);
  });

  expect(problems).toEqual([]);
  await test.step("no log holds anything about a person", () => {
    const { admin, owner: boss, trainer, student } = people;
    const secrets = [
      ...[admin.email, admin.password, temporary, setupKey],
      ...[boss.name, boss.email, boss.temporary, boss.password],
      ...[trainer.name, trainer.phone, trainer.temporary, trainer.password],
      ...[student.name, student.phone, note, school],
      ...["Ravi", "Suresh", "Meera", "Bearer ", "eyJ", "ds_refresh"],
    ];
    const written = rehearsal("logs", "--tail", "all") + rehearsal("details");
    const lines = written.split("\n");
    expect(lines.length).toBeGreaterThan(50);
    expect(lines.filter((line) => secrets.some((secret) => line.includes(secret)))).toEqual([]);
    // Somebody may have sent a test error on purpose.
    const errors = lines.filter(
      (line) => /"level":"error"/.test(line) && !/test_report/.test(line),
    );
    expect(errors).toEqual([]);
  });
});

test("a version that can't start leaves the old one running", async ({ page }) => {
  expect(rehearsal("broken")).toContain("STOPPED: The previous version is running again");
  await page.goto("/");
  await title(page, "Sign in");
  const health = () => fetch("https://api.ds.localhost/health").then((answer) => answer.status);
  expect(await page.evaluate(health)).toBe(200);
});
