import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

// The Code Review Rules of AGENTS.md that a program can check, for every file in the
// repository. The repository is public, so what lands here can never be taken back.
const root = fileURLToPath(new URL("../../../", import.meta.url));
const files = execFileSync("git", ["ls-files", "-z", "-co", "--exclude-standard"], { cwd: root })
  .toString()
  .split("\0")
  .filter((file) => file && file !== "pnpm-lock.yaml" && !/\.(?:woff2|png|ico|ttf)$/.test(file));

type Rule = {
  /** Return what is wrong in one file. */
  check(file: string, text: string): string[];
  /** A file that must be refused, and one that must pass. */
  wrong: [file: string, text: string];
  right: [file: string, text: string];
};
// This file quotes mistakes as text.
const self = "packages/shared/src/repository-rules.test.ts";
const code = (file: string) => /^(?:apps|packages)\/.*\.tsx?$/.test(file) && file !== self;
const test = (file: string) => /\.test\.ts$|\/test\/|fixtures\.ts$|\/cross-school\//.test(file);
const all = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map(([found]) => found);
const settings = new Set(
  all(readFileSync(`${root}.env.example`, "utf8"), /^[A-Z][A-Z0-9_]+(?==)/gm),
);
// Written in pieces, so that this file passes its own rules.
const realPhone = ["+91", "98765", "43210"].join("");

