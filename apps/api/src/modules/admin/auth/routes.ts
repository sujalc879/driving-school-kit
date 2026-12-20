import { withPlatform } from "@ds/db";
import { authResponseSchema, emptyQuerySchema, totpSchema } from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { TOTP } from "otpauth";
import { passwordTicket } from "../../auth/password.js";
import { sessionRoutes } from "../../auth/routes.js";
import { checkTransport, deliver } from "../../auth/session.js";
import { badCode, confirmTimeStep } from "./service.js";

export async function registerAdminAuthRoutes(app: FastifyInstance) {
  sessionRoutes(app, "admin");
  app.withTypeProvider<ZodTypeProvider>().post(
    "/v1/admin/auth/totp",
    {
      config: { authFlow: true },
      schema: {
        querystring: emptyQuerySchema,
        body: totpSchema,
        response: { 200: authResponseSchema },
      },
    },
    async (req, reply) => {
      checkTransport(req, "web");
      const { challenge, code } = req.body;
      const ticket = await app.authState.readTotp(challenge);
      if (
        ticket?.role !== "admin" ||
        ticket.schoolId !== null ||
        ticket.platform !== "web" ||
        ticket.purpose !== "totp"
      )
        throw badCode();
      await app.authState.limit(reply, "totp-rate", `${ticket.userId}\0${req.ip}`, 10, 900);
      // Read provisional material from the password-verified challenge. Existing keys stay in the database.
      const candidate =
        ticket.pendingSecret ??
        (
          await withPlatform((tx) =>
            tx.user.findUnique({ where: { id: ticket.userId }, select: { totpSecretEnc: true } }),
          )
        )?.totpSecretEnc;
      if (!candidate) throw badCode();
      const timestamp = now().getTime();
      const totp = new TOTP({
        period: 30,
        digits: 6,
        algorithm: "SHA1",
        secret: app.authCrypto.decrypt(candidate, ticket.userId),
      });
      const delta = totp.validate({ token: code, timestamp, window: 1 });
      if (delta === null) throw badCode();
      if (!(await app.authState.consume("totp", challenge))) throw badCode();
      const step = BigInt(Math.floor(timestamp / 30_000) + delta);
      const session = await withPlatform((tx) =>
        confirmTimeStep(tx, app.authCrypto, ticket, candidate, step),
      );
      return session ? deliver(reply, "admin", session) : passwordTicket(app, ticket);
    },
  );
}
