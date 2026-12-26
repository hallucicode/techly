// Proves the "harmful package or action" protections in SECURITY.md, using this repo's real pnpm
// settings against a fake registry on this laptop. Nothing real is downloaded.
import { createHash } from "node:crypto";
import {
  existsSync,
  globSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { root, run } from "../src/run.ts";

const settings = readFileSync(join(root, "pnpm-workspace.yaml"), "utf8");
const tmp = mkdtempSync(join(tmpdir(), "techly-packages-"));
const marker = join(tmp, "script-ran");
const day = 24 * 60 * 60 * 1000;
let registry: Server;
let url = "";

type Fake = { manifest: Record<string, unknown>; published: string; tarball: Buffer };
const fakes = new Map<string, Fake>();

async function publish(name: string, ageInDays: number, scripts: Record<string, string> = {}) {
  const dir = join(tmp, "source", name);
  mkdirSync(join(dir, "package"), { recursive: true });
  const manifest = { name, version: "1.0.0", scripts };
  writeFileSync(join(dir, "package", "package.json"), JSON.stringify(manifest));
  const file = join(dir, "package.tgz");
  const packed = await run("tar", ["-czf", file, "-C", dir, "package"]);
  if (!packed.ok) throw new Error(packed.output);
  const published = new Date(Date.now() - ageInDays * day).toISOString();
  fakes.set(name, { manifest, published, tarball: readFileSync(file) });
}

beforeAll(async () => {
  await publish("with-script", 30, { postinstall: `touch '${marker}'` });
  await publish("too-new", 1);
  await publish("old-enough", 30);
  registry = createServer((request, response) => {
    const [name = "", file] = (request.url ?? "").slice(1).split("/");
    const fake = fakes.get(name);
    if (!fake) {
      response.writeHead(404).end();
      return;
    }
    if (file) {
      response.end(fake.tarball);
      return;
    }
    const integrity = `sha512-${createHash("sha512").update(fake.tarball).digest("base64")}`;
    const dist = { tarball: `${url}/${name}/package.tgz`, integrity };
    response.setHeader("content-type", "application/json").end(
      JSON.stringify({
        name,
        "dist-tags": { latest: "1.0.0" },
        versions: { "1.0.0": { ...fake.manifest, dist, hasInstallScript: name === "with-script" } },
        time: { created: fake.published, modified: fake.published, "1.0.0": fake.published },
      }),
    );
  });
  await new Promise<void>((resolve) => registry.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${(registry.address() as AddressInfo).port}`;
});

afterAll(() => {
  registry.close();
  rmSync(tmp, { recursive: true, force: true });
});

let project = 0;

/** Installs into a temporary project with its own home and store, so nothing outside it changes. */
async function install(name: string, yaml = settings) {
  rmSync(marker, { force: true });
  const dir = join(tmp, `project-${project++}`);
  mkdirSync(dir);
  writeFileSync(join(dir, "pnpm-workspace.yaml"), yaml);
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ name: "fake", private: true, dependencies: { [name]: "1.0.0" } }),
  );
  const home = join(dir, "home");
  const result = await run(
    "pnpm",
    ["install", `--registry=${url}`, `--store-dir=${join(dir, "store")}`],
    { cwd: dir, env: { HOME: home, XDG_CACHE_HOME: join(home, "cache"), CI: "" } },
  );
  return { ...result, installed: existsSync(join(dir, "node_modules", name)) };
}

function change(from: string, to: string) {
  expect(settings).toContain(from);
  return settings.replace(from, to);
}

describe("installing a package", () => {
  test("an ordinary package installs", async () => {
    const result = await install("old-enough");
    expect(result, result.output).toMatchObject({ ok: true, installed: true });
  });

  test("an unlisted install script doesn't run, and the install fails", async () => {
    const result = await install("with-script");
    expect(result.ok, result.output).toBe(false);
    expect(result.output).toContain("ERR_PNPM_IGNORED_BUILDS");
    expect(existsSync(marker)).toBe(false);
  });

  test("a listed install script does run, so the test above means something", async () => {
    const listed = change("allowBuilds:\n", "allowBuilds:\n  with-script: true\n");
    const result = await install("with-script", listed);
    expect(result.ok, result.output).toBe(true);
    expect(existsSync(marker)).toBe(true);
  });

  test("a version released yesterday is refused", async () => {
    const result = await install("too-new");
    expect(result, result.output).toMatchObject({ ok: false, installed: false });
    expect(result.output).toMatch(/minimumReleaseAge|mature/i);
  });

  test("the same version installs without the waiting period", async () => {
    const noWait = change("minimumReleaseAge: 10080", "minimumReleaseAge: 0");
    const result = await install("too-new", noWait);
    expect(result, result.output).toMatchObject({ ok: true, installed: true });
  });
});

test("running a script never installs missing packages", async () => {
  const dir = join(tmp, "not-installed");
  mkdirSync(dir);
  writeFileSync(join(dir, "pnpm-workspace.yaml"), settings);
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ scripts: { hi: "echo ran" }, dependencies: { "old-enough": "1.0.0" } }),
  );
  const result = await run("pnpm", ["run", "hi"], { cwd: dir, env: { CI: "" } });
  expect(result.ok).toBe(false);
  expect(result.output).toContain("ERR_PNPM_VERIFY_DEPS_BEFORE_RUN");
  expect(existsSync(join(dir, "node_modules"))).toBe(false);
});

test("the package protections are all on", () => {
  const on = [
    'savePrefix: ""',
    "minimumReleaseAge: 10080",
    "minimumReleaseAgeStrict: true",
    "trustPolicy: no-downgrade",
    "blockExoticSubdeps: true",
    "strictDepBuilds: true",
    "verifyDepsBeforeRun: error",
    "pmOnFail: error",
    "runtime: false",
    "engineStrict: true",
  ];
  const lines = settings.split("\n");
  expect(on.filter((line) => !lines.includes(line))).toEqual([]);
  // Settings that let one package skip a rule, such as minimumReleaseAgeExclude.
  expect(settings).not.toMatch(/exclude|dangerously/i);
});

test("no package may run its install script", () => {
  // Allowing one needs the owner's yes. Then name it here.
  const listed = /^allowBuilds:\n((?: +.+\n)+)/m.exec(settings)?.[1] ?? "";
  const allowed = listed.split("\n").filter((line) => line && !line.endsWith(": false"));
  expect(listed).toContain("fsevents");
  expect(allowed).toEqual([]);
});

test("every dependency is pinned to an exact version", () => {
  const files = ["package.json", ...globSync("{apps,packages}/*/package.json", { cwd: root })];
  expect(files.length).toBeGreaterThan(1);
  for (const file of files) {
    const manifest = JSON.parse(readFileSync(join(root, file), "utf8"));
    const { dependencies, devDependencies, optionalDependencies } = manifest;
    const all = { ...dependencies, ...devDependencies, ...optionalDependencies };
    for (const [name, version] of Object.entries(all)) {
      expect(version, `${name} in ${file}`).toMatch(/^(\d+\.\d+\.\d+\S*|workspace:\*)$/);
    }
  }
});

test("every GitHub action is pinned to an exact commit", () => {
  const files = globSync(".github/workflows/*.{yml,yaml}", { cwd: root });
  expect(files.length).toBeGreaterThan(0);
  for (const file of files) {
    const uses = readFileSync(join(root, file), "utf8").matchAll(/\buses["']?\s*:\s*(\S+)/g);
    for (const [, action] of uses) expect(action, file).toMatch(/^["']?[^.]\S*@[0-9a-f]{40}["']?$/);
  }
});
