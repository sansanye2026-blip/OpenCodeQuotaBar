import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, join, resolve } from "node:path"
import JSON5 from "json5"
import type { Log } from "./usage"

const origin = "https://api.foo"
const hosts = new Set(["api.foo", "cf.api.foo", "dc.api.foo"])

type Fields = Record<string, unknown>

function object(value: unknown): value is Fields {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function envValue(value: unknown): string {
  if (typeof value !== "string") return ""
  return value.replace(/\{env:([A-Za-z_][A-Za-z0-9_]*)\}/g, (_, name: string) => process.env[name] ?? "").trim()
}

async function settingKey(value: string, directory: string) {
  const ref = value.match(/^\{file:([^}]+)\}$/)
  if (ref) {
    const file = ref[1].startsWith("~/") ? join(homedir(), ref[1].slice(2)) : resolve(directory, ref[1])
    value = (await readFile(file, "utf8")).trim()
  }
  return /^sk-[\w.-]+$/.test(value) ? value : undefined
}

// Resolve only global configuration. Never take credential paths from a project.
export async function resolveProvider(requested: string) {
  const base = process.env.XDG_CONFIG_HOME || join(homedir(), ".config")
  const directory = process.env.OPENCODE_CONFIG_DIR || join(base, "opencode")
  const files = process.env.OPENCODE_CONFIG
    ? [process.env.OPENCODE_CONFIG]
    : [join(directory, "opencode.json"), join(directory, "opencode.jsonc")]
  const settings = new Map<string, { url: string; key: string; directory: string }>()
  let defaultProvider = ""
  for (const file of files) {
    let config: unknown
    try {
      config = JSON5.parse(await readFile(file, "utf8"))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue
      throw new Error("OpenCode config unavailable")
    }
    if (!object(config)) continue
    if (typeof config.model === "string") defaultProvider = envValue(config.model).split("/")[0]
    for (const entries of [config.provider, config.providers]) {
      if (!object(entries)) continue
      for (const [name, entry] of Object.entries(entries)) {
        if (!object(entry)) continue
        const item = settings.get(name) ?? { url: "", key: "", directory: dirname(file) }
        for (const options of [entry.options, entry.settings]) {
          if (!object(options)) continue
          if ("baseURL" in options) item.url = envValue(options.baseURL)
          if ("apiKey" in options) {
            item.key = envValue(options.apiKey)
            item.directory = dirname(file)
          }
        }
        settings.set(name, item)
      }
    }
  }
  const providers = new Set<string>()
  for (const [name, item] of settings) {
    if (!URL.canParse(item.url)) continue
    const url = new URL(item.url)
    if (url.protocol === "https:" && hosts.has(url.hostname) && !url.port && !url.username && !url.password) {
      providers.add(name)
    }
  }

  const only = providers.size === 1 ? Array.from(providers)[0] : ""
  const provider = requested || defaultProvider || only
  const selected = providers.has(provider) ? settings.get(provider) : undefined
  const key = selected ? await settingKey(selected.key, selected.directory) : undefined
  return { provider, key, providers }
}

export class ApiError extends Error {
  readonly status: number
  readonly retryAfter: number
  constructor(status: number, retryAfter = 0) {
    super("api.foo billing request failed")
    this.status = status
    this.retryAfter = retryAfter
  }
}

function retryDelay(value: string | null) {
  if (!value) return 0
  const ms = /^\d+(\.\d+)?$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now()
  return Number.isFinite(ms) ? Math.max(0, ms) : 0
}

async function get(path: string, headers: Record<string, string> = {}): Promise<Fields> {
  const signal = AbortSignal.timeout(8000)
  try {
    const response = await fetch(origin + path, {
      method: "GET", headers: { Accept: "application/json", ...headers }, redirect: "error", signal,
    })
    if (!response.ok) throw new ApiError(response.status, retryDelay(response.headers.get("Retry-After")))
    const payload: unknown = await response.json()
    if (!object(payload)) throw new ApiError(502)
    return payload
  } catch (error) {
    if (error instanceof ApiError) throw error
    if (signal.aborted || (error as Error)?.name === "TimeoutError") throw new ApiError(408)
    throw new ApiError(error instanceof SyntaxError ? 502 : 0)
  }
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value)
}

function count(value: unknown): value is number {
  return finite(value) && Number.isSafeInteger(value) && value >= 0
}

let rate: { value: number; until: number } | undefined
let rateRequest: Promise<number> | undefined

export async function cnyPerQuota() {
  if (rate && rate.until > Date.now()) return rate.value
  if (!rateRequest) {
    rateRequest = get("/api/status").then(payload => {
      const data = payload.data
      if (payload.success !== true || !object(data) || data.quota_display_type !== "CNY" ||
          !finite(data.quota_per_unit) || data.quota_per_unit <= 0 ||
          !finite(data.usd_exchange_rate) || data.usd_exchange_rate <= 0) throw new ApiError(502)
      const value = data.usd_exchange_rate / data.quota_per_unit
      if (!finite(value) || value <= 0) throw new ApiError(502)
      rate = { value, until: Date.now() + 3_600_000 }
      return value
    }).finally(() => { rateRequest = undefined })
  }
  return rateRequest
}

