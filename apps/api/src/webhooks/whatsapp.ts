import { randomUUID } from "node:crypto";
import { findSchoolForWhatsapp, withSchool } from "@ds/db";
import {
  type CallbackBatch,
  callbackKey,
  sealWhatsapp,
  verifyWhatsappSignature,
  type WhatsappServer,
  webhookBatches,
} from "@ds/integrations/whatsapp";
import type { WaInboundJob } from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { equal } from "../modules/auth/crypto.js";
import { type Publish, publishAll } from "../plugins/after-commit.js";
import { AppError } from "../plugins/errors.js";
import { whatsappWebhookPath } from "../plugins/signed-webhook.js";

const challengeSchema = z.object({
  "hub.mode": z.literal("subscribe"),
  "hub.verify_token": z.string().min(1).max(512),
  "hub.challenge": z.string().min(1).max(512),
});

function batches(body: Buffer) {
  try {
    return webhookBatches(JSON.parse(body.toString("utf8")));
  } catch {
    throw new AppError(400, "INVALID_INPUT", "Invalid request");
  }
}

async function store(
  { wabaId, phoneNumberId, events }: CallbackBatch,
  driver: WhatsappServer["driver"],
): Promise<WaInboundJob[]> {
  // An unknown number gets the same answer as a known one.
  const schoolId = await findSchoolForWhatsapp(phoneNumberId);
  if (!schoolId) return [];
  return withSchool(schoolId, async (tx) => {
    const account = await tx.whatsappAccount.findFirst({
      where: {
        phoneNumberId,
        wabaId,
        driver,
        status: { not: "disconnected" },
      },
      select: { id: true, generationId: true },
    });
    const generationId = account?.generationId;
    if (!generationId) return [];
    const rows = await tx.whatsappCallback.createManyAndReturn({
      data: events.map((event) => {
        const id = randomUUID();
        return {
          id,
          schoolId,
          generationId,
          accountId: account.id,
          kind: event.kind,
          eventKey: callbackKey(event),
          payloadEnc: sealWhatsapp(JSON.stringify(event), schoolId, "callback", id),
          createdAt: now(),
        };
      }),
      // Meta repeats a delivery until it gets a 200. The first copy wins.
      skipDuplicates: true,
      select: { id: true },
    });
    return rows.map(({ id }) => ({ schoolId, callbackId: id }));
  });
}

type Options = { publish: Publish; whatsapp: WhatsappServer };
export async function whatsappWebhook(app: FastifyInstance, { publish, whatsapp }: Options) {
  const { appSecret, verifyToken, driver } = whatsapp;
  const config = { signedWebhook: true } as const;

  // Keep the exact bytes that Meta signed. This parser applies to these routes only.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser("*", { parseAs: "buffer" }, (_req, body, done) => done(null, body));

  app.get(whatsappWebhookPath, { config, exposeHeadRoute: false }, async (req, reply) => {
    const query = challengeSchema.safeParse(req.query);
    if (!query.success || !verifyToken || !equal(query.data["hub.verify_token"], verifyToken))
      throw new AppError(403, "FORBIDDEN", "Access denied");
    return reply
      .headers({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" })
      .type("text/plain; charset=utf-8")
      .send(query.data["hub.challenge"]);
  });

  app.post(
    whatsappWebhookPath,
    // Meta batches events up to 3 MB.
    { config, bodyLimit: 3 * 1024 * 1024 },
    async ({ body, headers }, reply) => {
      if (
        !Buffer.isBuffer(body) ||
        !verifyWhatsappSignature(body, headers["x-hub-signature-256"], appSecret)
      )
        throw new AppError(401, "WHATSAPP_SIGNATURE_INVALID", "Invalid signature");
      const received = batches(body);
      const jobs: WaInboundJob[] = [];
      try {
        // Each school commits on its own. After a failure Meta sends the whole batch again
        // and the stored events are skipped.
        for (const batch of received) jobs.push(...(await store(batch, driver)));
      } catch (cause) {
        throw new AppError(503, "SERVICE_UNAVAILABLE", "Could not store the event", { cause });
      } finally {
        // Never keep Meta waiting for Redis. The sweeper recovers a lost job.
        void publishAll(
          jobs.map((job) => ({ job })),
          publish,
          app.monitor,
        );
      }
      return reply.code(200).send();
    },
  );
}
