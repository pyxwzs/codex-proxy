import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import { createApp, startServer } from "../server/index.js";

test("API key protects requests before JSON parsing and model discovery", async t => {
  const previous = process.env.CODEX_PROXY_API_KEY;
  t.after(() => {
    if (previous === undefined) delete process.env.CODEX_PROXY_API_KEY;
    else process.env.CODEX_PROXY_API_KEY = previous;
  });
  delete process.env.CODEX_PROXY_API_KEY;
  await assert.rejects(startServer({host: "0.0.0.0", port: 0}), /CODEX_PROXY_API_KEY/);

  async function listen() {
    const server = createApp().listen(0, "127.0.0.1");
    t.after(() => { server.close(); });
    await once(server, "listening");
    const addr = server.address();
    assert.ok(addr && typeof addr === "object");
    return "http://127.0.0.1:" + addr.port;
  }
  assert.equal((await fetch(await listen() + "/health")).status, 200);
  process.env.CODEX_PROXY_API_KEY = "test-secret";
  const url = await listen();
  for (const path of ["/models", "/v1/models", "/health", "/healthz/deep", "/metrics"]) {
    const response = await fetch(url + path);
    assert.equal(response.status, 401);
    assert.equal(response.headers.get("www-authenticate"), "Bearer");
  }
  for (const path of ["/v1/chat/completions", "/v1/responses"]) {
    const response = await fetch(url + path, {
      method: "POST", body: "{", headers: { authorization: "Bearer wrong", "content-type": "application/json" },
    });
    assert.equal(response.status, 401);
    assert.equal((await response.json() as {error: {code: string}}).error.code, "invalid_api_key");
  }
  assert.equal((await fetch(url + "/health", {headers: {authorization: "Bearer test-secret"}})).status, 200);
});
