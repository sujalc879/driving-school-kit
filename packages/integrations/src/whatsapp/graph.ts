import { z } from "zod";
import { WhatsappError } from "./types.js";

export const graphId = z.string().regex(/^\d{1,40}$/);
export const tokenSchema = z.string().min(1).max(8192).regex(/^\S+$/);
export const graphVersionSchema = z.string().regex(/^v\d{1,3}\.\d{1,2}$/);
const configSchema = z.object({
  appId: graphId,
  appSecret: tokenSchema,
  graphVersion: graphVersionSchema,
});
const rejection = z.object({
  error: z.object({ code: z.int(), is_transient: z.boolean().optional() }),
});
const maxBytes = 1024 * 1024;

async function readBody(response: Response): Promise<unknown> {
  if (!response.body) throw Error();
  const reader = response.body.getReader();
  try {
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(Buffer.concat(chunks).toString("utf8"));
      size += value.length;
      if (size > maxBytes) throw Error();
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
  }
}

type Options = { token?: string; body?: unknown; query?: Record<string, string>; send?: boolean };
export class Graph {
  readonly #config: z.infer<typeof configSchema>;
  readonly #transport: typeof fetch;
  constructor(config: unknown, transport: typeof fetch) {
    const parsed = configSchema.safeParse(config);
    if (!parsed.success) throw Error("Invalid WhatsApp configuration");
    this.#config = parsed.data;
    this.#transport = transport;
  }

  get appId() {
    return this.#config.appId;
  }

  async exchange(code: string) {
    const { appId, appSecret } = this.#config;
    const data = await this.request("oauth/access_token", z.object({ access_token: tokenSchema }), {
      body: new URLSearchParams({ client_id: appId, client_secret: appSecret, code }),
    });
    return data.access_token;
  }

  debug(token: string) {
    const { appId, appSecret } = this.#config;
    return this.request(
      "debug_token",
      z.object({
        data: z.object({
          app_id: graphId,
          is_valid: z.boolean(),
          granular_scopes: z.array(
            z.object({
              scope: z.string(),
              target_ids: z.array(graphId).optional(),
            }),
          ),
        }),
      }),
      { token: `${appId}|${appSecret}`, query: { input_token: token } },
    );
  }

  // RESEARCH_NOTES §1.10. Only call the configured version on the fixed Graph
  // origin. Never follow a redirect or expose upstream bodies, URLs or tokens.
  async request<T>(
    path: string,
    schema: z.ZodType<T>,
    { token, body, query, send = false }: Options = {},
  ): Promise<T> {
    const url = new URL(`https://graph.facebook.com/${this.#config.graphVersion}/${path}`);
    for (const [key, value] of Object.entries(query ?? {})) url.searchParams.set(key, value);
    const headers = new Headers();
    if (token) headers.set("Authorization", (Buffer.isBuffer(body) ? "OAuth " : "Bearer ") + token);
    let data: BodyInit | undefined;
    if (Buffer.isBuffer(body)) {
      headers.set("file_offset", "0");
      headers.set("Content-Type", "application/octet-stream");
      data = new Uint8Array(body);
    } else if (body instanceof URLSearchParams) data = body;
    else if (body !== undefined) {
      headers.set("Content-Type", "application/json");
      data = JSON.stringify(body);
    }
    try {
      const response = await this.#transport(url, {
        method: body === undefined ? "GET" : "POST",
        headers,
        body: data,
        redirect: "error",
        signal: AbortSignal.timeout(10000),
      });
      const raw = await readBody(response);
      if (!response.ok) {
        const parsed = rejection.safeParse(raw);
        if (!parsed.success || (response.status >= 500 && send)) throw Error();
        const { code, is_transient } = parsed.data.error;
        const temporary =
          response.status === 429 ||
          response.status >= 500 ||
          !!is_transient ||
          [4, 17, 32, 613, 130429, 131056].includes(code);
        throw new WhatsappError(`meta_${code}`, temporary);
      }
      return schema.parse(raw);
    } catch (error) {
      if (error instanceof WhatsappError) throw error;
      if (send) throw new WhatsappError("delivery_uncertain", false, true);
      throw new WhatsappError("provider_unavailable", true);
    }
  }
}
