import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ApiError, readBilling, readKeyUsage, readLogs, readWallet, resolveProvider } from "../src/api-foo.ts"

const modelKey = "test-fixture"
const rate = { success: true, data: { quota_display_type: "CNY", quota_per_unit: 500000, usd_exchange_rate: 1 } }
const limits = { total_used: 125000, total_available: -125000, total_granted: 0, unlimited_quota: true }
const usage = data => Response.json({ code: true, data })
const response = data => Response.json({ success: true, data })
const log = {
  type: 2, id: 1, user_id: 45, token_id: 12, model_name: "model", quota: 25000,
  created_at: 1730000000, prompt_tokens: 140, completion_tokens: 20, request_id: "fixture-01",
  other: JSON.stringify({ cache_tokens: 700, cache_creation_tokens: 80 }),
}
const status = expected => error => error instanceof ApiError && error.status === expected

function network(t, handle) {
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(new URL(url).origin, "https://api.foo")
    assert.equal(options.method, "GET")
    assert.equal(options.redirect, "error")
    assert.equal(options.headers.Accept, "application/json")
    return handle(new URL(url).pathname, options.headers)
  })
}

test("both requests share a single unit lookup and use read-only, fixed-origin endpoints", async t => {
  let rates = 0
  network(t, (path, headers) => {
    if (path === "/api/status") {
      rates++
      assert.equal(headers.Authorization, undefined)
      return Response.json(rate)
    }
    assert.equal(headers.Authorization, "Bearer " + modelKey)
    if (path === "/api/usage/token/") return usage(limits)
    assert.equal(path, "/api/log/token")
    return response([log])
  })
  const result = await readBilling(modelKey)
  assert.equal(rates, 1)
  assert.equal(result.spent, .25)
  assert.equal(result.remaining, null)
  assert.equal(result.limit, null)
  assert.equal(result.logs.length, 1)
  assert.equal(result.logs[0].cny.toFixed(4), "0.0500")
})

test("wallet balance and quota cap are independent, including zero and uncapped keys", async t => {
  let data = limits
  network(t, () => usage(data))
  assert.equal((await readKeyUsage(modelKey)).wallet, null)
  data = { ...limits, user_quota: { total_available: 0, total_used: 250000 } }
  const emptyWallet = await readKeyUsage(modelKey)
  assert.deepEqual(emptyWallet.wallet, { balance: 0, spent: .5 })
  assert.equal(emptyWallet.remaining, null)
  data = { ...data, unlimited_quota: false, total_available: 375000, total_granted: 500000 }
  assert.deepEqual(await readKeyUsage(modelKey), { spent: .25, remaining: .75, limit: 1, wallet: { balance: 0, spent: .5 } })
  data = { ...data, total_used: -10 }
  await assert.rejects(readKeyUsage(modelKey), status(502))
})

test("moving log indices cannot reassign charges and mismatched scopes are rejected", async t => {
  const old = { ...log, request_id: undefined, created_at: log.created_at - 120, id: 2 }
  let rows = [log, old]
  network(t, () => response(rows))
  const first = await readLogs(modelKey)
  assert.equal(first.length, 2)
  assert.ok(first.every(row => /^api\.foo:v2:[a-f0-9]{64}$/.test(row.id)))
  rows = rows.map(row => ({ ...row, id: row.id + 50 }))
  assert.deepEqual(await readLogs(modelKey), first)
  rows = [old, { ...old, id: 3 }, log]
  assert.deepEqual(await readLogs(modelKey), [first[0]])
  rows = [log, { ...log, quota: 25001 }]
  assert.deepEqual(await readLogs(modelKey), [])
  rows = [log, { ...log, token_id: 3 }]
  await assert.rejects(readLogs(modelKey), status(502))
  rows = [log, { ...log, user_id: 50 }]
  await assert.rejects(readLogs(modelKey), status(502))
})

