import { ComposerPill, Plugin, Style, type ComposerPillMenuProps } from "@opencode/plugin/gui"
import { batch, createEffect, createMemo, createSignal, For, Index, onCleanup, Show } from "solid-js"
import { Meter, type Scope, type Snapshot } from "./contract"
import { label, latest, money, stamp, syncStatus, total } from "./format"
import { main } from "./main"
import css from "./quota.css?raw"

const title = "API 额度条"
const emblems = {
  balance: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path fill="currentColor" opacity=".24" fill-rule="evenodd" d="M8 1a7 7 0 1 1 0 14A7 7 0 0 1 8 1m0 2a5 5 0 1 0 0 10A5 5 0 0 0 8 3"/><path fill="currentColor" d="M8 1a7 7 0 1 1-7 7h2a5 5 0 1 0 5-5z"/><circle cx="8" cy="8" r="2" fill="currentColor"/></svg>',
}
const shapes = {
  refresh: "M20 5v5h-5 M4 19v-5h5 M5.1 9a7.5 7.5 0 0 1 13.5-2L20 10 M4 14l1.4 3a7.5 7.5 0 0 0 13.5-2",
  overview: "M11 3a9 9 0 1 0 10 10H11V3Zm3 0v7h7a8 8 0 0 0-7-7Z",
  list: "M5 4a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v17l-3.5-2-3.5 2-3.5-2L5 21V4Zm4 4h6m-6 4h6",
  controls: "M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Zm7 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z",
  down: "m6 9 6 6 6-6",
  right: "m9 6 6 6-6 6",
  left: "m15 6-6 6 6 6",
  external: "M7 17 17 7 M7 7h10v10",
  sort: "M5 5v14m-3-3 3 3 3-3M10 6h11M10 11h8m-8 5h5",
}
function Icon(props: { name: keyof typeof shapes }) {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d={shapes[props.name]} />
  </svg>
}
// Small two-tone glyphs stay legible at the native composer's scale.
const marks = {
  folder: ["#1494fc","#5ad2ff","M2 7a4 4 0 0 1 4-4h3l3 2h6a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4Z","M2 11a3 3 0 0 1 3-3h14a3 3 0 0 1 3 3v6a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4Z"],
  chat: ["#426aff","#68bcff","M4 16c-1.4-1.6-2-3-2-5C2 6 6.5 2.6 12 2.6S22 6 22 11s-4.5 8.6-10 8.6c-1 0-2-.1-3-.4l-5.8 2.3Z","M3 15a8 8 0 0 1-1-4C2 6 6.5 2.6 12 2.6c3.4 0 6.4 1.3 8.1 3.4C12 6 7 8.5 3 15Z"],
  date: ["#ff8d32","#ffca52","M2 8a4 4 0 0 1 4-4h12a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4ZM7 2h2v4H7zm8 0h2v4h-2z","M2 10h20v8a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4Z"],
  wallet: ["#00a581","#28d9a4","M2 9q0-3 3-4l12-3q3-.4 3 3v13H2Z","M2 10a3 3 0 0 1 3-3h14a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H6a4 4 0 0 1-4-4Z"],
  key: ["#ec9950","#ffd346","M11 13a6.8 6.8 0 1 1 4 3l-2 2h-3v3H3v-4Z","M10 9a6.6 6.6 0 1 1 13.2 0A6.6 6.6 0 0 1 10 9Z"],
  clock: ["#8255ec","#bd8cfa","M2 12a10 10 0 1 1 20 0 10 10 0 0 1-20 0Z","M2.6 15.5A10 10 0 0 1 20 6c-6.5.5-13 3-17.4 9.5Z"],
}
function Mark(props: { name: keyof typeof marks }) {
  const m = marks[props.name]
  return <svg class="sq-mark" width="19" height="19" viewBox="0 0 24 24" aria-hidden="true">
    <path fill={m[0]} d={m[2]} /><path fill={m[1]} d={m[3]} />
    <Show when={props.name === "clock"}><path d="M12 6v6l3.4 2.2" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" /></Show>
    <Show when={props.name === "date"}><path fill="#fff" d="M6 13h3v3H6zm5 0h3v3h-3z" /></Show>
    <Show when={props.name === "key"}><circle cx="17.5" cy="7.4" r="2.1" fill="#fff" /></Show>
    <Show when={props.name === "wallet"}><path d="M22 12h-5a2.5 2.5 0 1 0 0 5h5" fill="#008b70"/><circle cx="17.7" cy="14.5" r="1" fill="white"/></Show>
  </svg>
}
type Filter = "project" | "session" | "unknown"
type Tab = "概览" | "明细" | "设置"
const tabs: Tab[] = ["概览", "明细", "设置"]
const tabIcons = { "概览": "overview", "明细": "list", "设置": "controls" } as const
const filterLabels = { project: "整个项目", session: "本对话", unknown: "待核对" }
const filters: Filter[] = ["project", "session", "unknown"]
const formatCount = (value: number) => value.toLocaleString("zh-CN")
const formatDate = (at: number) => {
  const day = new Date(at)
  return (day.getMonth() + 1) + "月" + day.getDate() + "日"
}

