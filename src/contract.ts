import { Ipc } from "@opencode/plugin/gui"
import { Schema } from "effect"

const number = Schema.Number
const nullable = Schema.NullOr(number)
const Total = Schema.Struct({
  cny: number,
  usd: number,
  ledgerCalls: number,
  unknown: number,
  calls: number,
})
const Entry = Schema.Struct({
  id: Schema.String,
  model: Schema.String,
  time: number,
  input: number,
  output: number,
  read: number,
  write: number,
  compact: Schema.Boolean,
  cny: nullable,
  usd: nullable,
})
const Scope = Schema.Struct({
  session: Schema.String,
  projectID: Schema.String,
  root: Schema.String,
  provider: Schema.String,
})
const feed = Schema.Struct({
  at: nullable,
  retry: nullable,
  busy: Schema.Boolean,
  error: Schema.Literals(["none", "network", "limit", "auth", "format", "local"]),
})
const Snapshot = Schema.Struct({
  project: Total,
  session: Total,
  today: Total,
  daily: Schema.Array(Schema.Struct({ date: number, total: Total })),
  latest: Schema.NullOr(Entry),
  local: Schema.Boolean,
  provider: Schema.String,
  wallet: nullable,
  keySpent: nullable,
  keyRemaining: nullable,
  keyLimit: nullable,
  account: Schema.Literals(["key", "manual", "unavailable"]),
  bound: Schema.Boolean,
  enabled: Schema.Boolean,
  usage: feed,
  charges: feed,
  walletStatus: feed,
  budget: nullable,
  compact: Schema.Boolean,
  rows: Schema.Array(Entry),
  count: number,
  page: number,
})
export type Snapshot = typeof Snapshot.Type
export type Feed = typeof feed.Type
export type Scope = typeof Scope.Type
export type Entry = typeof Entry.Type
export type Total = typeof Total.Type

export const Meter = Ipc.define({
  id: "sansanye-quota-bar.v2.1",
  events: { updated: Schema.Boolean },
  methods: {
    snapshot: {
      input: Schema.Struct({
        scope: Scope, refresh: Schema.Boolean,
        filter: Schema.Literals(["project", "session", "unknown"]),
        day: nullable,
        byCost: Schema.Boolean,
        page: number,
      }),
      output: Snapshot,
    },
    budget: { input: Schema.Struct({ scope: Scope, value: nullable }), output: Schema.Boolean },
    compact: { input: Schema.Boolean, output: Schema.Boolean },
    connect: {
      input: Schema.Struct({ user: Schema.String, token: Schema.String, provider: Schema.String }),
      output: Schema.Literals(["ready", "denied", "network", "storage", "canceled"]),
    },
    disconnect: { output: Schema.Boolean },
  },
})
