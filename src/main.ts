import { createHash } from "node:crypto"
import { homedir } from "node:os"
import { join } from "node:path"
import { safeStorage } from "electron"
import { Schema } from "effect"
import type { Plugin } from "@opencode/plugin/gui"
import { ApiError, resolveProvider, readKeyUsage, readLogs, readWallet } from "./api-foo"
import { Meter, type Snapshot } from "./contract"
import { Source } from "./feed"
import { budgetScope, report } from "./report"
import { readCalls, reconcile, type Call, type Log } from "./usage"

const fingerprint = (value: string) => createHash("sha256").update(value).digest("hex")
const nullable = Schema.NullOr(Schema.Number)
const LedgerSchema = Schema.Record(Schema.String, Schema.Struct({ id: Schema.String, cny: Schema.Number }))
const Credentials = Schema.NullOr(Schema.Struct({
  user: Schema.String, encrypted: Schema.String, binding: Schema.optional(Schema.String),
}))
const Wallet = Schema.Struct({ balance: Schema.Number, spent: nullable })
const Saved = Schema.Struct({
  usage: Schema.NullOr(Schema.Struct({
    at: Schema.Number,
    value: Schema.Struct({ spent: Schema.Number, remaining: nullable, limit: nullable, wallet: Schema.NullOr(Wallet) }),
  })),
  usageRetry: Schema.Number,
  chargesRetry: Schema.Number,
  chargesAt: nullable,
})
const OldCache = Schema.NullOr(Schema.Struct({
  fingerprint: Schema.String, spent: Schema.Number, remaining: nullable, limit: nullable, at: Schema.Number,
}))
const empty = new Source<never>().state()
const refreshInterval = 120_000
type Usage = Awaited<ReturnType<typeof readKeyUsage>>
type Balance = Awaited<ReturnType<typeof readWallet>>

