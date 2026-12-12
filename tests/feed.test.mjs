import { test } from "node:test"
import assert from "node:assert/strict"
import { Source } from "../src/feed.ts"

function setup(t) {
  let time = 1770000000000
  t.mock.method(Date, "now", () => time)
  const stats = { reads: 0, changes: 0, writes: 0, until: 0 }
  const options = {
    active: () => true, interval: 120000, force: false,
    changed: () => { stats.changes++ },
    commit: () => { stats.writes++ },
    throttled: until => { stats.until = until },
    read: async () => ++stats.reads,
  }
  return { advance: ms => { time += ms }, options, stats }
}

test("two windows share one pending request and manual refresh respects the 15-second floor", async t => {
  const { options, advance, stats } = setup(t)
  const feed = new Source()
  const first = feed.refresh(options)
  assert.equal(first, feed.refresh(options))
  assert.equal(feed.state().busy, true)
  await first
  assert.deepEqual(stats, { reads: 1, changes: 1, writes: 1, until: 0 })
  advance(14999)
  await feed.refresh({ ...options, force: true })
  assert.equal(feed.value, 1)
  advance(1)
  await feed.refresh({ ...options, force: true })
  assert.equal(feed.value, 2)
  assert.equal(feed.state().busy, false)
})

test("recent cache survives a reload, a new completion accelerates the next read, idle refresh waits", async t => {
  const { options, advance, stats } = setup(t)
  const feed = new Source({ value: 8, at: Date.now() }, 0, 120000)
  await feed.refresh(options)
  assert.equal(stats.reads, 0)
  advance(29000)
  const latestCall = Date.now()
  await feed.refresh({ ...options, latestCall })
  assert.equal(stats.reads, 0)
  advance(1000)
  await feed.refresh({ ...options, latestCall })
  assert.equal(stats.reads, 1)
  advance(119999)
  await feed.refresh({ ...options, latestCall })
  assert.equal(stats.reads, 1)
  advance(1)
  await feed.refresh(options)
  assert.equal(stats.reads, 2)
})

test("rate limiting preserves charge history across reload and does not block the balance", async t => {
  const { options, advance, stats } = setup(t)
  const previous = { value: 42, at: Date.now() - 180000 }
  const feed = new Source(previous)
  await feed.refresh({ ...options, read: async () => { throw { status: 429, retryAfter: 220000 } } })
  assert.equal(feed.state().error, "limit")
  assert.equal(stats.until, Date.now() + 220000)
  const restored = new Source(previous, stats.until)
  advance(219999)
  await restored.refresh({ ...options, force: true })
  assert.equal(restored.value, 42)
  assert.equal(restored.state().at, previous.at)
  const independent = new Source()
  await independent.refresh(options)
  assert.equal(independent.value, 1)
  advance(1)
  await restored.refresh(options)
  assert.equal(restored.value, 2)
  assert.equal(restored.state().retry, null)
  assert.equal(restored.state().error, "none")
})

test("disposed windows cannot overwrite credentials or notify after a late result", async t => {
  const { options, stats } = setup(t)
  const feed = new Source()
  let active = true
  const work = feed.refresh({ ...options, active: () => active })
  active = false
  await work
  assert.equal(feed.value, undefined)
  assert.equal(stats.changes + stats.writes, 0)
})

test("network failure and disk errors are distinguished from a real zero", async t => {
  const { options, advance } = setup(t)
  const feed = new Source()
  await feed.refresh({ ...options, read: async () => { throw { status: 401 } } })
  assert.equal(feed.state().error, "auth")
  advance(30000)
  await feed.refresh({ ...options, read: async () => 0, commit() { throw new Error("disk full") } })
  assert.equal(feed.value, 0)
  assert.equal(feed.state().error, "local")
})
