import { createServer } from "node:http";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { apiRouter } from "../routes/index.js";

const ENV_KEYS = ["VUGEN_PROJECTS", "VUGEN_DEFAULT_PROJECT", "VUGEN_SCRIPT_LIBRARY", "LR_WEB_SCRIPT_ROOTS"];
const savedEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
const appCwd = process.cwd();

let server;
let base;
let work; // folder kerja sementara: projects.json ditulis di sini, bukan di folder aplikasi
let lib; // root project contoh: <lib>/MCM/BP_Login/Action.c

const asAdmin = { cookie: "lr-web-profile=admin" };
const json = (method, body, headers = {}) => ({
  method, headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body),
});

beforeAll(async () => {
  work = await mkdtemp(path.join(tmpdir(), "lr-web-projects-"));
  lib = path.join(work, "scripts");
  await mkdir(path.join(lib, "MCM", "BP_Login"), { recursive: true });
  await mkdir(path.join(lib, "MCM", "notes"), { recursive: true });
  await writeFile(path.join(lib, "MCM", "BP_Login", "Action.c"), "Action() { return 0; }\n");
  process.chdir(work);
  server = createServer((req, res) => apiRouter(req, res));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

afterEach(async () => {
  for (const key of ENV_KEYS) delete process.env[key];
  await rm(path.join(work, "projects.json"), { force: true });
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  process.chdir(appCwd);
  for (const [key, value] of Object.entries(savedEnv)) if (value !== undefined) process.env[key] = value;
  await rm(work, { recursive: true, force: true });
});

describe("GET /api/projects", () => {
  it("membaca VUGEN_PROJECTS dan VUGEN_DEFAULT_PROJECT dari env", async () => {
    process.env.VUGEN_PROJECTS = "kopra=C:/document/script; mcm = D:/scripts/mcm";
    process.env.VUGEN_DEFAULT_PROJECT = "mcm";
    const res = await fetch(`${base}/api/projects`);
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      projects: [{ name: "kopra", root: "C:/document/script" }, { name: "mcm", root: "D:/scripts/mcm" }],
      defaultProject: "mcm",
      source: "env",
    });
  });

  it("default jatuh ke project pertama bila VUGEN_DEFAULT_PROJECT tidak ada di daftar", async () => {
    process.env.VUGEN_PROJECTS = "kopra=C:/document/script";
    process.env.VUGEN_DEFAULT_PROJECT = "tidak-ada";
    await expect((await fetch(`${base}/api/projects`)).json()).resolves.toMatchObject({ defaultProject: "kopra" });
  });

  it("VUGEN_SCRIPT_LIBRARY lama tetap jalan sebagai project 'default'", async () => {
    process.env.VUGEN_SCRIPT_LIBRARY = lib;
    await expect((await fetch(`${base}/api/projects`)).json()).resolves.toEqual({
      projects: [{ name: "default", root: lib }], defaultProject: "default", source: "env",
    });
  });

  it("tanpa konfigurasi: daftar kosong", async () => {
    await expect((await fetch(`${base}/api/projects`)).json()).resolves.toEqual({
      projects: [], defaultProject: null, source: "none",
    });
  });
});

describe("PUT/DELETE /api/projects", () => {
  it("hanya admin", async () => {
    const res = await fetch(`${base}/api/projects`, json("PUT", { projects: [] }));
    expect(res.status).toBe(403);
  });

  it("menyimpan ke projects.json, menggantikan env, lalu reset kembali ke env", async () => {
    process.env.VUGEN_PROJECTS = `lama=${work}`; // root env = allowlist; lib ada di dalamnya
    const put = await fetch(`${base}/api/projects`, json("PUT", { projects: [{ name: "Kopra", root: lib }], defaultProject: "kopra" }, asAdmin));
    expect(put.status).toBe(200);
    await expect(put.json()).resolves.toEqual({ projects: [{ name: "kopra", root: lib }], defaultProject: "kopra", source: "file" });
    await expect((await fetch(`${base}/api/projects`)).json()).resolves.toMatchObject({ source: "file" });

    const reset = await fetch(`${base}/api/projects`, { method: "DELETE", headers: asAdmin });
    await expect(reset.json()).resolves.toMatchObject({ source: "env", projects: [{ name: "lama" }] });
  });

  it.each([
    ["folder tidak ada", [{ name: "kopra", root: path.join(tmpdir(), "lr-web-tidak-ada-xyz") }], 400, /not found/],
    ["path relatif", [{ name: "kopra", root: "scripts" }], 400, /absolute/],
    ["nama tidak valid", [{ name: "K O", root: "/" }], 400, /Project name/],
    ["nama ganda", [{ name: "a1", root: tmpdir() }, { name: "a1", root: tmpdir() }], 400, /twice/],
    ["folder aplikasi", [{ name: "app", root: appCwd }], 403, /application folder/],
  ])("menolak %s", async (_label, projects, status, message) => {
    const res = await fetch(`${base}/api/projects`, json("PUT", { projects }, asAdmin));
    expect(res.status).toBe(status);
    expect((await res.json()).error).toMatch(message);
  });

  it("admin tidak bisa menambah root di luar LR_WEB_SCRIPT_ROOTS", async () => {
    process.env.LR_WEB_SCRIPT_ROOTS = path.join(lib, "MCM");
    const res = await fetch(`${base}/api/projects`, json("PUT", { projects: [{ name: "kopra", root: lib }] }, asAdmin));
    expect(res.status).toBe(403);
    const ok = await fetch(`${base}/api/projects`, json("PUT", { projects: [{ name: "mcm", root: path.join(lib, "MCM") }] }, asAdmin));
    expect(ok.status).toBe(200);
  });
});

describe("GET /api/library per project", () => {
  it("memakai project default, atau project yang diminta", async () => {
    process.env.VUGEN_PROJECTS = `kopra=${lib};lain=${path.join(work, "tidak-ada")}`;
    const channels = await fetch(`${base}/api/library`);
    await expect(channels.json()).resolves.toEqual({ project: "kopra", root: lib, channels: ["MCM"] });

    const scripts = await fetch(`${base}/api/library?project=kopra&channel=MCM`);
    await expect(scripts.json()).resolves.toEqual({
      project: "kopra", channel: "MCM", scripts: [{ name: "BP_Login", path: path.join(lib, "MCM", "BP_Login") }],
    });

    expect((await fetch(`${base}/api/library?project=lain`)).status).toBe(500);
    expect((await fetch(`${base}/api/library?project=nope`)).status).toBe(404);
  });

  it("menolak channel yang keluar dari root project", async () => {
    process.env.VUGEN_PROJECTS = `kopra=${path.join(lib, "MCM")}`;
    for (const channel of ["..", "../MCM", "a/b", "a\\b"]) {
      const res = await fetch(`${base}/api/library?channel=${encodeURIComponent(channel)}`);
      expect(res.status, channel).toBe(400);
    }
  });

  it("tanpa project: 503 dengan petunjuk untuk admin", async () => {
    const res = await fetch(`${base}/api/library`);
    expect(res.status).toBe(503);
    expect((await res.json()).error).toMatch(/admin/);
  });
});
