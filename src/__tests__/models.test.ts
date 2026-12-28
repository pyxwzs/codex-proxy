import { ModelCatalog, readModels } from "../server/catalog.js";
import assert from "node:assert/strict";
import test from "node:test";
import { canonicalModelLabel, resolveModel } from "../adapter/openai-to-codex.js";
import { incCounter, observeHistogram, renderMetrics, resetMetrics } from "../server/metrics.js";

test("resolveModel falls back to default", () => {
  assert.equal(resolveModel(null), process.env.CODEX_PROXY_DEFAULT_MODEL || "gpt-6.3-astra");
  assert.equal(resolveModel("gpt-5.4"), "gpt-5.4");
});

test("canonicalModelLabel bounds metric cardinality", () => {
  assert.equal(canonicalModelLabel("codex-proxy/" + resolveModel()), resolveModel());
  assert.equal(canonicalModelLabel("unknown-model"), "other");
});

test("metrics render counters and summaries", () => {
  resetMetrics();
  incCounter("codex_proxy_requests_total", { endpoint: "chat", model: "gpt-6.3-astra" });
  observeHistogram("codex_proxy_turn_duration_ms", 42, { model: "gpt-6.3-astra" });
  const rendered = renderMetrics();
  assert.match(rendered, /codex_proxy_requests_total\{endpoint="chat",model="gpt-6\.3-astra"\} 1/);
  assert.match(rendered, /codex_proxy_turn_duration_ms\{model="gpt-6\.3-astra"\}_sum 42/);
});


test("model discovery handles pagination, duplicates and hidden models", async () => {
  let killed = false;
  const ids = await readModels({
    start: async () => ({} as Awaited<ReturnType<import("../subprocess/manager.js").CodexSubprocess["start"]>>),
    listModels: async cursor => cursor
      ? { data: [{ id: "a" }, { id: "b", hidden: true }, { id: "c" }] }
      : { data: [{ id: "alias", model: "a" }], nextCursor: "next" },
    kill: () => { killed = true; },
  });
  assert.deepEqual(ids, ["a", "c"]);
  assert.ok(killed);
});

test("catalog coalesces requests, retries after failure and preserves stale data", async () => {
  let now = 0, calls = 0;
  const cache = new ModelCatalog(async () => {
    if (++calls === 1) throw new Error("offline");
    return calls === 2 ? ["new"] : [];
  }, () => now);
  assert.deepEqual(await cache.get(), [resolveModel()]);
  now = 15000;
  await Promise.all([cache.get(), cache.get()]);
  assert.deepEqual(await cache.get(), ["new"]);
  assert.equal(calls, 2);
  now += 300000;
  assert.deepEqual(await cache.get(), ["new"]);
  assert.equal(calls, 3);
});
