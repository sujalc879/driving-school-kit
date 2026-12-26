import { now } from "@ds/shared/time";
import type { FastifyReply } from "fastify";
import { Redis } from "ioredis";
import { z } from "zod";
import { AppError } from "../../plugins/errors.js";
import { type AuthCrypto, randomToken } from "./crypto.js";

const ticketSchema = z.object({
  purpose: z.enum(["password", "totp"]),
  userId: z.uuid(),
  schoolId: z.uuid().nullable(),
  role: z.enum(["admin", "owner", "trainer"]),
  platform: z.enum(["web", "android", "ios"]),
  passwordStamp: z.string(),
  pendingSecret: z.string().optional(),
  existingSecretStamp: z.string().optional(),
});
export type Ticket = z.infer<typeof ticketSchema>;
const testNamespace = randomToken();
// Each key has a TTL for cleanup and an explicit deadline from the shared clock.
const increment = `
  local at, window = tonumber(ARGV[1]), tonumber(ARGV[2])
  local deadline = tonumber(redis.call('hget',KEYS[1],'deadline'))
  if not deadline or deadline <= at then
    deadline = at + window
    redis.call('hset',KEYS[1],'deadline',deadline,'count',0)
    redis.call('expire',KEYS[1],window)
  end
  return {redis.call('hincrby',KEYS[1],'count',1),deadline - at}`;
const claim = `
  local data = redis.call('get',KEYS[1])
  if not data then return false end
  local attempts = redis.call('incr',KEYS[2])
  if attempts == 1 then redis.call('expire',KEYS[2],300) end
  if attempts > 5 then redis.call('del',KEYS[1]); return false end
  return data`;
const storedTicket = ticketSchema.extend({ expiresAt: z.number() });
function parseTicket(value: unknown) {
  if (typeof value !== "string") return null;
  const data = storedTicket.parse(JSON.parse(value));
  return data.expiresAt > now().getTime() ? data : null;
}

export function authState(crypto: AuthCrypto) {
  const redis = new Redis(process.env.REDIS_URL ?? "redis://localhost:63799", {
    lazyConnect: true,
    maxRetriesPerRequest: 0,
    commandTimeout: 2000,
    connectTimeout: 1500,
  });
  redis.on("error", () => {
    /* Each failed operation produces a service-unavailable response. */
  });
  const prefix = process.env.NODE_ENV === "test" ? `ds:auth:test:${testNamespace}:` : "ds:auth:v1:";
  const key = (purpose: string, value: string) => prefix + crypto.digest(purpose, value);
  async function checked<T>(action: Promise<T>): Promise<T> {
    try {
      return await action;
    } catch (cause) {
      const message = "Authentication is temporarily unavailable";
      throw new AppError(503, "SERVICE_UNAVAILABLE", message, { cause });
    }
  }
  return {
    close: () => redis.disconnect(),
    async limit(reply: FastifyReply, purpose: string, value: string, max: number, seconds: number) {
      const [count, ttl] = (await checked(
        redis.eval(increment, 1, key(purpose, value), Math.floor(now().getTime() / 1000), seconds),
      )) as [number, number];
      if (count > max) {
        reply.header("Retry-After", Math.max(ttl, 1));
        throw new AppError(429, "TOO_MANY_ATTEMPTS", "Too many attempts");
      }
    },
    async issue(data: Ticket) {
      const token = randomToken();
      await checked(
        redis.set(
          key(data.purpose, token),
          JSON.stringify({ ...data, expiresAt: now().getTime() + 300_000 }),
          "EX",
          300,
        ),
      );
      return token;
    },
    async readPassword(token: string) {
      return parseTicket(await checked(redis.get(key("password", token))));
    },
    async readTotp(token: string) {
      const value = await checked(
        redis.eval(claim, 2, key("totp", token), key("totp-attempts", token)),
      );
      return parseTicket(value);
    },
    async consume(purpose: Ticket["purpose"], token: string) {
      const value = await checked(redis.getdel(key(purpose, token)));
      return parseTicket(value);
    },
  };
}
export type AuthState = ReturnType<typeof authState>;
