import { execFile } from "node:child_process";
import { chmod, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, expect, it } from "vitest";

// What may never happen: a deployment that nobody asked for, from an untested commit or with a
// stored key. GitHub's log of this repository is public, so it may not name a server either.
const root = fileURLToPath(new URL("../../../", import.meta.url));
const read = (file: string) => readFile(root + file, "utf8");
const all = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map(([found]) => found);

type Guarantee = {
  file: string;
  kept(text: string): boolean;
  /** A change to the real file that breaks the promise. */
  broken: [from: string, to: string];
};
const deploy = ".github/workflows/deploy.yml";
const template = "deploy/aws.yaml";
/** The entries directly under a key at the start of a line. */
const under = (text: string, key: string) =>
  all(new RegExp(`^${key}:\\n((?: .*\\n|\\n)+)`, "m").exec(text)?.[1] ?? "", /^ {2}[\w-]+/gm);
const promises: Record<string, Guarantee> = {
  "only a person starts a deployment": {
    file: deploy,
    kept: (text) => under(text, "on").join() === "  workflow_dispatch",
    broken: ["on:\n", "on:\n  pull_request:\n"],
  },
  "branch and tests are checked before the sign-in": {
    file: deploy,
    kept: (text) => {
      const [before = "", after] = text.split("configure-aws-credentials@");
      return before.includes("run: deploy/release.sh allowed\n") && !!after;
    },
    broken: ["run: deploy/release.sh allowed", "run: echo allowed"],
  },
  "only main, and only with passed tests": {
    file: "deploy/release.sh",
    kept: (text) =>
      text.includes('[ "$GITHUB_REF" = refs/heads/main ] || fail') &&
      text.includes("-f branch=main -f event=push -f status=success"),
    broken: ["refs/heads/main", "refs/heads/$ANY"],
  },
  "a foreign action has a fixed commit": {
    file: deploy,
    kept: (text) => all(text, /uses: \S+/g).every((line) => /@[0-9a-f]{40}$/.test(line)),
    broken: ["checkout@", "checkout@v7 # "],
  },
  "no AWS key is stored": {
    file: deploy,
    kept: (text) => !/access.key/i.test(text) && all(text, /secrets\.\w+/g).length === 1,
    broken: ["aws-region:", "aws-access-key-id: x\n          aws-region:"],
  },
  "a pull request gets no rights": {
    file: ".github/workflows/ci.yml",
    kept: (text) => !/id-token|secrets\.|environment:|: write|pull_request_target/.test(text),
    broken: ["contents: read", "id-token: write"],
  },
  "AWS trusts one repository and one environment": {
    file: template,
    kept: (text) =>
      /StringEquals:\n.*:aud: sts\.amazonaws\.com\n.*:sub: !Sub \$\{GitHubRepository\}:environment:\$\{Environment\}\n/.test(
        text,
      ),
    broken: ["StringEquals:", "StringLike:"],
  },
  "the database is not public": {
    file: template,
    kept: (text) =>
      text.includes("PubliclyAccessible: false") &&
      all(text, /SourceSecurityGroupId/g).length === 1,
    broken: ["PubliclyAccessible: false", "PubliclyAccessible: true"],
  },
  "only web pages are reachable": {
    file: template,
    kept: (text) =>
      all(text, /\{ IpProtocol.*CidrIp.*/g).every((line) => /ToPort: (?:80|443),/.test(line)),
    broken: ["FromPort: 80, ToPort: 80", "FromPort: 22, ToPort: 22"],
  },
  "a server sends nothing to real people yet": {
    file: template,
    kept: (text) => /WHATSAPP_DRIVER=fake\n\s+PUSH_DRIVER=fake\n/.test(text),
    broken: ["WHATSAPP_DRIVER=fake", "WHATSAPP_DRIVER=meta"],
  },
};

it("deploys only by hand from main", async () => {
  // Another workflow needs its own promises here.
  expect(await readdir(`${root}.github/workflows`)).toEqual(["ci.yml", "deploy.yml"]);
  for (const [name, { file, kept, broken }] of Object.entries(promises)) {
    const text = await read(file);
    expect(kept(text), name).toBe(true);
    const changed = text.replace(...broken);
    expect(changed, name).not.toBe(text);
    expect(kept(changed), `${name}, but the mistake goes unnoticed`).toBe(false);
  }
});

it("explains only what exists", async () => {
  const [runbook = "", server = "", stack = ""] = await Promise.all(
    ["docs/RUNBOOK.md", "deploy/server/driving-school.sh", template].map(read),
  );
  const named = (text: string, pattern: RegExp) => [
    ...new Set([...text.matchAll(pattern)].map(([, name = ""]) => name)),
  ];
  const parts = (key: string) => under(stack, key).map((line) => line.trim());
  const commands = named(server, /^ {2}([a-z-]+)\)/gm);
  const secrets = named(/made_here=\(([^)]+)\)/.exec(server)?.[1] ?? "", /(\w+)/g);
  const changes = named(runbook, /--parameter-overrides([^`]+)/g).join();
  const uses: Record<string, [used: string[], known: string[]]> = {
    command: [named(runbook, /driving-school ([a-z-]+)(?=[\s`])/g), commands],
    value: [named(runbook, /(?:\$\(|^ *)show (\w+)/gm), parts("Outputs")],
    setting: [
      [
        ...named(changes, /\b(\w+)=/g),
        ...named(runbook, /`([A-Z][a-z]\w+)=\w/g),
        ...named(runbook, /^\| `([A-Z][a-z]\w+)`/gm).filter((name) => !/Alarm$/.test(name)),
      ],
      parts("Parameters"),
    ],
    alarm: [named(runbook, /`(\w+Alarm)`/g), parts("Resources")],
    secret: [
      named(runbook, /\b([A-Z]+(?:_[A-Z]+)+)\b/g),
      [...secrets, "AWS_ROLE_ARN", "AWS_REGION", "CAPABILITY_IAM", "CREATE_FAILED"],
    ],
  };
  for (const [what, [used, known]] of Object.entries(uses)) {
    expect(used.length, what).toBeGreaterThan(2);
    expect(
      used.filter((name) => !known.includes(name)),
      `unknown ${what}`,
    ).toEqual([]);
  }
  // And every command of the server is explained.
  for (const command of commands.filter((name) => !["deploy", "back"].includes(name)))
    expect(runbook, command).toContain(`driving-school ${command}`);
});

const folders: string[] = [];
afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});
const commit = "0123456789abcdef0123456789abcdef01234567";
const values = {
  APP_HOST: "app-staging.driving.test",
  API_HOST: "api-staging.driving.test",
  REGISTRY: "store.test/driving-school-staging",
  SERVER: "i-secret",
  DEPLOY_DOCUMENT: "secret-document",
  EXPO_PUBLIC_SENTRY_DSN: "https://key@sentry.test/7",
};
/** Run one step of deploy/release.sh. Small scripts take the place of every outside program. */
async function release(step: string, answers: Record<string, string>, env = {}) {
  const folder = await mkdtemp(join(tmpdir(), "release-"));
  folders.push(folder);
  await writeFile(
    join(folder, "settings"),
    Object.entries(values)
      .map((v) => v.join("="))
      .join("\n"),
  );
  for (const program of ["aws", "docker", "gh", "curl"]) {
    const script = `#!/usr/bin/env bash
      echo "${program} $*" >> "${folder}/calls"
      case "${program} $*" in
        *get-parameter*) cat "${folder}/settings" ;;
        ${answers[program] ?? ""}
      esac`;
    await writeFile(join(folder, program), script);
    await chmod(join(folder, program), 0o755);
  }
  const run = await new Promise<{ code: unknown; output: string }>((done) =>
    execFile(
      `${root}deploy/release.sh`,
      [step],
      {
        env: {
          PATH: `${folder}:${process.env.PATH}`,
          PAUSE: "0",
          TRIES: "0",
          SETTINGS_NAME: "/driving-school/staging",
          GITHUB_REF: "refs/heads/main",
          GITHUB_REPOSITORY: "owner/repo",
          GITHUB_RUN_NUMBER: "12",
          GITHUB_SHA: commit,
          VERSION: `12-${commit}`,
          ...env,
        },
      },
      (error, stdout, stderr) => done({ code: error?.code ?? 0, output: stdout + stderr }),
    ),
  );
  const calls = await readFile(join(folder, "calls"), "utf8").catch(() => "");
  // GitHub hides a value from the moment it was named in a line like this.
  const shown = run.output.replace(/^::add-mask::.*$/gm, "");
  for (const value of Object.values(values)) {
    expect(shown).not.toContain(value);
    if (step !== "allowed") expect(run.output).toContain(`::add-mask::${value}`);
  }
  return { ...run, calls };
}
const older = { VERSION: `7-${commit.replace("0", "9")}` };

it("accepts only a tested commit of main, or an earlier version", async () => {
  const passed = { gh: "*) echo 1 ;;" };
  expect((await release("allowed", passed)).code).toBe(0);
  expect((await release("allowed", { gh: "*) echo 0 ;;" })).output).toContain("have not passed");
  const branch = await release("allowed", passed, { GITHUB_REF: "refs/heads/other" });
  expect(branch.output).toContain("Only the branch main");
  for (const VERSION of ["latest", `12-${commit}; id`, commit, ""])
    expect((await release("allowed", passed, { VERSION })).code, VERSION).toBe(1);
  expect(await release("allowed", { gh: "*) exit 1 ;;" }, older)).toMatchObject({
    code: 0,
    calls: "",
  });
});

it("builds what is missing and never an earlier version", async () => {
  const without = (name: string) => ({ aws: `*describe-images*/${name}*) exit 1 ;;` });
  const ready = await release("images", {});
  expect(ready.code).toBe(0);
  expect(ready.calls).not.toContain("docker");
  const { code, calls } = await release("images", without("worker"));
  expect(code).toBe(0);
  expect(all(calls, /^docker .*/gm)).toEqual([
    "docker login --username AWS --password-stdin store.test",
    "docker compose -f docker/build.yml build worker",
    "docker compose -f docker/build.yml push --quiet worker",
  ]);
  const gone = await release("images", without("web"), older);
  expect(gone.output).toContain("this one is gone");
  expect(gone.calls).not.toContain("docker");
});

it("waits for the server and says what it said", async () => {
  const server = (last: string) => ({
    aws: `*send-command*) echo run-1 ;;
      *Status*) echo x >> "$0.asked"; [ $(wc -l < "$0.asked") -gt 2 ] && echo ${last} || echo InProgress ;;
      *StandardOutputContent*) echo "5 of 5  Start" ;;`,
  });
  const good = await release("start", server("Success"));
  expect(good.code).toBe(0);
  expect(good.output).toContain("5 of 5  Start");
  expect(good.calls).toContain(`--instance-ids i-secret --parameters version=12-${commit}`);
  const bad = await release("start", server("Failed"));
  expect(bad.code).toBe(1);
  expect(bad.output).toContain("5 of 5  Start");
  expect(bad.output).toContain("sudo driving-school details");
});

it("notices when nobody can open the new version", async () => {
  expect((await release("visit", {})).code).toBe(0);
  const closed = await release("visit", { curl: "*app-staging*) exit 7 ;;" });
  expect(closed.code).toBe(1);
  expect(closed.output).toContain("DNS");
});