export const main: Plugin.MainSetup = ctx => {
  const ledger = ctx.storage.store("billing-entries", { schema: LedgerSchema, initial: {} })
  const credentials = ctx.storage.store("wallet-connection", { schema: Credentials, initial: null })
  const previous = ctx.storage.store("latest-billing", { schema: OldCache, initial: null }).value
  const oldHold = ctx.storage.store("billing-retry", {
    schema: Schema.NullOr(Schema.Struct({ fingerprint: Schema.String, until: Schema.Number })), initial: null,
  }).value
  const budgets = ctx.storage.store("budgets", { schema: Schema.Record(Schema.String, Schema.Number), initial: {} })
  const compact = ctx.storage.store("compact", { schema: Schema.Boolean, initial: false })
  const database = process.env.OPENCODE_DATABASE ||
    join(process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "opencode", "opencode.db")
  let disposed = false
  let walletGeneration = 0
  let wallet = new Source<Balance>()
  let callsRequest: Promise<Call[]> | undefined
  let savedCalls: Call[] = []
  const active = () => !disposed
  const changed = () => { if (!disposed) ipc.emit("updated", true) }
  ctx.onCleanup(() => { disposed = true; walletGeneration++ })

  function account(id: string) {
    const old = previous?.fingerprint === id ? previous : null
    const hold = oldHold?.fingerprint === id ? oldHold.until : 0
    const saved = ctx.storage.store("billing-v2-" + id, {
      schema: Saved,
      initial: {
        usage: old ? { at: old.at, value: { spent: old.spent, remaining: old.remaining, limit: old.limit, wallet: null } } : null,
        usageRetry: hold, chargesRetry: hold, chargesAt: null,
      },
    })
    const usage = new Source<Usage>(saved.value.usage ?? undefined, saved.value.usageRetry, refreshInterval)
    const charges = new Source<Log[]>(undefined, saved.value.chargesRetry)
    charges.at = saved.value.chargesAt
    function merge(rows: Call[], provider: string, logs = charges.value) {
      const old = ledger.value
      if (!logs) return old
      const next = reconcile(rows.filter(call => call.provider === provider), logs, old)
      if (next !== old) ledger.set(next)
      return next
    }
    function sync(key: string, force: boolean, provider: string) {
      const latestCall = savedCalls.find(call => call.provider === provider)?.time
      usage.refresh({
        active, force, changed, interval: refreshInterval, latestCall,
        read: () => readKeyUsage(key),
        commit(value, at) { saved.set({ ...saved.value, usage: { value, at }, usageRetry: 0 }) },
        throttled(until) { saved.set({ ...saved.value, usageRetry: until }) },
      })
      charges.refresh({
        active, force, changed, interval: refreshInterval, latestCall,
        read: () => readLogs(key),
        commit(logs, at) {
          merge(savedCalls, provider, logs)
          saved.set({ ...saved.value, chargesAt: at, chargesRetry: 0 })
        },
        throttled(until) { saved.set({ ...saved.value, chargesRetry: until }) },
      })
    }
    return { usage, charges, sync, merge }
  }

  const accounts = new Map<string, ReturnType<typeof account>>()
  function localCalls() {
    if (!callsRequest) {
      callsRequest = readCalls(database).then(rows => {
        savedCalls = rows
        return rows
      }).finally(() => { callsRequest = undefined })
    }
    return callsRequest
  }

  function syncWallet(force: boolean, provider: string) {
    const connection = credentials.value
    if (!connection) return
    const version = walletGeneration
    wallet.refresh({
      force, changed, interval: refreshInterval,
      latestCall: savedCalls.find(call => call.provider === provider)?.time,
      active: () => active() && version === walletGeneration,
      read: () => readWallet(connection.user, safeStorage.decryptString(Buffer.from(connection.encrypted, "base64"))),
      commit() {},
      throttled() {},
    })
  }

  const ipc = ctx.provide(Meter, {
    async snapshot({ scope, refresh, filter, page, day, byCost }, caller): Promise<Snapshot> {
      const [local, config] = await Promise.allSettled([localCalls(), resolveProvider(scope.provider)])
      if (disposed || caller.signal.aborted) throw new Error("Closed")
      const calls = local.status === "fulfilled" ? local.value : savedCalls
      const { provider, key, providers } = config.status === "fulfilled"
        ? config.value : { provider: scope.provider, key: undefined, providers: new Set(["api-foo"]) }
      const id = key ? fingerprint(key) : ""
      let bucket = accounts.get(id)
      if (key) {
        if (!bucket) {
          bucket = account(id)
          accounts.set(id, bucket)
        }
        bucket.sync(key, refresh, provider)
      }
      const usage = bucket?.usage.value
      const accountWallet = usage?.wallet
      const bound = credentials.value
      const manual = !!bound && !!key && (bound.binding ? bound.binding === id : providers.size === 1 && previous?.fingerprint === id)
      if (manual && !accountWallet && (refresh || !bucket?.usage.pending)) syncWallet(refresh, provider)
      const manualWallet = manual ? wallet.value : undefined
      const next = bucket?.merge(calls, provider) ?? ledger.value
      return {
        ...report(calls, scope, next, providers, filter, page, new Date(), day, byCost),
        local: local.status === "fulfilled",
        provider,
        enabled: !!key,
        bound: !!bound,
        wallet: accountWallet?.balance ?? manualWallet?.balance ?? null,
        account: accountWallet ? "key" : manual ? "manual" : "unavailable",
        walletStatus: accountWallet ? bucket!.usage.state() : manual ? wallet.state() : empty,
        usage: bucket?.usage.state() ?? empty,
        charges: bucket?.charges.state() ?? empty,
        keySpent: usage?.spent ?? null,
        keyRemaining: usage?.remaining ?? null,
        keyLimit: usage?.limit ?? null,
        budget: budgets.value[fingerprint(budgetScope(scope))] ?? null,
        compact: compact.value,
      }
    },
    budget({ scope, value }) {
      if (value !== null && (!Number.isFinite(value) || value <= 0 || value >= 1e9 || Number(value.toFixed(2)) !== value)) return false
      const id = fingerprint(budgetScope(scope))
      budgets.update(draft => {
        if (value === null) delete draft[id]
        else draft[id] = value
      })
      changed()
      return true
    },
    compact(value) {
      compact.set(value)
      changed()
      return true
    },
    async connect({ user, token, provider }, caller) {
      if (!/^[1-9]\d{0,14}$/.test(user) || !/^[A-Za-z\d._~+/=-]{12,300}$/.test(token)) return "denied"
      const version = ++walletGeneration
      let value, binding
      try {
        const config = await resolveProvider(provider)
        if (!config.key) return "denied"
        binding = fingerprint(config.key)
        value = await readWallet(user, token)
      } catch (cause) {
        return cause instanceof ApiError && [401, 403].includes(cause.status) ? "denied" : "network"
      }
      if (version !== walletGeneration || disposed || caller.signal.aborted) return "canceled"
      try {
        if (!safeStorage.isEncryptionAvailable()) return "storage"
        credentials.set({ user, encrypted: safeStorage.encryptString(token).toString("base64"), binding })
      } catch {
        return "storage"
      }
      wallet = new Source({ value, at: Date.now() }, 0, refreshInterval)
      changed()
      return "ready"
    },
    disconnect() {
      walletGeneration++
      credentials.set(null)
      wallet = new Source<Balance>()
      changed()
      return true
    },
  })
  ctx.log.write("info", "SansanYe quota bar v2.1 ready")
}
