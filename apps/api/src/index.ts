import { z } from "zod";
import { buildApp } from "./server.js";

const port = z.coerce
  .number()
  .int()
  .min(1)
  .max(65_535)
  .parse(process.env.API_PORT ?? 4000);
const app = buildApp();

try {
  const address = await app.listen({ host: "0.0.0.0", port });
  console.info(`API listening at ${address}`);
} catch (error) {
  await app.close();
  throw error;
}

process.once("SIGINT", () => app.close());
process.once("SIGTERM", () => app.close());