test("skips malformed rows, errors, and duplicate request IDs, accepts split cache charges", async t => {
  let rows = [
    null, { ...log, type: 5 }, { ...log, other: "{" }, { ...log, quota: -1000 },
    { ...log, other: { cache_tokens: "invalid" } }, log, { ...log, id: 2 },
    { ...log, request_id: "fixture-02", other: { cache_creation_tokens_5m: 1, cache_creation_tokens_1h: 3 } },
  ]
  network(t, () => response({items: rows}))
  const logs = await readLogs(modelKey)
  assert.equal(logs.length, 2)
  assert.equal(logs[0].read, 700)
  assert.equal(logs[0].write, 80)
  assert.equal(logs[1].write, 4)
  rows = [{ ...log, quota: null }]
  await assert.rejects(readLogs(modelKey), status(502))
})

test("handles Retry-After, timeout, invalid JSON, and network errors without error-body disclosure", async t => {
  let retry = "120"
  let reply = () => new Response("private error text", {status: 429, headers: {"Retry-After": retry}})
  network(t, () => reply())
  await assert.rejects(readLogs(modelKey), e => status(429)(e) && e.retryAfter === 120000 && !e.message.includes("private"))
  retry = new Date(Date.now() + 31000).toUTCString()
  await assert.rejects(readKeyUsage(modelKey), e => status(429)(e) && e.retryAfter >= 29000 && e.retryAfter <= 31000)
  reply = () => new Response("<html>")
  await assert.rejects(readKeyUsage(modelKey), status(502))
  reply = () => { throw new DOMException("timeout", "TimeoutError") }
  await assert.rejects(readKeyUsage(modelKey), status(408))
  reply = () => { throw new Error("private error text") }
  await assert.rejects(readKeyUsage(modelKey), status(0))
})

test("manual wallet validates account ownership and preserves legitimate zero balances", async t => {
  network(t, (path, headers) => {
    assert.equal(path, "/api/user/self")
    assert.equal(headers.Authorization, "Bearer fixture")
    assert.ok(headers["New-Api-User"])
    return response({id: 51, quota: 0, used_quota: 0})
  })
  assert.deepEqual(await readWallet("51", "fixture"), { balance: 0, spent: 0 })
  await assert.rejects(readWallet("52", "fixture"), status(401))
})

test("V1 and V2 configs handle JSONC, file and environment references, with exact provider selection", async t => {
  const directory = await mkdtemp(join(tmpdir(), "quota-fixture-"))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const env = { OPENCODE_CONFIG_DIR: directory, OPENCODE_CONFIG: "", QUOTA_MOCK_KEY: "sk-fixture" }
  for (const [name, value] of Object.entries(env)) {
    const saved = process.env[name]
    process.env[name] = value
    t.after(() => { if (saved === undefined) delete process.env[name]; else process.env[name] = saved })
  }
  await writeFile(join(directory, "test-key"), "sk-fake\n")
  await writeFile(join(directory, "opencode.json"), JSON.stringify({
    provider: {
      first: { options: { baseURL: "https://api.foo/v1", apiKey: "{env:QUOTA_MOCK_KEY}" } },
      invalid: { options: { baseURL: "not a URL" } },
      impostor: { options: { baseURL: "https://api.foo.example.org", apiKey: "sk-invalid" } },
    },
  }))
  const file = join(directory, "opencode.jsonc")
  await writeFile(file, `{
    // The V2 config adds a second provider.
    "model": "second/model",
    "providers": {"second":{"settings":{"baseURL":"https://cf.api.foo","apiKey":"{file:test-key}"}}},
  }`)
  assert.deepEqual(await resolveProvider(""), { provider: "second", key: "sk-fake", providers: new Set(["first", "second"]) })
  assert.equal((await resolveProvider("first")).key, "sk-fixture")
  assert.equal((await resolveProvider("impostor")).key, undefined)
  assert.equal((await resolveProvider("other")).key, undefined)
  await writeFile(file, "{}")
  assert.deepEqual((await resolveProvider("second")).providers, new Set(["first"]))
})
