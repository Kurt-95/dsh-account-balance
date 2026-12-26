import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import vm from 'node:vm'

const source = await readFile(fileURLToPath(new URL('../client.js', import.meta.url)), 'utf8')

function loadClient() {
  let definition
  const sandbox = {
    window: { __ModuleLoader__: { load(module) { definition = module } } },
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    Intl,
    Date,
    Promise,
    Object,
    Array,
    String,
    Number,
    Error,
    process,
  }
  vm.runInNewContext(source, sandbox, { filename: 'client.js' })
  assert.equal(definition.id, 'dsh-account-balance')
  const plugin = definition.factory(name => {
    assert.equal(name, 'react')
    return {
      Fragment: Symbol('Fragment'),
      createElement(type, props, ...children) { return { type, props: props ?? {}, children } },
      useSyncExternalStore() { return undefined },
      useEffect() {},
    }
  })
  return { plugin, sandbox }
}

const { plugin, sandbox } = loadClient()
const {
  computeTier, parseDecimal, formatDecimal, compactAmount, moneyAmount,
  primaryWallet, cleanWallets, interpretBalanceResult, buildLabel, splitTierText, renderTierText,
  CSS, SIDEBAR_TIER_CSS, BalanceIcon, zh, en,
  REFRESH_STORAGE_KEY, DEFAULT_REFRESH_MINUTES, MIN_REFRESH_MINUTES, MAX_REFRESH_MINUTES,
  parseRefreshMinutes, readRefreshMinutes, writeRefreshMinutes,
} = plugin.__test

function translator(dict) {
  return (key, params = {}) => String(dict[key] ?? key).replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ''))
}
const tzh = translator(zh)
const ten = translator(en)
const at = (iso) => new Date(iso)

test('sidebar label is the requested contiguous balance and tier', () => {
  assert.equal(buildLabel({ phase: 'ready', tier: 'offpeak', amountText: '38' }, tzh), '充值余额（谷）38')
  assert.equal(buildLabel({ phase: 'ready', tier: 'peak', amountText: '12.5' }, tzh), '充值余额（峰）12.5')
  assert.equal(buildLabel({ phase: 'loading', tier: 'peak', amountText: '…' }, tzh), '充值余额（峰）…')
  assert.equal(buildLabel({ phase: 'error', tier: 'offpeak', amountText: null }, tzh), '充值余额（谷）—')
  assert.equal(buildLabel({ phase: 'unavailable', tier: null, amountText: null }, tzh), '充值余额 —')
  assert.equal(buildLabel({ phase: 'ready', tier: 'offpeak', amountText: '38' }, ten), 'Topped-up (Off-peak) 38')
})

test('tier copy marks 峰 red and 谷 green without changing the visible text', () => {
  const copy = '余额与峰谷时段：峰时费率较高，谷时费率较低。'
  const parts = Array.from(splitTierText(copy), part => ({ ...part }))
  assert.equal(parts.map(part => part.text).join(''), copy)
  assert.deepEqual(parts.filter(part => part.tone).map(part => [part.text, part.tone]), [
    ['峰', 'peak'], ['谷', 'offpeak'], ['峰', 'peak'], ['谷', 'offpeak'],
  ])
  assert.deepEqual(
    Array.from(splitTierText('Peak is not off-peak; speaking about a peak.'), part => ({ ...part }))
      .filter(part => part.tone).map(part => [part.text, part.tone]),
    [['Peak', 'peak'], ['off-peak', 'offpeak'], ['peak', 'peak']],
  )
  for (const dictionary of [zh, en]) {
    for (const key of ['panel.subtitle', 'tier.rule', 'tier.coverage', 'schedule.hint']) {
      const text = dictionary[key]
      assert.equal(splitTierText(text).map(part => part.text).join(''), text, key)
    }
  }
})

test('tier copy is rendered as inert semantic spans and keeps surrounding ink', () => {
  const original = '余额与峰谷时段：峰时红，谷时绿。'
  const nodes = renderTierText(original, 'tone')
  assert.equal(nodes.map(node => typeof node === 'string' ? node : node.children.join('')).join(''), original)
  assert.deepEqual(Array.from(nodes).filter(node => typeof node === 'object').map(node => ({
    tag: node.type, className: node.props.className, key: node.props.key, text: node.children.join(''),
  })), [
    { tag: 'span', className: 'dshab-tier--peak', key: 'tone-1', text: '峰' },
    { tag: 'span', className: 'dshab-tier--offpeak', key: 'tone-2', text: '谷' },
    { tag: 'span', className: 'dshab-tier--peak', key: 'tone-4', text: '峰' },
    { tag: 'span', className: 'dshab-tier--offpeak', key: 'tone-6', text: '谷' },
  ])
})