function Trend(props: { data: Snapshot; select: (date: number) => void }) {
  const [focus, setFocus] = createSignal<number>()
  const daily = () => props.data.daily
  const plot = createMemo(() => {
    const mixed = daily().some(d => d.total.usd > 0 || d.total.unknown > 0)
    const amounts = daily().map(d => mixed ? d.total.calls : d.total.cny)
    const peak = Math.max(0.000001, ...amounts)
    const sum = amounts.reduce((a, b) => a + b, 0)
    return { mixed, label: mixed ? formatCount(sum) + " 笔" : money(sum),
      bars: amounts.map(v => v ? Math.max(.12, v / peak) : 0) }
  })
  const detail = (index: number) => {
    const item = daily()[index]
    return formatDate(item.date) + " · " + item.total.calls + " 笔 · " + total(item.total, true)
  }
  return <div class="sq-trend">
    <div class="sq-label sq-flex">
      <span>{focus() != null ? formatDate(daily()[focus()!].date) + " · " + daily()[focus()!].total.calls + " 笔" :
        plot().mixed ? "近 7 天调用" : "近 7 天支出"}</span>
      <b>{focus() != null ? total(daily()[focus()!].total) : plot().label}</b>
    </div>
    <div class="sq-bars">
      <Index each={daily()}>{(day, i) =>
        <button type="button" aria-label={detail(i)} title={detail(i)} class="sq-day"
          onFocus={() => setFocus(i)} onBlur={() => setFocus(undefined)}
          onMouseEnter={() => setFocus(i)} onMouseLeave={() => setFocus(undefined)}
          on:click={() => props.select(day().date)}>
          <span class="sq-plot" style={{ "--i": i }}>
            <i classList={{ "sq-zero": !plot().bars[i] }}
              style={{ "--level": plot().bars[i] || .052 }} />
          </span>
          <span>{i === 6 ? "今" : new Date(day().date).getDate()}</span>
        </button>
      }</Index>
    </div>
  </div>
}

function Budget(props: { data: Snapshot }) {
  const left = () => (props.data.budget ?? 0) - props.data.project.cny
  const fraction = () => props.data.project.cny / (props.data.budget || 1)
  return <Show when={props.data.budget != null}>
    <div class="sq-budget" classList={{ "sq-warn": fraction() >= .85, "sq-over": fraction() >= 1 }}>
      <div class="sq-flex"><span>项目预算 {money(props.data.budget)}</span>
        <b>{left() < 0 ? "超出 " : props.data.project.unknown ? "最多剩 " : "可用 "}{money(Math.abs(left()))}</b></div>
      <div class="sq-track" role="progressbar" aria-label="项目预算使用率" aria-valuemin="0" aria-valuemax="100"
        aria-valuenow={Math.round(Math.min(1, fraction()) * 100)}>
        <i style={{ "--level": Math.min(1, Math.max(0, fraction())) }} />
      </div>
    </div>
  </Show>
}

