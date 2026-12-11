import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer } from "node:http";

import { HttpClient } from "../runtime/http-client.js";

let server;
let base;

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === "/login-secure") {
      res.writeHead(302, { Location: "/main", "Set-Cookie": "JSESSIONID=abc; Path=/; Secure; HttpOnly" });
      return res.end();
    }
    if (req.url === "/login") {
      res.writeHead(302, { Location: "/main", "Set-Cookie": "JSESSIONID=abc; Domain=.bank.example; Path=/; HttpOnly" });
      return res.end();
    }
    res.writeHead(req.headers.cookie?.includes("JSESSIONID=abc") ? 200 : 440);
    res.end();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

afterAll(() => new Promise((resolve) => server.close(resolve)));

describe("http-client Set-Cookie", () => {
  it("Set-Cookie dengan Domain tidak cocok host tetap tersimpan (host-only) dan terkirim ke request berikutnya", async () => {
    const logs = [];
    const client = new HttpClient({ timeoutMs: 5000, debugCallback: (level, msg) => logs.push([level, msg]) });
    const login = await client.doRequest({ method: "GET", url: `${base}/login`, followRedirects: false });
    expect(login.status).toBe(302);
    const main = await client.doRequest({ method: "GET", url: `${base}/main`, followRedirects: true });
    expect(main.status).toBe(200);
    expect(logs.some(([level]) => level === "warn")).toBe(true);
    await client.close();
  });

  it("cookie Secure dari server http tetap terkirim (seperti VuGen)", async () => {
    const client = new HttpClient({ timeoutMs: 5000 });
    await client.doRequest({ method: "GET", url: `${base}/login-secure`, followRedirects: false });
    const main = await client.doRequest({ method: "GET", url: `${base}/main`, followRedirects: true });
    expect(main.status).toBe(200);
    await client.close();
  });

  it("depth 0: respons 302 dikembalikan apa adanya, depth 10 mengikuti redirect", async () => {
    const client = new HttpClient({ timeoutMs: 5000 });
    const raw = await client.doRequest({ method: "GET", url: `${base}/login`, followRedirects: true, maxRedirects: 0 });
    expect(raw.status).toBe(302);
    const followed = await client.doRequest({ method: "GET", url: `${base}/login`, followRedirects: true, maxRedirects: 10 });
    expect(followed.status).toBe(200);
    expect(followed.redirectChain[0].requestCookie).toBeDefined();
    await client.close();
  });
});