export async function readKeyUsage(key: string) {
  const [usage, ratio] = await Promise.all([
    get("/api/usage/token/", { Authorization: "Bearer " + key }),
    cnyPerQuota(),
  ])
  const data = usage.data
  if (usage.code !== true || !object(data) || !count(data.total_used)) throw new ApiError(502)

  // A key without a cap may return a negative total_available. Only the nested
  // user_quota is an account balance, when sharing it is enabled on the key.
  const account = data.user_quota
  const limited = data.unlimited_quota === false
  return {
    spent: data.total_used * ratio,
    remaining: limited && finite(data.total_available) ? Math.max(0, data.total_available * ratio) : null,
    limit: limited && count(data.total_granted) ? data.total_granted * ratio : null,
    wallet: object(account) && finite(account.total_available) ? {
      balance: account.total_available * ratio,
      spent: count(account.total_used) ? account.total_used * ratio : null,
    } : null,
  }
}

function decodeLog(row: Fields, ratio: number): Log | undefined {
  if (typeof row.model_name !== "string" || !row.model_name || !count(row.created_at) ||
      !count(row.prompt_tokens) || !count(row.completion_tokens) || !count(row.quota)) return
  let other = row.other || {}
  if (typeof other === "string") {
    try { other = JSON.parse(other) } catch { return }
  }
  if (!object(other)) return
  const read = other.cache_tokens ?? other.cache_read_input_tokens ?? 0
  const short = other.cache_creation_tokens_5m ?? 0
  const long = other.cache_creation_tokens_1h ?? 0
  if (!count(short) || !count(long)) return
  const write = other.cache_creation_tokens ?? other.cache_write_tokens ?? (short + long)
  if (!count(read) || !count(write)) return

  // New API rewrites row.id as the display index every time new charges arrive.
  // Older gateways sometimes omit request_id. Omit that mutable index in both cases.
  const identity = typeof row.request_id === "string" && row.request_id.trim()
    ? ["request", row.request_id]
    : ["charge", row.token_id, row.created_at, row.model_name, row.prompt_tokens,
       row.completion_tokens, read, write, row.quota, row.use_time]
  const digest = createHash("sha256").update(JSON.stringify(identity)).digest("hex")
  return {
    id: "api.foo:v2:" + digest,
    model: row.model_name,
    time: row.created_at * 1000,
    input: row.prompt_tokens,
    output: row.completion_tokens,
    read,
    write,
    cny: row.quota * ratio,
  }
}

export async function readLogs(key: string): Promise<Log[]> {
  const [bill, ratio] = await Promise.all([
    get("/api/log/token", { Authorization: "Bearer " + key }),
    cnyPerQuota(),
  ])
  const rows = object(bill.data) ? bill.data.items : bill.data
  if (bill.success !== true || !Array.isArray(rows)) throw new ApiError(502)
  const logs = new Map<string, Log>()
  const ambiguous = new Set<string>()
  let owner: unknown, token: unknown
  let charges = 0
  for (const row of rows) {
    if (!object(row) || row.type !== 2) continue
    if (owner != null && row.user_id != null && row.user_id !== owner) throw new ApiError(502)
    if (token != null && row.token_id != null && row.token_id !== token) throw new ApiError(502)
    owner ??= row.user_id
    token ??= row.token_id
    charges++
    const log = decodeLog(row, ratio)
    if (!log) continue
    const previous = logs.get(log.id)
    if (previous && (!row.request_id || JSON.stringify(log) !== JSON.stringify(previous))) {
      ambiguous.add(log.id)
    } else {
      logs.set(log.id, log)
    }
  }
  if (charges && !logs.size) throw new ApiError(502)
  for (const id of ambiguous) logs.delete(id)
  return Array.from(logs.values())
}

export async function readBilling(key: string) {
  const [usage, logs] = await Promise.all([readKeyUsage(key), readLogs(key)])
  return { spent: usage.spent, remaining: usage.remaining, limit: usage.limit, logs }
}

export async function readWallet(user: string, token: string) {
  const [profile, ratio] = await Promise.all([
    get("/api/user/self", { Authorization: "Bearer " + token, "New-Api-User": user }),
    cnyPerQuota(),
  ])
  const data = profile.data
  if (profile.success === false || (object(data) && String(data.id) !== user)) throw new ApiError(401)
  if (profile.success !== true || !object(data) || !finite(data.quota)) throw new ApiError(502)
  return {
    balance: data.quota * ratio,
    spent: count(data.used_quota) ? data.used_quota * ratio : null,
  }
}
