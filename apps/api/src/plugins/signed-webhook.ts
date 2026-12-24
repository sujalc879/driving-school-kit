import type { FastifyRequest } from "fastify";

declare module "fastify" {
  interface FastifyContextConfig {
    signedWebhook?: true;
  }
}
export const whatsappWebhookPath = "/v1/webhooks/whatsapp";

// Meta has no session and no app version. Exempt only the declared route, on its exact
// path and methods. The route itself verifies the token or signature.
export function isSignedWebhook({ method, routeOptions: { url, config } }: FastifyRequest) {
  return (
    config.signedWebhook === true &&
    url === whatsappWebhookPath &&
    (method === "GET" || method === "POST")
  );
}
