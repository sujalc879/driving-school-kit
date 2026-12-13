import { disconnectDatabase } from "../src/index.js";
import { demoPassword, seedDemo } from "./demo.js";

try {
  await seedDemo();
  process.stdout.write(
    `Seeded two demo schools. Initial admin login: admin@example.test / ${demoPassword}\n`,
  );
} finally {
  await disconnectDatabase();
}
