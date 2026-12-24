import { randomBytes, randomUUID } from "node:crypto";
import { formatINR } from "@ds/shared";
import { expect, it } from "vitest";
import {
  FakeWhatsapp,
  MetaWhatsapp,
  openWhatsapp,
  type SendInput,
  sealWhatsapp,
  templateDefinitions,
  templateValues,
  WhatsappError,
  whatsappDigest,
  whatsappDriver,
  whatsappServer,
} from "./index.js";

it("binds ciphertext to its school, purpose and attempt", () => {
  const key = randomBytes(32).toString("base64");
  const school = randomUUID(),
    attempt = randomUUID(),
    value = randomUUID();
  const ciphertext = sealWhatsapp(value, school, "token", attempt, key);
  expect(ciphertext).not.toContain(value);
  expect(sealWhatsapp(value, school, "token", attempt, key)).not.toBe(ciphertext);
  expect(openWhatsapp(ciphertext, school, "token", attempt, key)).toBe(value);
  // Match the cause, so an unrelated error can't stand in for a rejected ciphertext.
  for (const [data, tenant, purpose, id, secret] of [
    [ciphertext, randomUUID(), "token", attempt, key],
    [ciphertext, school, "pin", attempt, key],
    [ciphertext, school, "token", randomUUID(), key],
    [ciphertext, school, "token", attempt, randomBytes(32).toString("base64")],
    [`${ciphertext}!`, school, "token", attempt, key],
  ] as const)
    expect(() => openWhatsapp(data, tenant, purpose, id, secret)).toThrow(
      /unable to authenticate data|Invalid WhatsApp ciphertext/,
    );
  expect(() => sealWhatsapp(value, school, "token", attempt, "bad")).toThrow();
  const digest = whatsappDigest(value, school, "phone", key);
  expect(digest).toMatch(/^[a-f0-9]{64}$/);
  expect(whatsappDigest(value, school, "phone", key)).toBe(digest);
  expect(whatsappDigest(value, randomUUID(), "phone", key)).not.toBe(digest);
  expect(whatsappDigest(value, school, "input", key)).not.toBe(digest);
});

const account = { wabaId: "33", phoneNumberId: "44", token: randomUUID() };
const config = { appId: "55", appSecret: randomUUID(), graphVersion: "v99.1" };
const confirmation = {
  kind: "owner_confirmation",
  to: "+919999900123",
  correlationId: randomUUID(),
} as const;
const receipt: SendInput = {
  kind: "template",
  to: confirmation.to,
  correlationId: randomUUID(),
  name: "payment_receipt",
  version: 1,
  values: templateValues("payment_receipt", {
    student: "Learner",
    fee: formatINR(600000),
    balance: formatINR(400000),
    paid: formatINR(200000),
    amount: formatINR(200000),
    receipt_no: "DEMO/2026-27/0001",
    mode: "upi",
  }),
  documentUrl: "https://example.invalid/receipt.pdf",
};

it("keeps five Utility templates, ordered values and only two document headers", () => {
  expect(templateDefinitions.map((d) => d.name)).toEqual([
    "admission_receipt",
    "admission_welcome",
    "payment_receipt",
    "lesson_completed",
    "course_completed",
  ]);
  expect(templateDefinitions.filter((d) => d.document).map((d) => d.name)).toEqual([
    "admission_receipt",
    "payment_receipt",
  ]);
  for (const t of templateDefinitions) {
    expect(t).toMatchObject({ category: "UTILITY", language: "en", version: 1 });
    expect(t.text.match(/{{\d+}}/g)).toEqual(t.params.map((_, i) => `{{${i + 1}}}`));
    expect(t.text).not.toContain("₹");
    expect(t.params.length).toBe(t.examples.length);
  }
  expect(receipt.values).toEqual([
    "Learner",
    "₹2,000",
    "UPI",
    "DEMO/2026-27/0001",
    "₹2,000",
    "₹6,000",
    "₹4,000",
  ]);
  expect(
    templateValues("lesson_completed", {
      student: "Learner",
      total: 2,
      done: 1,
      remaining: 1,
      lesson_title: "Controls",
    }),
  ).toEqual(["Learner", "1", "2", "Controls", "1"]);
  expect(() => templateValues("lesson_completed", {})).toThrow(WhatsappError);
});