const rules: Record<string, Rule> = {
  "all schools at once only for admins and schedulers": {
    check: (file, text) =>
      code(file) &&
      !test(file) &&
      !/^packages\/db\/|^apps\/api\/src\/modules\/admin\//.test(file) &&
      // The admin's own sign-in, the list of schools for the nightly jobs, and the commands
      // that run on the server itself, out of reach for any request.
      file !== "apps/api/src/modules/auth/session.ts" &&
      file !== "apps/api/src/cli/admin.ts" &&
      file !== "apps/api/src/cli/keys.ts" &&
      file !== "apps/worker/src/self-check.ts" &&
      file !== "apps/worker/src/paging.ts"
        ? all(text, /\bwithPlatform\b/g)
        : [],
    wrong: ["apps/api/src/modules/owner/x.ts", "withPlatform((tx) => tx.payment.findMany())"],
    right: ["apps/api/src/modules/admin/x.ts", "withPlatform((tx) => tx.school.findMany())"],
  },
  "one database client": {
    check: (file, text) =>
      code(file) && !file.startsWith("packages/db/")
        ? all(text, /new PrismaClient\(|from "pg"|from "@prisma\/[^"]+"/g)
        : [],
    wrong: ["apps/worker/src/x.ts", 'import { Pool } from "pg";'],
    right: ["packages/db/src/x.ts", 'import { Pool } from "pg";'],
  },
  "no raw SQL from text": {
    check: (file, text) =>
      code(file) && !file.startsWith("packages/db/test/")
        ? all(text, /\$(?:query|execute)Raw(?:Unsafe\b|\()|Prisma\.raw\(/g)
        : [],
    wrong: ["packages/db/src/x.ts", "tx.$queryRawUnsafe(text)"],
    right: ["packages/db/src/x.ts", "tx.$queryRaw<Row[]>`SELECT 1`"],
  },
  "one clock": {
    check: (file, text) =>
      code(file) && !test(file) && !/\/seed\/|^packages\/shared\/src\/time\.ts$/.test(file)
        ? all(text, /new Date\(\)|Date\.now\(\)/g)
        : [],
    wrong: ["apps/api/src/x.ts", "const today = new Date();"],
    right: ["apps/api/src/x.ts", "const later = new Date(+now() + 1000);"],
  },
  "one log": {
    check: (file, text) =>
      /^(?:apps\/(?:api|worker)|packages\/[^/]+)\/src\//.test(file) &&
      !test(file) &&
      file !== "packages/integrations/src/monitoring/index.ts" &&
      // Commands talk to the person at the terminal.
      !file.includes("/src/cli/") &&
      file !== "apps/worker/src/whatsapp/demo.ts"
        ? all(text, /\bconsole\.\w+/g)
        : [],
    wrong: ["apps/worker/src/x.ts", "console.error(error)"],
    right: ["apps/worker/src/x.ts", 'log.error("job_failed", {}, error)'],
  },
  "every setting is in .env.example": {
    check: (file, text) =>
      code(file) && !test(file)
        ? [...text.matchAll(/\benv\.([A-Z][A-Z0-9_]+)|\bsetting\(\s*"([A-Z][A-Z0-9_]+)"/g)]
            .map(([, a, b]) => a ?? b ?? "")
            .filter((name) => !settings.has(name))
        : [],
    wrong: ["apps/api/src/x.ts", "process.env.BRAND_NEW_SETTING"],
    right: ["apps/api/src/x.ts", 'setting("REDIS_URL", text)'],
  },
  "no real phone number": {
    // Fixtures use +9199999xxxxx only.
    check: (_file, text) =>
      all(text, /(?<![\w.-])(?:\+?91[- ]?)?[6-9]\d{4}[- ]?\d{5}(?![\w-])/g).filter(
        (found) => !/^(?:\+?91[- ]?)?99999/.test(found),
      ),
    wrong: ["README.md", `Call ${realPhone}`],
    right: ["README.md", "Call +919999912345"],
  },
  "no real email address": {
    check: (_file, text) =>
      all(text, /[\w.+-]+@(?:[\w-]+\.)+[a-z]{2,}/gi).filter(
        (found) =>
          !/@(?:[\w-]+\.)*(?:example\.(?:com|in|test)|example|test|yourbrand\.in)$/i.test(found),
      ),
    wrong: ["docs/RUNBOOK.md", ["owner", "school.in"].join("@")],
    right: ["docs/RUNBOOK.md", "owner1@example.test"],
  },
  "no key, token or account number": {
    check: (_file, text) =>
      all(
        text,
        new RegExp(
          [
            "\\b(?:AKIA|ASIA)[0-9A-Z]{16}\\b",
            "-----BEGIN [A-Z ]*PRIVATE KEY-----\\s+[\\w+/=]{40}",
            "\\bgh[pousr]_[A-Za-z0-9]{30,}",
            "\\bgithub_pat_\\w{20,}",
            "\\bEAA[A-Za-z0-9]{40,}",
            "\\bxox[abpr]-[\\w-]{10,}",
            "https://[0-9a-f]{32}@",
            "arn:aws:[\\w-]+:[\\w-]*:\\d{12}\\b",
            "\\b\\d{12}\\.dkr\\.ecr\\b",
          ].join("|"),
          "g",
        ),
      ),
    wrong: ["deploy/aws.yaml", ["arn:aws:iam:", "210987654321", "role/deploy"].join(":")],
    right: ["deploy/aws.yaml", "arn:aws:iam::$" + "{AWS::AccountId}:role/deploy"],
  },
};

it("follows the repository rules", () => {
  expect(files.length).toBeGreaterThan(400);
  expect(settings.size).toBeGreaterThan(30);
  const problems: string[] = [];
  for (const file of files) {
    const text = readFileSync(root + file, "utf8");
    for (const [name, rule] of Object.entries(rules))
      for (const found of rule.check(file, text)) problems.push(`${file}: ${name}: ${found}`);
  }
  expect(problems).toEqual([]);
});

const read = (file: string) => readFileSync(root + file, "utf8");
const versions = (file: string, pattern: RegExp) => [
  ...new Set([...read(file).matchAll(pattern)].map(([, version]) => version)),
];

it("names the same version and setting everywhere", () => {
  const { engines, packageManager } = JSON.parse(read("package.json"));
  const docker = "docker/Dockerfile";
  // An image must run what the tests ran.
  expect(versions(docker, /FROM node:([\d.]+)-/g)).toEqual([engines.node]);
  expect(read(".nvmrc").trim()).toBe(engines.node);
  expect(versions(docker, /pnpm@([\d.]+)/g)).toEqual([packageManager.replace("pnpm@", "")]);
  // One version for the PDF browser, its image and the end-to-end test.
  const playwright = versions(
    "pnpm-lock.yaml",
    /^ {2}(?:@playwright\/test|playwright)@([\d.]+):$/gm,
  );
  expect(playwright).toHaveLength(1);
  expect(versions(docker, /playwright:v([\d.]+)-/g)).toEqual(playwright);
  for (const file of [
    "docker-compose.yml",
    "docker/rehearsal/compose.yml",
    ".github/workflows/ci.yml",
  ])
    expect(versions(file, /postgres:(\d+)-alpine/g), file).toEqual(["17"]);

  // Production gets no setting that the list of settings doesn't explain.
  const used = [
    ...versions("docker-compose.prod.yml", /\$\{([A-Z][A-Z0-9_]+)/g),
    ...versions("deploy/server/compose.aws.yml", /\$\{([A-Z][A-Z0-9_]+)/g),
    ...versions("docker/build.yml", /\$\{([A-Z][A-Z0-9_]+)/g),
    ...versions("docker/Caddyfile", /\{\$([A-Z][A-Z0-9_]+)\}/g),
  ];
  expect(used.length).toBeGreaterThan(25);
  expect(used.filter((name) => name && !settings.has(name))).toEqual([]);
  // The owner of the tables can switch row security off. No running program may be the owner.
  const [programs] = read("docker-compose.prod.yml").split("# ---- One-time commands");
  expect(programs).not.toMatch(/DATABASE_(?:MIGRATE|MASTER)/);
});

it("has rules that notice a mistake", () => {
  for (const [name, { check, wrong, right }] of Object.entries(rules)) {
    expect(check(...wrong), name).toHaveLength(1);
    expect(check(...right), name).toEqual([]);
  }
});
