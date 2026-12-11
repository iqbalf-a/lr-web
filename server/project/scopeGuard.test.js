import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { assertKopraScript } from "./scopeGuard.js";

async function makeScript(dirName, content) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "vugen-guard-"));
  const dir = path.join(base, dirName);
  await fs.mkdir(dir);
  await fs.writeFile(path.join(dir, "Action.c"), content);
  return { dir, files: [{ path: "Action.c", size: content.length }] };
}

describe("assertKopraScript", () => {
  it("lolos bila isi script mengandung keyword (huruf besar/kecil tak berpengaruh)", async () => {
    const { dir, files } = await makeScript("demo", 'lr_start_transaction("T01_Login_MCM");');
    await expect(assertKopraScript(dir, files)).resolves.toBeUndefined();
  });

  it("lolos bila nama folder mengandung keyword", async () => {
    const { dir, files } = await makeScript("BP000_Ecohub", "return 0;");
    await expect(assertKopraScript(dir, files)).resolves.toBeUndefined();
  });

  it("403 bila tidak ada keyword", async () => {
    const { dir, files } = await makeScript("demo", 'web_url("home", "URL=http://x", LAST);');
    await expect(assertKopraScript(dir, files)).rejects.toMatchObject({ status: 403 });
  });
});