it("defaults to isolated simulations, validates inputs and requires live configuration", async () => {
  expect(whatsappDriver({})).toBeInstanceOf(FakeWhatsapp);
  expect(() => whatsappDriver({ NODE_ENV: "production" })).toThrow();
  expect(() => whatsappDriver({ NODE_ENV: "test", WHATSAPP_DRIVER: "meta" })).toThrow();
  expect(
    () =>
      new MetaWhatsapp({ ...config, graphVersion: "v1.0/../auth" }, async () => Response.json({})),
  ).toThrow();
  expect(
    () => new MetaWhatsapp({ ...config, appSecret: "" }, async () => Response.json({})),
  ).toThrow();
  const fake = new FakeWhatsapp();
  fake.failNext = new WhatsappError("rate_limited", true);
  await expect(fake.send(account, confirmation)).rejects.toMatchObject({ retryable: true });
  const result = await fake.send(account, receipt);
  expect(fake.status(0, "delivered")).toEqual({
    id: result.waMessageId,
    status: "delivered",
    biz_opaque_callback_data: receipt.correlationId,
  });
  expect(fake.calls).toEqual(["send", "send"]);
  expect(fake.sent).toHaveLength(1);
  expect(JSON.stringify(fake)).not.toContain(account.token);
  await expect(fake.send(account, { ...receipt, version: 2 })).rejects.toThrow(WhatsappError);
  await expect(fake.send(account, { ...receipt, documentUrl: undefined })).rejects.toThrow(
    WhatsappError,
  );
  await expect(
    fake.send(account, { ...receipt, documentUrl: "http://localhost/receipt" }),
  ).rejects.toThrow(WhatsappError);
});

it("refuses to serve live WhatsApp with a missing setting and shows no real ID in a simulation", () => {
  const live = {
    WHATSAPP_DRIVER: "meta",
    META_APP_ID: "55",
    META_APP_SECRET: "app-secret",
    META_ES_CONFIG_ID: "66",
    META_GRAPH_VERSION: "v25.0",
    META_WEBHOOK_VERIFY_TOKEN: "verify",
  };
  expect(whatsappServer(live)).toEqual({
    driver: "meta",
    appSecret: "app-secret",
    verifyToken: "verify",
    signup: { appId: "55", configId: "66", graphVersion: "v25.0" },
  });
  for (const name of Object.keys(live).slice(1))
    for (const value of [undefined, "", " "])
      expect(() => whatsappServer({ ...live, [name]: value }), name).toThrow(
        "Invalid WhatsApp configuration",
      );
  expect(() => whatsappServer({ NODE_ENV: "production" })).toThrow();
  const simulated = whatsappServer({ ...live, WHATSAPP_DRIVER: "fake", META_APP_SECRET: "" });
  expect(simulated).toMatchObject({
    driver: "fake",
    appSecret: undefined,
    signup: { appId: "0", configId: "0" },
  });
});

it("checks the app, both WABA permissions and phone membership before binding", async () => {
  const calls: Request[] = [];
  const scopeNames = ["whatsapp_business_management", "whatsapp_business_messaging"];
  const scopes = scopeNames.map((scope) => ({ scope, target_ids: [account.wabaId] }));
  const grant = { app_id: config.appId, is_valid: true, granular_scopes: scopes };
  const driver = new MetaWhatsapp(config, async (input, init) => {
    const req = new Request(input, init);
    calls.push(req);
    const path = new URL(req.url).pathname;
    if (path.endsWith("/oauth/access_token")) return Response.json({ access_token: account.token });
    if (path.endsWith("/debug_token")) return Response.json({ data: grant });
    if (path.endsWith("/33/phone_numbers"))
      return Response.json({
        data: [
          {
            id: "44",
            display_phone_number: "+91 99999 00000",
            verified_name: "Driving School",
            is_on_biz_app: false,
          },
        ],
      });
    return Response.json({ success: true });
  });
  const code = randomUUID();
  expect(await driver.exchange(code)).toBe(account.token);
  expect(calls[0]?.url).not.toContain(config.appSecret);
  expect(calls[0]?.url).not.toContain(code);
  expect((await calls[0]?.formData())?.get("code")).toBe(code);
  expect(await driver.verify(account)).toEqual({
    displayName: "Driving School",
    displayPhone: "+919999900000",
    coexistence: false,
  });
  await driver.subscribe(account);
  await driver.register(account, String(Math.floor(Math.random() * 1000000)).padStart(6, "0"));
  expect(calls.map((c) => new URL(c.url).pathname)).toEqual([
    "/v99.1/oauth/access_token",
    "/v99.1/debug_token",
    "/v99.1/33/phone_numbers",
    "/v99.1/33/subscribed_apps",
    "/v99.1/44/register",
  ]);
  expect(
    calls.every(
      (c) => new URL(c.url).origin === "https://graph.facebook.com" && c.redirect === "error",
    ),
  ).toBe(true);
  await expect(driver.verify({ ...account, wabaId: "22" })).rejects.toMatchObject({
    code: "invalid_grant",
  });
  await expect(driver.verify({ ...account, phoneNumberId: "43" })).rejects.toMatchObject({
    code: "phone_mismatch",
  });
  grant.app_id = "99";
  await expect(driver.verify(account)).rejects.toMatchObject({ code: "invalid_grant" });
  grant.app_id = config.appId;
  scopes.pop();
  await expect(driver.verify(account)).rejects.toMatchObject({ code: "invalid_grant" });
  await expect(driver.verify({ ...account, phoneNumberId: "/auth" })).rejects.toMatchObject({
    code: "invalid_account",
  });
});

