import type { FastifyContextConfig, FastifyInstance, FastifySchema } from "fastify";

export type Endpoint = {
  method: string;
  url: string;
  config: FastifyContextConfig;
  schema: FastifySchema;
};

declare module "fastify" {
  interface FastifyInstance {
    /** Every address of this API, in the order in which it was added. */
    endpoints: readonly Endpoint[];
  }
}

/**
 * Remember every address. Call this before anything adds one. The cross-school test walks
 * this list, so an address that is missing here would go untested.
 */
export function recordEndpoints(app: FastifyInstance) {
  const endpoints: Endpoint[] = [];
  app.decorate("endpoints", endpoints);
  app.addHook("onRoute", ({ method, url, config = {}, schema = {} }) => {
    // Fastify answers HEAD with the same handler and checks as GET.
    for (const one of [method].flat())
      if (one !== "HEAD") endpoints.push({ method: one, url, config, schema });
  });
}