export default Plugin.define({
  os: ["macos"],
  icons: emblems,
  main,
  setup(ctx) {
    ctx.add(Style, css)
    const bridge = ctx.main(Meter)
    const [reading, setReading] = createSignal<{ key: string; query: string; data: Snapshot }>()
    const [fault, setFault] = createSignal(false)
    const [busy, setBusy] = createSignal(false)
    const [filter, setFilter] = createSignal<Filter>("project")
    const [page, setPage] = createSignal(0)
    const [day, setDay] = createSignal<number | null>(null)
    const [byCost, setByCost] = createSignal(false)
    const [flash, setFlash] = createSignal("")
    let flashTimer: ReturnType<typeof setTimeout> | undefined
    function feedback(message: string) {
      clearTimeout(flashTimer)
      setFlash(message)
      flashTimer = setTimeout(() => setFlash(""), 2600)
    }
    const [tab, chooseTab] = createSignal<Tab>("概览")
    const [forward, setForward] = createSignal(true)
    function setTab(next: Tab) {
      batch(() => chooseTab(prev => {
        if (prev !== next) setForward(tabs.indexOf(next) > tabs.indexOf(prev))
        return next
      }))
    }
    const scope = createMemo<Scope | undefined>(() => {
      const session = ctx.sessions.current()
      if (!session?.server.builtin || !session.directory) return
      const projectID = session.project?.id ?? ""
      const root = projectID === "global" ? session.directory
        : session.listedProject?.worktree ?? session.project?.worktree ?? session.directory
      return { session: session.id, projectID, root, provider: ctx.screen.current()?.composer.model()?.providerID ?? "" }
    })
    const scopeKey = createMemo(() => JSON.stringify(scope()))
    const query = createMemo(() => JSON.stringify([filter(), page(), day(), byCost()]))
    const current = () => {
      const value = reading()
      return value && value.key === scopeKey() ? value.data : undefined
    }
    let active = true
    let load: ((force?: boolean) => void) | undefined
    let revision = 0
    let scheduled: ReturnType<typeof setTimeout> | undefined
    const notify = bridge.on("updated", () => {
      clearTimeout(scheduled)
      scheduled = setTimeout(() => load?.(), 90)
    })
    onCleanup(() => {
      active = false
      clearTimeout(scheduled)
      clearTimeout(flashTimer)
      notify()
    })
    const selectDetails = (value: Filter, date: number | null = null) => batch(() => {
      setTab("明细")
      setFilter(value)
      setDay(date)
      setByCost(false)
      setPage(0)
    })
    createEffect(() => {
      scopeKey()
      batch(() => {
        setTab("概览"); setFilter("project"); setPage(0); setFault(false)
        setDay(null); setByCost(false); setFlash("")
      })
    })
    createEffect(() => {
      const key = scopeKey()
      const selected = scope()
      const selection = query()
      const args = { filter: filter(), page: page(), day: day(), byCost: byCost() }
      if (!selected) { load = undefined; return }
      const controller = new AbortController()
      const request = async (force = false) => {
        const version = ++revision
        if (force) setBusy(true)
        try {
          const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(16000)])
          const data = await bridge.snapshot({ scope: selected, ...args, refresh: force }, { signal })
          if (controller.signal.aborted || !active || version !== revision) return
          if (force && data.enabled && [data.usage, data.charges, data.walletStatus].every(s => !s.busy && s.error === "none")) {
            feedback("已是最新读数")
          }
          batch(() => {
            setReading({ key, query: selection, data })
            if (data.page !== args.page) setPage(data.page)
            setFault(false)
          })
        } catch {
          if (active && !controller.signal.aborted && version === revision) setFault(true)
        } finally {
          if (active && version === revision) setBusy(false)
        }
      }
      load = request
      void request()
      const poll = setInterval(() => {
        if (document.visibilityState === "visible") void request()
      }, 15000)
      const resume = () => { if (document.visibilityState === "visible") void request() }
      document.addEventListener("visibilitychange", resume)
      onCleanup(() => {
        controller.abort()
        clearInterval(poll)
        document.removeEventListener("visibilitychange", resume)
      })
    })

    const error = (message: string) => ctx.toast.show({ title: message, variant: "error" })
    async function connect(provider: string) {
      const user = await ctx.dialogs.prompt({
        title: "关联 api.foo 钱包", description: "填写 api.foo「个人资料」中的数字用户 ID。", placeholder: "用户 ID", submit: "下一步",
      })
      if (user == null) return
      const token = await ctx.dialogs.prompt({
        title: "输入账户访问令牌", description: "从「安全与访问」复制有查看权限的令牌。令牌将加密保存在本机。",
        placeholder: "账户访问令牌", secret: true, submit: "连接钱包",
      })
      if (!token) return
      try {
        const result = await bridge.connect({ provider, user: user.trim(), token: token.trim() }, { signal: AbortSignal.timeout(14000) })
        if (result === "canceled") return
        if (result === "ready") ctx.toast.show({ title: "钱包已连接", variant: "success" })
        else error({ denied: "请核对用户 ID、令牌和查看权限", network: "钱包暂时无法连接", storage: "本机钥匙串暂时不可用" }[result])
      } catch { error("连接失败，请重试") }
    }

    function Panel(props: { input: ComposerPillMenuProps }) {
      const data = () => scope()?.session === props.input.session.id ? current() : undefined
      const project = () => props.input.session.listedProject?.name || props.input.session.project?.name ||
        props.input.session.directory.split("/").filter(Boolean).at(-1) || "/"
      const [expanded, setExpanded] = createSignal<string>()
      const syncing = () => busy() || !!data()?.usage.busy || !!data()?.charges.busy || !!data()?.walletStatus.busy
      const ready = () => reading()?.query === query()
      const currentTab = () => tabs.indexOf(tab())
      function moveTab(e: KeyboardEvent) {
        const offset = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0
        if (!offset) return
        e.preventDefault()
        e.stopPropagation()
        const index = (currentTab() + offset + tabs.length) % tabs.length
        setTab(tabs[index])
        const nav = e.currentTarget as HTMLElement
        nav.querySelectorAll("button")[index]?.focus()
      }
      const [draft, setDraft] = createSignal<string>()
      const [budgetError, setBudgetError] = createSignal("")
      const [notice, setNotice] = createSignal("")
      const [saving, setSaving] = createSignal(false)
      createEffect(() => {
        scopeKey()
        setDraft(undefined)
        setNotice("")
        setBudgetError("")
      })
      createEffect(() => { query(); scopeKey(); setExpanded(undefined) })
      const saveBudget = async (clear: boolean) => {
        const selected = scope()
        if (!selected || saving()) return
        const value = (draft() ?? String(data()?.budget ?? "")).trim()
        if (!clear && (!/^\d{1,9}(\.\d{1,2})?$/.test(value) || Number(value) <= 0)) {
          setBudgetError("请输入正数，最多两位小数")
          return
        }
        setSaving(true)
        try {
          const ok = await bridge.budget({ scope: selected, value: clear ? null : Number(value) })
          if (!ok) throw new Error()
          if (selected.session === scope()?.session) {
            setDraft(undefined)
            setBudgetError("")
            setNotice(clear ? "已移除预算" : "已保存预算")
            load?.()
          }
        } catch { error("项目预算未能保存") } finally { setSaving(false) }
      }
      const refresh = () => {
        if (syncing()) return
        setFlash("")
        load?.(true)
      }
      const disconnect = async () => {
        props.input.close()
        const yes = await ctx.dialogs.confirm({
          title: "移除手动连接的账户？", description: "这会清除额度条保存的访问令牌。密钥自带的余额查询仍可使用。", confirm: "移除", danger: true,
        })
        if (yes) await bridge.disconnect().catch(() => error("暂时无法断开"))
      }

      return <section class="sq-panel" aria-label="用量与账单" data-forward={forward() ? "yes" : "no"}>
        <header class="sq-flex sq-header">
          <span class="sq-name" title={project()}><Mark name="folder" /><b>{project()}</b></span>
          <button type="button" aria-label="刷新账单" title="刷新账单" class="sq-inline sq-refresh" on:click={refresh}
            disabled={syncing()} classList={{ "sq-spin": syncing() }}>
            <Icon name="refresh" />
          </button>
        </header>
        <Show when={data()} fallback={<div class="sq-empty">{fault() ? "读取失败，请点右上角刷新" : "正在读取项目账单…"}</div>}>
          {record => <>
            <div class="sq-content">
            <Show when={tab() === "概览"}>
              <div class="sq-view sq-home">
              <div class="sq-hero">
                <div class="sq-total">
                  <div class="sq-figure">
                    <span class="sq-topline">{record().project.unknown ? "项目已确认支出" : "项目累计支出"}</span>
                    <strong class="sq-amount" title={total(record().project, true)}
                      classList={{ "sq-long": total(record().project).length > 10 }}>
                      <Show keyed when={!record().local && !record().project.calls ? "—" : total(record().project)}>
                        {value => <span>{value}</span>}
                      </Show>
                    </strong>
                    <button type="button" class="sq-link sq-count" on:click={() => selectDetails(record().project.unknown ? "unknown" : "project")}>
                      {record().project.unknown ? record().project.unknown + " 笔待核对" : formatCount(record().project.calls) + " 笔调用"}
                      <Icon name="right" /></button>
                  </div>
                  <div aria-hidden="true" class="sq-orb" classList={{ "sq-flow": syncing() }}>
                    <div><i /><i /><i /></div>
                  </div>
                </div>
                <Budget data={record()} />
                <Trend data={record()} select={date => selectDetails("project", date)} />
              </div>
              <div class="sq-split">
                <button type="button" on:click={() => selectDetails("session")} title={total(record().session, true)}>
                  <span><Mark name="chat" />本对话 <Icon name="right" /></span><b>{record().local || record().session.calls ? total(record().session) : "—"}</b>
                </button>
                <button type="button" on:click={() => selectDetails("project", record().daily[6].date)} title={total(record().today, true)}>
                  <span><Mark name="date" />项目今日 <Icon name="right" /></span><b>{record().local ? total(record().today) : "—"}</b>
                </button>
              </div>
              <div class="sq-list">
                <button type="button" class="sq-flex sq-row" on:click={() => selectDetails("session")} title={latest(record().latest, true)}>
                  <span><Mark name="clock" />最近入账 <small>{stamp(record().latest?.time ?? null)}</small></span>
                  <b>{latest(record().latest)}</b>
                </button>
                <div class="sq-flex sq-row">
                  <span title="同一密钥在其他项目和客户端的消费也会计入"><Mark name="key" />密钥累计</span><b title={money(record().keySpent, "¥", true)}>{money(record().keySpent)}</b>
                </div>
                <button type="button" class="sq-flex sq-wallet" on:click={() => setTab("设置")}>
                  <span><Mark name="wallet" />{record().wallet == null && record().keyRemaining != null ? "密钥剩余" : "钱包余额"}</span>
                  <b>{record().wallet != null || record().keyRemaining != null ? money(record().wallet ?? record().keyRemaining) :
                    record().usage.busy ? "同步中" : "查看设置"}<Icon name="right" /></b>
                </button>
              </div>
              </div>
            </Show>
            <Show when={tab() === "明细"}>
              <div class="sq-view sq-history">
              <div class="sq-filters">
                <For each={filters}>{value =>
                  <button type="button" aria-pressed={filter() === value} on:click={() => selectDetails(value, day())}>{filterLabels[value]}</button>
                }</For>
                <Show when={filter() !== "unknown"}>
                  <button type="button" class="sq-sort" title={byCost() ? "恢复时间倒序" : "按费用从高到低，人民币和美元分开排列"}
                    aria-pressed={byCost()} on:click={() => batch(() => { setByCost(v => !v); setPage(0) })}>
                    <Icon name="sort" />{byCost() ? "费用" : "时间"}
                  </button>
                </Show>
              </div>
              <Show when={day() != null}>
                <div class="sq-flex sq-dayfilter">
                  <b>{formatDate(day()!)}</b>
                  <button type="button" class="sq-link" on:click={() => selectDetails(filter())}>清除日期 ×</button>
                </div>
              </Show>
              <div class="sq-table" aria-busy={!ready()}>
              <Show when={ready() || !fault()} fallback={<div class="sq-empty">明细读取失败，请点右上角刷新</div>}>
                <Show keyed when={reading()?.query}>{_query => <div class="sq-page">
                <Show when={record().count > 0} fallback={<div class="sq-empty">{!record().local ? "本地记录暂时不可用" : filter() === "unknown" ? "没有待核对的调用" : day() ? "这天没有调用记录" : "这里还没有调用记录"}</div>}>
                  <Index each={record().rows}>{item =>
                    <button type="button" class="sq-entry" disabled={!ready()} aria-expanded={expanded() === item().id} on:click={() => setExpanded(expanded() === item().id ? undefined : item().id)}>
                      <div class="sq-flex">
                        <span class="sq-model">{item().model || "未知模型"}</span>
                        <b>{latest(item())}<Icon name="down" /></b>
                      </div>
                      <div class="sq-flex sq-minor">
                        <span>{stamp(item().time, true)}{item().compact ? " · 压缩" : ""}</span>
                        <span>{formatCount(item().input + item().output + item().read + item().write)} Tokens</span>
                      </div>
                      <Show when={expanded() === item().id}>
                        <div class="sq-extra">
                          <span>输入 {formatCount(item().input)}</span><span>输出 {formatCount(item().output)}</span>
                          <span>缓存读 {formatCount(item().read)}</span><span>缓存写 {formatCount(item().write)}</span>
                          <b>{item().usd != null ? "本地记录" : item().cny != null ? "账单扣款" : "未找到唯一账单"} {latest(item(), true)}</b>
                        </div>
                      </Show>
                    </button>
                  }</Index>
                  <div class="sq-flex sq-pager">
                    <button type="button" aria-label="上一页" class="sq-inline" disabled={!ready() || record().page === 0} on:click={() => setPage(record().page - 1)}><Icon name="left" /></button>
                    <span>共 {record().count} 笔　{record().page + 1} / {Math.ceil(record().count / 5)}</span>
                    <button type="button" aria-label="下一页" class="sq-inline" disabled={!ready() || (record().page + 1) * 5 >= record().count} on:click={() => setPage(record().page + 1)}><Icon name="right" /></button>
                  </div>
                </Show>
                </div>}</Show>
              </Show>
              </div>
              </div>
            </Show>
            <Show when={tab() === "设置"}>
              <div class="sq-view sq-preferences">
              <div class="sq-block">
                <h4><Mark name="date" />项目预算</h4>
                <p>按本项目已确认的人民币支出计算。用到 85% 时提醒，超出后仍可调用。</p>
                <form class="sq-flex sq-form" on:submit={e => { e.preventDefault(); void saveBudget(false) }}>
                  <label>¥<input type="text" inputmode="decimal" aria-label="项目预算金额" placeholder="输入金额"
                    value={draft() ?? String(record().budget ?? "")}
                    on:input={e => { setDraft(e.currentTarget.value); setBudgetError(""); setNotice("") }} /></label>
                  <button type="submit" class="sq-save" disabled={saving()}>保存</button>
                  <Show when={record().budget != null}><button type="button" class="sq-remove" on:click={() => void saveBudget(true)}>移除</button></Show>
                </form>
                <Show when={budgetError() || notice()}><p role={budgetError() ? "alert" : "status"}>{budgetError() || notice()}</p></Show>
              </div>
              <div class="sq-block sq-flex">
                <span>精简额度条</span>
                <ctx.ui.Switch label="隐藏最近一笔" hideLabel checked={record().compact}
                  onChange={value => { void bridge.compact(value).then(() => load?.()).catch(() => error("显示设置未保存")) }} />
              </div>
              <div class="sq-block">
                <h4><Mark name="wallet" />{record().enabled ? "api.foo" : record().provider || "当前服务商"}</h4>
                <p>{!record().enabled ? "当前服务商未配置可用的 api.foo 密钥。" :
                  record().account === "key" ? "钱包余额由当前密钥直接同步。" :
                  record().account === "manual" ? "正在使用手动连接的账户。" : "可在密钥高级设置中开启「允许查询用户额度」，或手动连接账户。"}</p>
                <Show when={record().enabled}>
                  <div class="sq-flex sq-smallrow"><span>账户余额</span><b>{money(record().wallet, "¥", true)}</b></div>
                  <div class="sq-flex sq-smallrow"><span>密钥剩余</span><b>{record().keyRemaining != null ? money(record().keyRemaining) : record().keySpent != null && record().keyLimit == null ? "无单独上限" : "—"}</b></div>
                  <Show when={record().keyLimit != null}>
                    <div class="sq-flex sq-smallrow"><span>密钥上限</span><b>{money(record().keyLimit)}</b></div>
                  </Show>
                  <div class="sq-flex sq-smallrow"><span>余额更新</span><span>{stamp(record().walletStatus.at)}</span></div>
                  <div class="sq-flex sq-smallrow"><span>账单更新</span><span>{stamp(record().charges.at)}</span></div>
                  <button type="button" class="sq-link sq-action" on:click={() => void ctx.system.openExternal("https://api.foo/profile")}>账户设置 <Icon name="external" /></button>
                  <Show when={record().account !== "key"}>
                    <button type="button" class="sq-link sq-action" on:click={() => {
                      const provider = record().provider
                      props.input.close()
                      void connect(provider)
                    }}>{record().bound ? "重新连接账户" : "手动连接账户"}</button>
                  </Show>
                </Show>
                <Show when={record().bound}>
                  <button type="button" class="sq-link sq-action" on:click={() => void disconnect()}>移除手动授权</button>
                </Show>
              </div>
              </div>
            </Show>
            </div>
            <footer class="sq-flex sq-footer" classList={{ "sq-problem": fault() || !record().local ||
              [record().charges, record().usage, record().walletStatus].some(s => s.error !== "none") }}>
              <span role="status"><i />{fault() ? "刷新失败 · 已保留上次读数" : flash() || syncStatus(record())}</span>
              <Show when={record().enabled && record().local && tab() !== "设置"}>
                <span>{record().project.ledgerCalls}/{record().project.calls} 账单已核对</span>
              </Show>
            </footer>
          </>}
        </Show>
        <nav class="sq-tabs" aria-label="费用视图" on:keydown={moveTab} style={{ "--tab": currentTab() }}>
          <i aria-hidden="true" />
          <For each={tabs}>{name =>
            <button type="button" aria-pressed={tab() === name} on:click={() => setTab(name)}>
              <Icon name={tabIcons[name]} /><span>{name}</span>
            </button>
          }</For>
        </nav>
      </section>
    }

    ctx.add(ComposerPill, {
      id: "api-usage",
      show(input) {
        if (!input.session.server.builtin || input.session.id !== scope()?.session) return
        const data = current()
        if (!data) return { label: fault() ? "额度读取失败" : "读取费用…", title, icon: ctx.icons.balance }
        const problem = fault() || !data.local || [data.usage, data.charges, data.walletStatus].some(feed => feed.error !== "none")
        const alert = data.budget != null && data.project.cny >= data.budget * .85
        const over = data.budget != null && data.project.cny >= data.budget
        const prefix = problem ? "缓存 · " : over ? "预算已达 · " : ""
        return {
          label: prefix + label(data),
          title, icon: ctx.icons.balance,
          tone: over || (data.wallet != null && data.wallet <= 0) ? "danger" : problem || alert ? "warning" : "success",
        }
      },
      menu: input => <Panel input={input} />,
    })
  },
})
