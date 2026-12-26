import { randomUUID } from "node:crypto";
import { schoolDigest } from "@ds/db/test";
import type { FastifyInstance } from "fastify";
import type { Endpoint } from "../plugins/endpoints.js";
import type { Requests, Sample } from "./requests.js";
import { createWorld, type Method, type Role, type World } from "./world.js";

type Headers = Record<string, string>;
type Answer = Awaited<ReturnType<typeof send>>;
type Setup = {
  app: FastifyInstance;
  requests: Requests;
  publicAddresses: ReadonlySet<string>;
  /** Headers of a signed-in company admin. */
  admin: Headers;
  /** All addresses of the API, or a few to try out this check itself. */
  endpoints?: readonly Endpoint[];
  /** The jobs that the API has added so far. */
  jobs: readonly { schoolId: string }[];
};

const uuid = /[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/gi;
/**
 * An ID that never existed, right next to a given one. Some lists continue after a position,
 * so a random ID could give another page although nothing leaks.
 */
const neighbour = (id: string) => id.slice(0, -1) + (id.endsWith("0") ? "1" : "0");
const parts = [
  ["params", "params"],
  ["querystring", "query"],
  ["body", "body"],
] as const;

type Definition = {
  format?: string;
  shape?: Record<string, unknown>;
  options?: unknown[];
} & Record<string, unknown>;

/** Every place where a contract takes an ID, such as "body.trainerId". */
export function idInputs(schema: Endpoint["schema"]): string[] {
  const found = new Set<string>();
  function walk(node: unknown, path: string) {
    const def = (node as { _zod?: { def?: Definition } } | undefined)?._zod?.def;
    if (!def) return;
    if (def.format === "uuid" || def.format === "guid") found.add(path);
    for (const [key, value] of Object.entries(def.shape ?? {})) walk(value, `${path}.${key}`);
    for (const option of def.options ?? []) walk(option, path);
    for (const inner of ["innerType", "in", "element", "left", "right", "valueType"])
      walk(def[inner], path);
  }
  for (const [name, path] of parts) walk((schema as Record<string, unknown>)[name], path);
  return [...found];
}

type Tree = { [key: string]: unknown };
/** Every place where a request holds an ID, also one that its contract calls a plain text. */
function idValues(node: unknown, path = ""): string[] {
  if (typeof node === "string") return node.match(uuid) ? [path] : [];
  if (typeof node !== "object" || node === null) return [];
  return Object.entries(node).flatMap(([key, value]) =>
    idValues(value, path ? `${path}.${key}` : key),
  );
}
const at = (sample: Sample, path: string) =>
  path.split(".").reduce<unknown>((node, key) => (node as Tree | undefined)?.[key], sample);
function put(sample: Sample, path: string, value: unknown): Sample {
  const copy = structuredClone(sample);
  const keys = path.split(".");
  const last = keys.pop() ?? "";
  (keys.reduce<Tree>((node, key) => node[key] as Tree, copy as Tree) as Tree)[last] = value;
  return copy;
}
/** The app makes these up itself. Two schools may use the same one. */
const chosen = (path: string) => path.endsWith(".clientRequestId");
/** The records that a request names. The support view is the admin's own. */
const records = (sample: Sample) =>
  idValues(sample).filter((path) => !chosen(path) && path !== "params.viewId");

function send(app: FastifyInstance, { method, url }: Endpoint, sample: Sample, headers: Headers) {
  const path = url.replace(/:(\w+)/g, (_, name) =>
    encodeURIComponent(sample.params?.[name] ?? randomUUID()),
  );
  const query = new URLSearchParams(sample.query).toString();
  return app.inject({
    method: method as Method,
    url: query ? `${path}?${query}` : path,
    headers,
    payload: sample.body,
  });
}
const money = /"[^"]*(?:fee|paise|balance|payment|discount|receipt)[^"]*"\s*:/i;
const ok = ({ statusCode }: Answer) => statusCode >= 200 && statusCode < 300;
/** An answer without the ID that was sent, so that two answers can be compared. */
const shape = ({ statusCode, body }: Answer, sent: unknown) =>
  `${statusCode} ${body.replaceAll(String(sent), "<sent>")}`;

/**
 * Try every address of the API as one school with the records of another. Return one
 * sentence for each problem, and none if every school is on its own.
 */
export async function findLeaks(setup: Setup) {
  const { app, requests, publicAddresses, admin, jobs, endpoints = app.endpoints } = setup;
  const problems: string[] = [];
  const [victim, attacker] = [await createWorld(app), await createWorld(app)];
  const traces = await victim.traces();
  /** What an answer reveals about the other school, apart from what the request itself said. */
  const reveals = ({ body }: Answer, sent: Sample) => {
    const told = JSON.stringify(sent);
    return traces.find((trace) => body.includes(trace) && !told.includes(trace));
  };
  const added = jobs.length;
  let before = JSON.stringify(await schoolDigest(victim.schoolId));

  /** Compare the other school's IDs with IDs that never existed, one at a time and together. */
  async function attack(
    say: (text: string) => void,
    endpoint: Endpoint,
    [mine, theirs]: [Sample, Sample],
    headers: () => Promise<Headers>,
  ) {
    const paths = records(mine);
    for (const path of paths) {
      const foreign = put(mine, path, at(theirs, path));
      const unknown = put(mine, path, String(at(theirs, path)).replace(uuid, neighbour));
      const answer = await send(app, endpoint, foreign, await headers());
      const control = await send(app, endpoint, unknown, await headers());
      if (shape(answer, at(foreign, path)) !== shape(control, at(unknown, path)))
        say(`${path} of another school answers ${answer.statusCode}, an unknown one differently`);
      if (ok(answer) && !path.startsWith("query."))
        say(`accepts ${path} of another school (${answer.statusCode})`);
      if (reveals(answer, foreign)) say(`shows data of another school for its ${path}`);
    }
    if (!paths.length) return;
    const all = await send(app, endpoint, theirs, await headers());
    if (ok(all) && paths.some((path) => !path.startsWith("query.")))
      say(`accepts a complete request with another school's records (${all.statusCode})`);
    if (reveals(all, theirs)) say("shows data of another school for its records");
  }

  /** A real request must work for its own school. Otherwise a refusal proves nothing. */
  async function works(
    say: (text: string) => void,
    endpoint: Endpoint,
    samples: (world: World) => Sample[],
    index: number,
    role: Role,
  ) {
    const pick = (world: World) => samples(world)[index] ?? {};
    const reads = endpoint.method === "GET";
    const school = reads ? attacker : await createWorld(app);
    const sample = pick(school);
    const answer = await send(app, endpoint, sample, await school.headers(role, sample.web));
    if (!ok(answer)) say(`the sample request fails (${answer.statusCode} ${answer.body})`);
    if (reveals(answer, sample)) say("shows data of another school");
    if (role === "trainer" && money.test(answer.body)) say("shows money to a trainer");
    const ids = idValues(sample).filter(chosen);
    if (!ids.length) return;
    // A second school happens to use the same number for its own request.
    const second = await createWorld(app);
    const same = ids.reduce((copy, path) => put(copy, path, at(sample, path)), pick(second));
    const repeated = await send(app, endpoint, same, await second.headers(role, same.web));
    if (repeated.statusCode !== answer.statusCode)
      say(`a request number of another school changes the answer (${repeated.statusCode})`);
    const other = await school.traces();
    if (other.some((trace) => repeated.body.includes(trace)))
      say("answers with the result of another school's request");
  }

  async function guarded(
    say: (text: string) => void,
    endpoint: Endpoint,
    refused: [string, Headers][],
  ) {
    const version = { "x-app-version": "0.2.0" };
    const nobody = await send(app, endpoint, {}, version);
    if (nobody.statusCode !== 401) say(`answers without a sign-in (${nobody.statusCode})`);
    for (const [who, headers] of refused) {
      const { statusCode } = await send(app, endpoint, {}, headers);
      if (statusCode !== 403) say(`does not refuse ${who} (${statusCode})`);
    }
  }

  const view = await app.inject({
    method: "POST",
    url: `/v1/admin/schools/${attacker.schoolId}/support`,
    headers: admin,
    payload: { reason: "Cross-school check" },
  });
  const viewId = String(view.json().id);
  const untouched = JSON.stringify(await schoolDigest(attacker.schoolId));

  const seen = new Set<string>();
  const real: (() => Promise<void>)[] = [];
  for (const endpoint of endpoints) {
    const { method, url, config, schema } = endpoint;
    const key = `${method} ${url}`;
    const say = (text: string) => problems.push(`${key}: ${text}`);
    if (seen.has(key)) continue;
    seen.add(key);
    const roles = config.roles ?? [];
    if (!roles.length) {
      if (!publicAddresses.has(key)) say("is open to everybody and not on the list of public ones");
      continue;
    }
    const people: [Role, Headers][] = [
      ["owner", await attacker.headers("owner")],
      ["trainer", await attacker.headers("trainer")],
    ];
    if (roles.includes("admin")) {
      if (!url.startsWith("/v1/admin/") || roles.length > 1) say("mixes admins with schools");
      await guarded(say, endpoint, people);
      const copy = url.replace("/v1/admin/support/:viewId/owner/", "/v1/owner/");
      const make = copy === url ? undefined : requests[`GET ${copy}`];
      if (!make) continue;
      // An admin who looks at one school must not see another one either.
      const look = (sample: Sample) => ({ ...sample, params: { ...sample.params, viewId } });
      const [mine, theirs] = [make(attacker), make(victim)].map((one) => [one].flat().map(look));
      for (const [i, sample] of (mine ?? []).entries()) {
        const answer = await send(app, endpoint, sample, admin);
        if (reveals(answer, sample)) say("shows data of another school");
        await attack(say, endpoint, [sample, theirs?.[i] ?? {}], async () => admin);
      }
      continue;
    }

    const make = requests[key];
    if (!make) {
      say("has no sample request. Add it to cross-school/requests.ts");
      continue;
    }
    await guarded(say, endpoint, [
      ["an admin", admin],
      ...people.filter(([role]) => !roles.includes(role)),
    ]);
    const samples = (world: World) => [make(world)].flat();
    const [mine, theirs] = [samples(attacker), samples(victim)];
    for (const path of idInputs(schema))
      if (!mine.some((sample) => at(sample, path) !== undefined))
        say(`its sample request has no ${path}`);
    for (const role of roles as Role[])
      for (const [i, sample] of mine.entries()) {
        const other = theirs[i] ?? {};
        const headers = () => attacker.headers(role, sample.web);
        await attack(say, endpoint, [sample, other], headers);
        // A school may only come from the sign-in.
        for (const name of ["schoolId", "school_id"]) {
          const named = { [name]: victim.schoolId };
          for (const extra of [
            { ...sample, query: { ...sample.query, ...named } },
            ...(sample.body ? [{ ...sample, body: { ...sample.body, ...named } }] : []),
          ]) {
            const answer = await send(app, endpoint, extra, await headers());
            if (answer.statusCode !== 400) say(`accepts a ${name} (${answer.statusCode})`);
          }
        }
        real.push(() => works(say, endpoint, samples, i, role));
      }
    const after = JSON.stringify(await schoolDigest(victim.schoolId));
    if (after !== before) say("changes records of another school");
    before = after;
  }
  // Each of these uses schools of its own, so several can run at once.
  const workers = Array.from({ length: 6 }, async () => {
    for (let task = real.shift(); task; task = real.shift()) await task();
  });
  await Promise.all(workers);
  if (JSON.stringify(await schoolDigest(victim.schoolId)) !== before)
    problems.push("A real request changed records of another school");
  for (const key of [...Object.keys(requests), ...publicAddresses])
    if (!seen.has(key)) problems.push(`${key}: is listed but no longer exists`);
  if (jobs.slice(added).some((job) => job.schoolId === victim.schoolId))
    problems.push("A job was added for another school");
  if (JSON.stringify(await schoolDigest(attacker.schoolId)) !== untouched)
    problems.push("A refused request changed something");
  return {
    problems: problems.sort(),
    checked: seen.size,
    traces: [...traces, ...(await attacker.traces())],
  };
}
