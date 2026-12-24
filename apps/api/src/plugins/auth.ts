import type { Role, SessionIdentity } from "@ds/shared/contract";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { type AuthCrypto, authCrypto } from "../modules/auth/crypto.js";
import {
  checkRealm,
  denied,
  forbidden,
  liveSession,
  type Realm,
  scoped,
} from "../modules/auth/session.js";
import { type AuthState, authState } from "../modules/auth/state.js";
import { isSignedWebhook } from "./signed-webhook.js";

declare module "fastify" {
  interface FastifyContextConfig {
    roles?: Role[];
    authFlow?: boolean;
  }
  interface FastifyInstance {
    authCrypto: AuthCrypto;
    authState: AuthState;
  }
  interface FastifyRequest {
    session: SessionIdentity;
  }
}

export async function authenticate(
  req: FastifyRequest,
  reply: FastifyReply,
  realm: Realm,
  roles: readonly Role[],
) {
  const authorization = req.headers.authorization;
  if (!authorization?.startsWith("Bearer ")) throw denied();
  const id = await req.server.authCrypto.readAccess(authorization.slice(7));
  if (!id) throw denied();
  checkRealm(realm, id);
  if (!roles.includes(id.role)) throw forbidden();
  await scoped(realm, id, (tx) => liveSession(tx, id));
  await req.server.authState.limit(reply, "user-rate", id.userId, 300, 60);
  req.session = id;
  return id;
}
export function installAuth(app: FastifyInstance) {
  const crypto = authCrypto();
  const state = authState(crypto);
  app.decorate("authCrypto", crypto);
  app.decorate("authState", state);
  app.decorateRequest("session");
  app.addHook("onClose", async () => {
    state.close();
  });
  app.addHook("onRequest", async (req, reply) => {
    const path = req.routeOptions.url;
    if (req.method === "OPTIONS" || !path?.startsWith("/v1/") || isSignedWebhook(req)) return;
    const config = req.routeOptions.config;
    if (config.authFlow) {
      reply.header("Cache-Control", "no-store");
      return;
    }
    if (!config.roles?.length) throw forbidden();
    await authenticate(
      req,
      reply,
      path.startsWith("/v1/admin/") ? "admin" : "school",
      config.roles,
    );
  });
}