it("submits synthetic document examples and only reuses matching approved Utility content", async () => {
  const rows: {
    name: string;
    language: string;
    category: string;
    status: string;
    id: string;
    components: unknown[];
  }[] = [];
  const uploads: string[] = [];
  let funding: string | null | undefined;
  const driver = new MetaWhatsapp(config, async (input, init) => {
    const req = new Request(input, init);
    const path = new URL(req.url).pathname;
    if (path.endsWith("/55/uploads")) return Response.json({ id: "upload:sample?sig=signed" });
    if (path.endsWith("/upload:sample")) {
      uploads.push(await req.text());
      return Response.json({ h: "example" });
    }
    if (path.endsWith("/33/phone_numbers"))
      return Response.json({
        data: [
          {
            id: "44",
            display_phone_number: "+919999900000",
            quality_rating: "GREEN",
            status: "CONNECTED",
          },
        ],
      });
    if (path.endsWith("/33")) return Response.json({ id: "33", primary_funding_id: funding });
    if (req.method === "GET") return Response.json({ data: rows });
    const row = { ...(await req.json()), status: "PENDING", id: String(rows.length + 1) };
    rows.push(row);
    return Response.json(row);
  });
  expect((await driver.ensureTemplates(account)).map((row) => row.status)).toEqual(
    Array(5).fill("pending"),
  );
  expect(uploads).toHaveLength(2);
  for (const pdf of uploads) expect(pdf).toMatch(/^%PDF-[\s\S]*DEMO[\s\S]*%%EOF\n$/);
  for (const [i, row] of rows.entries()) {
    const def = templateDefinitions[i];
    expect(row.components.at(-1)).toEqual({
      type: "BODY",
      text: def?.text,
      example: { body_text: [def?.examples] },
    });
    if (def?.document)
      expect(row.components[0]).toEqual({
        type: "HEADER",
        format: "DOCUMENT",
        example: { header_handle: ["example"] },
      });
    row.status = "APPROVED";
  }
  expect((await driver.ensureTemplates(account)).map((row) => row.status)).toEqual(
    Array(5).fill("approved"),
  );
  expect(rows).toHaveLength(5);
  expect(await driver.health(account)).toMatchObject({
    quality: "GREEN",
    numberReady: true,
    billing: "unknown",
  });
  funding = null;
  expect((await driver.health(account)).billing).toBe("missing");
  funding = "5";
  const [first, second, third, fourth] = rows;
  if (!first || !second || !third || !fourth) throw Error();
  first.category = "MARKETING";
  second.components = [{ type: "BODY", text: "Changed" }];
  third.components.shift();
  fourth.status = "PAUSED";
  rows.pop();
  const health = await driver.health(account);
  expect(health.billing).toBe("confirmed");
  expect(health.templates.map((t) => t.status)).toEqual([
    "disabled",
    "disabled",
    "disabled",
    "paused",
    "disabled",
  ]);
});

it("sends an ordered document header or the single fixed confirmation", async () => {
  const calls: unknown[] = [];
  const driver = new MetaWhatsapp(config, async (input, init) => {
    const req = new Request(input, init);
    calls.push(await req.json());
    return Response.json({ messages: [{ id: "wamid.accepted" }] });
  });
  expect(await driver.send(account, receipt)).toEqual({ waMessageId: "wamid.accepted" });
  await driver.send(account, confirmation);
  expect(calls[0]).toEqual({
    messaging_product: "whatsapp",
    to: receipt.to.slice(1),
    type: "template",
    biz_opaque_callback_data: receipt.correlationId,
    template: {
      name: "payment_receipt",
      language: { code: "en" },
      components: [
        {
          type: "header",
          parameters: [
            { type: "document", document: { link: receipt.documentUrl, filename: "Receipt.pdf" } },
          ],
        },
        { type: "body", parameters: receipt.values.map((text) => ({ type: "text", text })) },
      ],
    },
  });
  expect(calls[1]).toMatchObject({
    type: "text",
    text: { body: "Your driving school WhatsApp connection test succeeded." },
  });
});

it("distinguishes definite rejections from lost acknowledgements and hides sensitive errors", async () => {
  for (const status of [400, 429, 503]) {
    const driver = new MetaWhatsapp(config, async () =>
      Response.json({ error: { code: 100, message: account.token } }, { status }),
    );
    await expect(driver.send(account, confirmation)).rejects.toMatchObject({
      retryable: status === 429,
      uncertain: status === 503,
      message: "WhatsApp request failed",
    });
  }
  for (const transport of [
    async () => {
      throw Error(config.appSecret);
    },
    async () => Response.json({ messages: [] }),
    async () =>
      new Response(" ".repeat(1024 * 1024) + JSON.stringify({ messages: [{ id: "oversized" }] })),
  ]) {
    const driver = new MetaWhatsapp(config, transport);
    await expect(driver.send(account, receipt)).rejects.toMatchObject({
      code: "delivery_uncertain",
      retryable: false,
      uncertain: true,
    });
    await expect(driver.health(account)).rejects.toMatchObject({
      code: "provider_unavailable",
      retryable: true,
      uncertain: false,
    });
  }
});
