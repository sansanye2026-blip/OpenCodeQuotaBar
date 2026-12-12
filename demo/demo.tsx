import { createEffect, createMemo, createSignal, For, onCleanup, Show, untrack, type JSX } from "solid-js"
import { render } from "solid-js/web"
import plugin from "../src/gui.tsx"
import logo from "../src/quota.svg?raw"
import { sample, scenes, scopeFor, type Scene, type Query } from "./fixtures.ts"

function Switch(props: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return <button type="button" class="demo-switch" role="switch" aria-label={props.label}
    aria-checked={props.checked} onClick={() => props.onChange(!props.checked)} />
}

function Demo() {
  const appearance = matchMedia("(prefers-color-scheme: dark)")
  const [dark, setDark] = createSignal(appearance.matches)
  const systemAppearance = (e: MediaQueryListEvent) => setDark(e.matches)
  appearance.addEventListener("change", systemAppearance)
  onCleanup(() => appearance.removeEventListener("change", systemAppearance))
  function toggleTheme() {
    appearance.removeEventListener("change", systemAppearance)
    setDark(!dark())
  }
  createEffect(() => { document.documentElement.dataset.theme = dark() ? "dark" : "light" })
  const [open, setOpen] = createSignal(true)
  const [closing, setClosing] = createSignal(false)
  let closingTimer: ReturnType<typeof setTimeout>
  function togglePanel(show: boolean) {
    clearTimeout(closingTimer)
    if (!show && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setClosing(true)
      closingTimer = setTimeout(() => { setOpen(false); setClosing(false) }, 165)
      return
    }
    setClosing(false)
    setOpen(show)
  }
  onCleanup(() => clearTimeout(closingTimer))
  const [compact, setCompact] = createSignal(false)
  const [scene, setScene] = createSignal<Scene>("regular")
  const [notice, setNotice] = createSignal("")
  const session = createMemo(() => {
    const scope = scopeFor(scene())
    return {
      id: scope.session, directory: scope.root, server: { builtin: true },
      project: { id: scope.projectID, worktree: scope.root, name: "光影手记" },
    }
  })
  const screen = { composer: { model: () => ({ providerID: "api-foo" }) } }
  const menu = { get session() { return session() }, screen, close: () => togglePanel(false) }
  const listeners = new Set<() => void>()
  const labels = Object.keys(scenes) as Scene[]
  const budgets = new Map(labels.map(key => [key, scenes[key].budget]))
  const source = createMemo(() => sample(scene()))
  let synced = Date.now()
  let timer: ReturnType<typeof setTimeout>
  function show(message: string) {
    clearTimeout(timer)
    setNotice(message)
    timer = setTimeout(() => setNotice(""), 3200)
  }
  function changeCompact(value: boolean) {
    setCompact(value)
    for (const notify of listeners) notify()
  }
  function choose(next: Scene) {
    synced = Date.now()
    setScene(next)
    togglePanel(true)
  }
  const bridge = {
    on(_: string, fn: () => void) { listeners.add(fn); return () => listeners.delete(fn) },
    async snapshot(query: Query, { signal }: { signal: AbortSignal }) {
      const data = untrack(source)
      const key = untrack(scene)
      if (query.refresh) {
        await new Promise(resolve => setTimeout(resolve, 460))
        signal.throwIfAborted()
        synced = Date.now()
      }
      return data(query, untrack(compact), budgets.get(key) ?? null, synced)
    },
    async compact(value: boolean) { changeCompact(value); return true },
    async budget({ value }: { value: number | null }) { budgets.set(scene(), value); return true },
  }
  const css = document.createElement("style")
  document.head.append(css)
  type Pill = {
    show(input: typeof menu): { label: string; title: string; icon: string; tone?: string } | undefined
    menu(input: typeof menu): JSX.Element
  }
  let pill!: Pill
  plugin.setup!({
    icons: plugin.icons,
    sessions: { current: session }, screen: { current: () => screen },
    ui: { Switch }, main: () => bridge,
    toast: { show: ({ title }: { title: string }) => show(title) },
    system: { openExternal: async () => show("离线演示中，账户链接已停用") },
    dialogs: {
      prompt: async () => { show("本页仅提供演示数据，无需输入账户信息"); togglePanel(true); return null },
      confirm: async () => false,
    },
    add: (type: string, value: string | Pill) => {
      if (type === "style" && typeof value === "string") css.textContent = value
      if (type === "pill" && typeof value !== "string") pill = value
    },
  } as unknown as Parameters<NonNullable<typeof plugin.setup>>[0])
  const badge = createMemo(() => pill.show(menu))
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && open()) {
      togglePanel(false)
      document.getElementById("meter")?.focus()
    }
  }
  document.addEventListener("keydown", onKey)
  onCleanup(() => {
    clearTimeout(timer)
    document.removeEventListener("keydown", onKey)
    css.remove()
  })
  return <div class="demo-wrap">
    <div class="demo-sky" aria-hidden="true">
      <svg viewBox="0 0 1480 900" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="sky-vein" x1=".1" y1=".27" x2=".35" y2=".94">
            <stop stop-color="var(--high)" stop-opacity=".08"/>
            <stop offset=".41" stop-color="var(--blue)" stop-opacity=".55"/>
            <stop offset=".74" stop-color="var(--blue)" stop-opacity=".04"/>
          </linearGradient>
          <linearGradient id="sky-glow" x1=".2" y1=".15" x2=".42" y2=".92">
            <stop stop-color="var(--blue)" stop-opacity=".02"/>
            <stop offset=".36" stop-color="var(--high)" stop-opacity=".75"/>
            <stop offset=".67" stop-color="var(--high)" stop-opacity=".25"/>
            <stop offset="1" stop-color="var(--high)" stop-opacity="0"/>
          </linearGradient>
        </defs>
        <path fill="url(#sky-vein)" d="M-250 570C275 1000 736 6 1680 78V1150H-250Z"/>
        <path fill="url(#sky-glow)" d="M-200 770C580 558 1002 28 1680 170V1110H-200Z"/>
        <path fill="url(#sky-vein)" d="M-140 814C642 804 1060 21 1680 352V1150H-140Z"/>
      </svg>
    </div>
    <header class="demo-head">
      <span class="demo-brand"><i aria-hidden="true" innerHTML={logo.replaceAll("quota-blue", "demo-blue")} /> OpenCode <span>额度条</span></span>
      <span class="demo-badge">演示数据</span>
      <div class="demo-actions">
        <label class="demo-scenario">
          <select aria-label="切换场景" value={scene()} onChange={e => choose(e.currentTarget.value as Scene)}>
            <For each={labels}>{key => <option value={key}>{scenes[key].name}</option>}</For>
          </select>
          <svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="2" fill="none" aria-hidden="true"><path d="m5 9 7 7 7-7" /></svg>
        </label>
        <button class="demo-theme" type="button" onClick={toggleTheme}
        aria-label={dark() ? "切换到浅色模式" : "切换到深色模式"}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true">
          <Show when={dark()} fallback={<path d="M20 14a9 9 0 0 1-10-11 9 9 0 1 0 10 11Z" />}>
            <circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
          </Show>
        </svg>
        </button>
      </div>
    </header>
    <div class="demo-layout">
      <div class="demo-chat">
        <div class="demo-anchor">
          <Show when={open()} fallback={<span class="demo-hint">点按额度条，查看项目支出</span>}>
            <div id="panel" class="demo-pop" classList={{ "closing": closing() }}>{pill.menu(menu)}</div>
          </Show>
        </div>
        <div class="demo-composer">
          <button type="button" id="meter" aria-expanded={open()} aria-controls="panel"
            title={badge()?.title} data-tone={badge()?.tone} onClick={() => togglePanel(closing() || !open())}>
            <i innerHTML={badge()?.icon} /><span>{badge()?.label}</span>
          </button>
          <div class="demo-prompt" aria-label="聊天框预览">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 12h16M12 4v16"/></svg>
            <span>输入消息…</span>
            <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" aria-hidden="true"><rect x="8.5" y="2" width="7" height="13" rx="3.5"/><path d="M5 11.5a7 7 0 0 0 14 0M12 19v3"/></svg>
          </div>
        </div>
      </div>
    </div>
    <div class="demo-notice" role="status">{notice()}</div>
  </div>
}

render(Demo, document.getElementById("app")!)