test('tier colors are semantic, adaptive to theme ink, and exposed in the sidebar label', () => {
  const peakRule = CSS.match(/\.dshab-tier--peak, \.dshab-badge--peak\s*\{([^}]*)\}/)?.[1] ?? ''
  const offpeakRule = CSS.match(/\.dshab-tier--offpeak, \.dshab-badge--offpeak\s*\{([^}]*)\}/)?.[1] ?? ''
  assert.match(peakRule, /--dsw-alias-state-error-primary/)
  assert.match(peakRule, /color-mix\(in srgb, var\(--dsw-alias-state-error-primary/)
  assert.match(peakRule, /55%, var\(--dsw-alias-label-primary/)
  assert.match(offpeakRule, /--dsw-alias-state-success-primary/)
  assert.match(offpeakRule, /color-mix\(in srgb, var\(--dsw-alias-state-success-primary/)
  assert.match(offpeakRule, /58%, var\(--dsw-alias-label-primary/)
  assert.equal(CSS.includes('--dsw-alias-state-business-primary) ;'), false)
  assert.ok(CSS.includes('.dshab-dot { width: 6px; height: 6px; flex: none; border-radius: 50%; background: currentColor; }'))
  assert.equal(CSS.includes('.dshab-badge--offpeak .dshab-dot { background:'), false, 'the valley dot inherits the green tone instead of staying blue')

  // The sidebar title is host-owned plain text. The injected rule colors only
  // the sixth full-width CJK glyph and leaves accessible text untouched.
  assert.ok(SIDEBAR_TIER_CSS.includes('button[aria-label^="充值余额（峰）"]:has([data-dsh-panel-entry="dsh-account-balance"]) > span:nth-child(2):not([id])'))
  assert.ok(SIDEBAR_TIER_CSS.includes('button[aria-label^="充值余额（谷）"]:has([data-dsh-panel-entry="dsh-account-balance"]) > span:nth-child(2):not([id])'))
  assert.match(SIDEBAR_TIER_CSS, /--dsw-alias-label-primary\) 5em, var\(--dshab-sidebar-tone\) 5em, var\(--dshab-sidebar-tone\) 6em/)
  assert.match(SIDEBAR_TIER_CSS, /--dsw-alias-state-error-primary, #ec1313\) 55%, var\(--dsw-alias-label-primary/)
  assert.match(SIDEBAR_TIER_CSS, /--dsw-alias-state-success-primary, #22c55e\) 58%, var\(--dsw-alias-label-primary/)
  assert.match(SIDEBAR_TIER_CSS, /forced-colors: active[\s\S]*color: CanvasText/)

  const icon = BalanceIcon()
  assert.equal(typeof icon.type, 'symbol', 'icon returns a fragment carrying its scoped stylesheet')
  assert.equal(icon.children.length, 2)
  const [style, svg] = icon.children
  assert.equal(style.type, 'style')
  assert.equal(style.props['data-dsh-account-balance-sidebar-colors'], 'true')
  assert.equal(style.children[0], SIDEBAR_TIER_CSS)
  assert.equal(svg.type, 'svg')
  assert.equal(svg.props['data-dsh-panel-entry'], 'dsh-account-balance')
})

test('amount formatting truncates rather than rounding a balance upward', () => {
  assert.equal(formatDecimal('38'), '38')
  assert.equal(formatDecimal('38.00'), '38')
  assert.equal(formatDecimal('38.10'), '38.1')
  assert.equal(formatDecimal('38.999'), '38.99')
  assert.equal(formatDecimal('0.009', { maxFractionDigits: 2 }), '0')
  assert.equal(formatDecimal('0.009', { minFractionDigits: 2, maxFractionDigits: 2 }), '0.00')
  assert.equal(formatDecimal('1234567.8901'), '1,234,567.89')
  assert.equal(formatDecimal('-.5'), '-0.5')
  assert.equal(formatDecimal('1e3'), '1,000')
  assert.equal(formatDecimal('0E-16'), '0')
  assert.equal(formatDecimal('1.2345e+2'), '123.45')
  assert.equal(formatDecimal('123e-2'), '1.23')
  assert.equal(formatDecimal('not-a-number'), null)
  assert.equal(formatDecimal('10000000000000000.99'), '10,000,000,000,000,000.99')
  assert.equal(compactAmount({ balance: '38.00', currency: 'CNY' }), '38')
  assert.equal(moneyAmount({ balance: '38.5', currency: 'CNY' }), '¥38.50')
  assert.equal(moneyAmount({ balance: '1.20', currency: 'USD' }), '$1.20')
})

test('sub-cent and negative balances never turn into a misleading zero', () => {
  assert.equal(compactAmount({ balance: '0.009', currency: 'CNY' }), '<0.01')
  assert.equal(moneyAmount({ balance: '0.009', currency: 'CNY' }), '<¥0.01')
  assert.equal(moneyAmount({ balance: '1e-3', currency: 'CNY' }), '<¥0.01')
  assert.equal(moneyAmount({ balance: '.009', currency: 'USD' }), '<$0.01')
  assert.equal(moneyAmount({ balance: '-0.009', currency: 'CNY' }), '-¥0.01')
  assert.equal(moneyAmount({ balance: '-0.019', currency: 'CNY' }), '-¥0.01')
  assert.equal(moneyAmount({ balance: '-38.999', currency: 'CNY' }), '-¥38.99')
  assert.equal(moneyAmount({ balance: '0.00', currency: 'CNY' }), '¥0.00')
  assert.equal(moneyAmount({ balance: '0E-16', currency: 'CNY' }), '¥0.00')
  assert.equal(moneyAmount({ balance: '999.999', currency: 'CNY' }), '¥999.99')
  assert.equal(moneyAmount({ balance: '12.3', currency: 'EUR' }), '12.30 EUR')
  assert.equal(compactAmount(null), null)
  assert.equal(compactAmount({ balance: 'invalid', currency: 'CNY' }), null)
})

test('decimal grammar accepts official zero and exponent forms without float math', () => {
  assert.deepEqual({ ...parseDecimal('0E-16') }, { negative: false, zero: true, whole: '0', fraction: '' })
  assert.deepEqual({ ...parseDecimal('-.5') }, { negative: true, zero: false, whole: '0', fraction: '5' })
  assert.equal(formatDecimal('9007199254740993.99'), '9,007,199,254,740,993.99')
})

test('primary wallet prefers CNY and tolerates missing data', () => {
  const cny = { balance: '38', currency: 'CNY' }
  const usd = { balance: '5', currency: 'USD' }
  assert.equal(primaryWallet([usd, cny]), cny)
  assert.equal(primaryWallet([usd]), usd)
  assert.equal(primaryWallet([]), null)
  assert.equal(primaryWallet(null), null)
})

test('missing or malformed wallets are unavailable, never a fabricated zero', () => {
  const missingCases = [
    { ok: true, value: null },
    { ok: true, value: { status: 'ready', value: [], bonusWallets: [] } },
    { ok: true, value: { status: 'ready', value: undefined, bonusWallets: [] } },
    { ok: true, value: { status: 'ready', value: [{ currency: 'CNY', balance: 'oops' }], bonusWallets: [] } },
  ]
  for (const result of missingCases) {
    const patch = interpretBalanceResult(result)
    assert.equal(patch.phase, 'unavailable')
    assert.equal(patch.amountText, null)
    assert.deepEqual([...patch.wallets], [])
    assert.equal(buildLabel({ ...patch, tier: 'offpeak' }, tzh), '充值余额（谷）—')
  }
  assert.equal(interpretBalanceResult({ ok: false }).phase, 'error')
  assert.equal(interpretBalanceResult(null).phase, 'error')
  assert.equal(interpretBalanceResult({ ok: true, value: { status: 'failed' } }).phase, 'error')

  // Only an explicit zero returned as a valid wallet is a real zero balance.
  const zero = interpretBalanceResult({ ok: true, value: { status: 'ready', value: [{ currency: 'CNY', balance: '0.00' }], bonusWallets: [] } })
  assert.equal(zero.phase, 'ready')
  assert.equal(zero.amountText, '0')
  assert.equal(moneyAmount(zero.wallets[0]), '¥0.00')
  assert.equal(cleanWallets([{ balance: '1e-3' }, { balance: 'bad' }, null]).length, 1)
})

test('peak boundaries in Beijing time', () => {
  const cases = [
    ['2026-12-25T08:59:59+08:00', 'offpeak'],
    ['2026-12-25T09:00:00+08:00', 'peak'],
    ['2026-12-25T11:59:59+08:00', 'peak'],
    ['2026-12-25T12:00:00+08:00', 'offpeak'],
    ['2026-12-25T13:59:59+08:00', 'offpeak'],
    ['2026-12-25T14:00:00+08:00', 'peak'],
    ['2026-12-25T17:59:59+08:00', 'peak'],
    ['2026-12-25T18:00:00+08:00', 'offpeak'],
  ]
  for (const [iso, tier] of cases) {
    assert.equal(computeTier(at(iso)).tier, tier, iso)
    assert.equal(computeTier(at(iso)).holidayKnown, true, iso)
  }
})

test('weekends and statutory holidays are off-peak all day', () => {
  for (const iso of [
    '2026-12-26T10:00:00+08:00', // ordinary Saturday
    '2026-12-27T15:00:00+08:00', // ordinary Sunday
    '2026-10-01T10:00:00+08:00', // National Day, Thursday
    '2026-02-23T15:00:00+08:00', // Spring Festival holiday, Monday
    '2026-02-28T10:00:00+08:00', // adjusted working Saturday still priced off-peak
    '2026-09-25T10:00:00+08:00', // Mid-Autumn Festival, Friday
    '2027-01-01T15:00:00+08:00', // New Year's Day, Friday
    '2027-02-05T10:00:00+08:00', // Spring Festival, Friday
    '2027-02-14T15:00:00+08:00', // adjusted working Sunday
    '2027-10-07T10:00:00+08:00', // National Day holiday, Thursday
  ]) {
    assert.equal(computeTier(at(iso)).tier, 'offpeak', iso)
  }
})

test('Shanghai date, not UTC date, picks the holiday and year', () => {
  assert.deepEqual(
    { tier: computeTier(at('2025-12-31T16:00:00Z')).tier, year: computeTier(at('2025-12-31T16:00:00Z')).year },
    { tier: 'offpeak', year: 2026 },
  )
  assert.deepEqual(
    { tier: computeTier(at('2026-12-31T16:30:00Z')).tier, year: computeTier(at('2026-12-31T16:30:00Z')).year },
    { tier: 'offpeak', year: 2027 },
  )
  assert.equal(computeTier(at('2026-12-31T15:59:59Z')).year, 2026)
})

test('an uncovered year degrades honestly instead of guessing a tier', () => {
  const result = computeTier(at('2028-01-03T10:00:00+08:00'))
  // The sandbox has its own Object prototype, so compare properties, not objects.
  assert.equal(result.tier, null)
  assert.equal(result.holidayKnown, false)
  assert.equal(result.year, 2028)
  assert.equal(buildLabel({ phase: 'ready', tier: result.tier, amountText: '38' }, tzh), '充值余额 38')
})

test('effect lifecycle: loads through account remote, refreshes sidebar and unhooks timers', async () => {
  const savedWindow = sandbox.window
  const savedDocument = sandbox.document
  const listeners = new Map()
  const onHandlers = new Map()
  const eventTarget = {
    addEventListener(type, fn) { listeners.set(type, fn) },
    removeEventListener(type, fn) { if (listeners.get(type) === fn) listeners.delete(type) },
  }
  sandbox.window = { ...sandbox.window, ...eventTarget }
  sandbox.document = { ...eventTarget, visibilityState: 'visible' }
  const dictionaries = new Map()
  const registrations = []
  const injections = []
  const effects = []
  let cleaned = false
  const cleanup = () => {
    if (cleaned) return
    cleaned = true
    for (const fn of effects.splice(0)) fn()
  }
  try {
    let revision = 0
    let metadataSeen
    let calls = 0
    let nextBalance = Promise.resolve({
      ok: true,
      value: {
        status: 'ready',
        value: [{ currency: 'CNY', balance: '38.009', type: 'cash' }],
        bonusWallets: [{ currency: 'CNY', balance: '5.00' }],
      },
    })
    const ctx = {
      slots: {
        inject(name, factory) {
          const dispose = factory()
          injections.push({ name, dispose })
          return dispose
        },
        register(options, component) {
          let active = true
          const entry = { options, component, get active() { return active } }
          registrations.push(entry)
          return () => { active = false }
        },
      },
      locale: {
        register(ns, value) { dictionaries.set(ns, value); revision++; return () => dictionaries.delete(ns) },
        bind(ns) {
          const t = (key, params) => translator(dictionaries.get(ns)?.['zh'] ?? {})(key, params)
          return t
        },
        getSnapshot() { return { revision, active: 'zh-CN' } },
        subscribe(fn) { return () => {} },
      },
      remote: {
        account: {
          async getBalance(meta) { calls++; metadataSeen = meta; return nextBalance },
        },
      },
      get(name) {
        if (name === 'accountUi') return { clientMetadata(locale) { return { version: 'test-1', locale, timezoneOffsetSeconds: -28800 } } }
      },
      on(name, fn) { onHandlers.set(name, fn); return () => { onHandlers.delete(name) } },
      effect(fn) { effects.push(fn()) },
    }
    const dispose = plugin.apply(ctx)
    void dispose
    await new Promise(resolve => setImmediate(resolve))
    await new Promise(resolve => setImmediate(resolve))
    assert.ok(dictionaries.has('dsh-account-balance'))
    const sidebar = registrations.find(entry => entry.options.name === 'sidebar.panellist')
    assert.ok(sidebar, 'sidebar row registered')
    assert.equal(sidebar.options.id, 'dsh-account-balance')
    assert.match(sidebar.options.label(), /^充值余额（[峰谷]）38$/)
    assert.equal(calls, 1)
    assert.equal(metadataSeen.version, 'test-1')
    assert.equal(metadataSeen.locale, 'zh-CN')
    assert.equal(registrations.find(entry => entry.options.name === 'main').options.key, 'dsh-account-balance')
    assert.ok(injections.some(entry => entry.name === 'sidebar.panellist'))

    // A forced refresh replaces the sidebar registration, so the host re-reads its label.
    nextBalance = Promise.resolve({ ok: false, error: new Error('offline') })
    listeners.get('focus')()
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(calls, 1, 'rapid focus events reuse the fresh result')
    onHandlers.get('account-ui/refresh')()
    await new Promise(resolve => setImmediate(resolve))
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(calls, 2)
    assert.equal(sidebar.active, false)
    const replacement = registrations.filter(entry => entry.options.name === 'sidebar.panellist').at(-1)
    assert.notEqual(replacement, sidebar)
    assert.match(replacement.options.label(), /^充值余额（[峰谷]）—$/)

    // A ready response with an empty wallet list must stay unavailable rather
    // than reappearing as ¥0.00 in the amount or as "0" in the sidebar.
    nextBalance = Promise.resolve({ ok: true, value: { status: 'ready', value: [], bonusWallets: [] } })
    onHandlers.get('account-ui/refresh')()
    await new Promise(resolve => setImmediate(resolve))
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(calls, 3)
    const missing = registrations.filter(entry => entry.options.name === 'sidebar.panellist').at(-1)
    assert.match(missing.options.label(), /^充值余额（[峰谷]）—$/)
    assert.equal(missing.options.label().endsWith('0'), false)

    // A valid, explicitly reported zero is still allowed.
    nextBalance = Promise.resolve({ ok: true, value: { status: 'ready', value: [{ currency: 'CNY', balance: '0.00' }], bonusWallets: [] } })
    onHandlers.get('account-ui/refresh')()
    await new Promise(resolve => setImmediate(resolve))
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(calls, 4)
    const actualZero = registrations.filter(entry => entry.options.name === 'sidebar.panellist').at(-1)
    assert.match(actualZero.options.label(), /^充值余额（[峰谷]）0$/)

    cleanup()
    assert.equal(actualZero.active, false)
    assert.equal(listeners.has('focus'), false)
    assert.equal(listeners.has('visibilitychange'), false)
  } finally {
    cleanup()
    sandbox.window = savedWindow
    sandbox.document = savedDocument
  }
})

test('refresh interval accepts only whole minutes from 1 through 1440', () => {
  const accepted = new Map([
    ['1', 1], [' 5 ', 5], ['05', 5], ['60', 60], ['1440', 1440], [1, 1], [90, 90],
  ])
  for (const [input, expected] of accepted) assert.equal(parseRefreshMinutes(input), expected, String(input))
  for (const input of ['', '   ', '0', '000', '-1', '1.5', '1e1', '5min', '1441', '999999999999999999999', 0, -5, 1.5, NaN, Infinity, null, undefined, true, {}]) {
    assert.equal(parseRefreshMinutes(input), null, String(input))
  }
  assert.equal(DEFAULT_REFRESH_MINUTES, 1)
  assert.equal(MIN_REFRESH_MINUTES, 1)
  assert.equal(MAX_REFRESH_MINUTES, 1440)
})

test('refresh setting uses one own storage key and tolerates bad or blocked storage', () => {
  assert.equal(REFRESH_STORAGE_KEY, 'dsh-account-balance:refresh-minutes:v1')
  const values = new Map()
  const storage = {
    getItem(key) { return values.has(key) ? values.get(key) : null },
    setItem(key, value) { values.set(key, String(value)) },
  }
  assert.equal(readRefreshMinutes(storage), 1)
  for (const bad of ['', '0', '1441', 'abc', '2.5']) {
    values.set(REFRESH_STORAGE_KEY, bad)
    assert.equal(readRefreshMinutes(storage), 1, bad)
  }
  assert.equal(writeRefreshMinutes(storage, 5), true)
  assert.deepEqual([...values], [[REFRESH_STORAGE_KEY, '5']])
  assert.equal(readRefreshMinutes(storage), 5)
  assert.equal(writeRefreshMinutes(null, 5), false)
  assert.equal(writeRefreshMinutes({}, 5), false)

  const blockedRead = { getItem() { throw new Error('blocked') } }
  assert.equal(readRefreshMinutes(blockedRead), 1)
  const blockedWrite = { getItem() { return null }, setItem() { throw new Error('quota') } }
  assert.equal(writeRefreshMinutes(blockedWrite, 5), false)
  const ignoredWrite = { getItem() { return 'old' }, setItem() {} }
  assert.equal(writeRefreshMinutes(ignoredWrite, 5), false)
  assert.equal(readRefreshMinutes({ getItem() { return '7' }, setItem() { throw new Error('blocked') } }), 7)
})

test('copy shows the chosen interval and never promises a fixed 15-second or 60-second refresh', () => {
  for (const dictionary of [zh, en]) {
    assert.match(dictionary['tier.coverage'], /\{minutes\}/)
    assert.equal(dictionary['tier.coverage'].includes('15 秒'), false)
    assert.equal(dictionary['tier.coverage'].includes('15 seconds'), false)
    assert.equal(dictionary['tier.coverage'].includes('60'), false)
    assert.match(dictionary['schedule.saved'], /\{minutes\}/)
    assert.match(dictionary['schedule.sessionOnly'], /\{minutes\}/)
    assert.match(dictionary['schedule.unsaved'], /\{minutes\}/)
    assert.ok(dictionary['schedule.hint'].length > 0)
    assert.equal(dictionary['schedule.sessionOnly'].includes('1 minute'), false)
    assert.equal(dictionary['schedule.invalid'].includes('1440'), true)
  }
})

test('saved interval restarts one timer, refreshes balance and tier together, and cleans up', async () => {
  const savedWindow = sandbox.window
  const savedDocument = sandbox.document
  const realDate = sandbox.Date
  const realSetInterval = sandbox.setInterval
  const realClearInterval = sandbox.clearInterval
  let nowMs = new realDate('2026-12-28T10:00:00+08:00').getTime() // Monday peak in Beijing
  class FakeDate extends realDate {
    constructor(...args) { if (args.length === 0) super(nowMs); else super(...args) }
    static now() { return nowMs }
  }
  const listeners = new Map()
  const onHandlers = new Map()
  const eventTarget = {
    addEventListener(type, fn) { listeners.set(type, fn) },
    removeEventListener(type, fn) { if (listeners.get(type) === fn) listeners.delete(type) },
  }
  const stored = new Map()
  let blockWrites = false
  const storage = {
    getItem(key) { return stored.has(key) ? stored.get(key) : null },
    setItem(key, value) { if (blockWrites) throw new Error('quota'); stored.set(key, String(value)) },
  }
  sandbox.window = { ...savedWindow, ...eventTarget, localStorage: storage }
  sandbox.document = { ...eventTarget, visibilityState: 'visible' }
  sandbox.Date = FakeDate
  let nextTimerId = 1
  const timers = new Map()
  sandbox.setInterval = (fn, ms) => { const id = nextTimerId++; timers.set(id, { fn, ms }); return id }
  sandbox.clearInterval = id => { timers.delete(id) }
  stored.set(REFRESH_STORAGE_KEY, '7')
  const registrations = []
  const effects = []
  let calls = 0
  let revision = 0
  const dictionaries = new Map()
  const cleanup = () => { for (const fn of effects.splice(0)) fn() }
  const flush = async () => {
    await new Promise(resolve => setImmediate(resolve))
    await new Promise(resolve => setImmediate(resolve))
  }
  try {
    const ctx = {
      slots: {
        inject(name, factory) { return factory() },
        register(options, component) { registrations.push({ options, component }); return () => {} },
      },
      locale: {
        register(ns, value) { dictionaries.set(ns, value); revision++; return () => dictionaries.delete(ns) },
        bind(ns) { return (key, params) => translator(dictionaries.get(ns)?.['zh'] ?? {})(key, params) },
        getSnapshot() { return { revision, active: 'zh-CN' } },
        subscribe() { return () => {} },
      },
      remote: { account: { async getBalance() {
        calls++
        return { ok: true, value: { status: 'ready', value: [{ currency: 'CNY', balance: '37.25' }], bonusWallets: [] } }
      } } },
      get() { return undefined },
      on(name, fn) { onHandlers.set(name, fn); return () => onHandlers.delete(name) },
      effect(fn) { effects.push(fn()) },
    }
    const controls = plugin.apply(ctx)
    await flush()
    assert.equal(calls, 1)
    assert.equal(controls.getState().intervalMinutes, 7, 'reads the saved setting')
    assert.equal(controls.getState().tier, 'peak')
    assert.deepEqual([...timers.values()].map(timer => timer.ms), [7 * 60_000])

    // The single periodic timer must refresh the official balance and recompute the tier.
    nowMs = new realDate('2026-12-28T12:30:00+08:00').getTime() // Monday lunch off-peak
    timers.values().next().value.fn()
    await flush()
    assert.equal(calls, 2)
    assert.equal(controls.getState().tier, 'offpeak')
    assert.equal(controls.getState().amountText, '37.25')
    assert.equal(controls.getState().fetchedAt, nowMs)

    // Invalid input changes neither the live setting nor storage nor the timer.
    const timerBeforeInvalid = [...timers.keys()]
    for (const invalid of ['', '0', '1441', '2.5', 'abc']) {
      const result = controls.saveRefreshMinutes(invalid)
      assert.equal(result.ok, false)
      assert.equal(controls.getState().intervalMinutes, 7)
      assert.deepEqual([...timers.keys()], timerBeforeInvalid)
      assert.equal(stored.get(REFRESH_STORAGE_KEY), '7')
    }
    assert.equal(calls, 2)

    const saved = controls.saveRefreshMinutes(' 3 ')
    assert.deepEqual({ ...saved }, { ok: true, minutes: 3, persisted: true })
    assert.equal(controls.getState().intervalMinutes, 3)
    assert.equal(controls.getState().scheduleStatus, 'saved')
    assert.equal(stored.get(REFRESH_STORAGE_KEY), '3')
    assert.equal(timers.size, 1, 'the old timer was cleared before installing the new one')
    assert.equal(timers.values().next().value.ms, 3 * 60_000)
    assert.equal(calls, 3, 'saving refreshes once immediately')
    await flush()
    assert.equal(controls.getState().phase, 'ready')

    timers.values().next().value.fn()
    await flush()
    assert.equal(calls, 4)

    // A blocked write applies for this session but says so honestly.
    blockWrites = true
    const sessionOnly = controls.saveRefreshMinutes(2)
    assert.deepEqual({ ...sessionOnly }, { ok: true, minutes: 2, persisted: false })
    assert.equal(controls.getState().intervalMinutes, 2)
    assert.equal(controls.getState().scheduleStatus, 'sessionOnly')
    assert.equal(stored.get(REFRESH_STORAGE_KEY), '3')
    assert.equal(timers.size, 1)
    assert.equal(timers.values().next().value.ms, 2 * 60_000)
    await flush()

    assert.ok(registrations.some(entry => entry.options.name === 'main'))
    cleanup()
    assert.equal(timers.size, 0)
    assert.equal(listeners.has('focus'), false)
    assert.equal(listeners.has('visibilitychange'), false)
    assert.equal(onHandlers.size, 0)
  } finally {
    cleanup()
    sandbox.window = savedWindow
    sandbox.document = savedDocument
    sandbox.Date = realDate
    sandbox.setInterval = realSetInterval
    sandbox.clearInterval = realClearInterval
  }
})
