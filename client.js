window.__ModuleLoader__.load({
  id: 'dsh-account-balance',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const PANEL_ID = 'dsh-account-balance'
    const NS = 'dsh-account-balance'
    const REFRESH_STORAGE_KEY = 'dsh-account-balance:refresh-minutes:v1'
    const DEFAULT_REFRESH_MINUTES = 1
    const MIN_REFRESH_MINUTES = 1
    const MAX_REFRESH_MINUTES = 1440
    const FOCUS_REFRESH_GAP = 10_000
    const REQUEST_TIMEOUT = 18_000

    // 国务院办公厅公布的放假安排（含与周末连休的日期，不含调休上班的周末）。
    // 定价规则以周一至周五为工作日，所以调休上班的周六、周日仍然是谷时。
    const HOLIDAY_RANGES = {
      2026: [
        ['2026-01-01', '2026-01-03'],
        ['2026-02-15', '2026-02-23'],
        ['2026-04-04', '2026-04-06'],
        ['2026-05-01', '2026-05-05'],
        ['2026-06-19', '2026-06-21'],
        ['2026-09-25', '2026-09-27'],
        ['2026-10-01', '2026-10-07'],
      ],
      2027: [
        ['2027-01-01', '2027-01-03'],
        ['2027-02-05', '2027-02-13'],
        ['2027-04-03', '2027-04-05'],
        ['2027-05-01', '2027-05-05'],
        ['2027-06-09', '2027-06-09'],
        ['2027-09-15', '2027-09-15'],
        ['2027-10-01', '2027-10-07'],
      ],
    }

    const HOLIDAYS = new Set()
    for (const ranges of Object.values(HOLIDAY_RANGES)) {
      for (const [start, end] of ranges) {
        const [sy, sm, sd] = start.split('-').map(Number)
        const [ey, em, ed] = end.split('-').map(Number)
        const cursor = new Date(Date.UTC(sy, sm - 1, sd))
        const last = Date.UTC(ey, em - 1, ed)
        while (cursor.getTime() <= last) {
          HOLIDAYS.add(cursor.toISOString().slice(0, 10))
          cursor.setUTCDate(cursor.getUTCDate() + 1)
        }
      }
    }

    const shanghaiClock = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })

    /** @param {Date} date @returns {{tier:'peak'|'offpeak'|null, holidayKnown:boolean, year:number}} */
    function computeTier(date) {
      const parts = {}
      for (const part of shanghaiClock.formatToParts(date)) parts[part.type] = part.value
      const year = Number(parts.year)
      if (!Object.prototype.hasOwnProperty.call(HOLIDAY_RANGES, year)) {
        return { tier: null, holidayKnown: false, year }
      }
      const dateKey = `${parts.year}-${parts.month}-${parts.day}`
      const minutes = Number(parts.hour) * 60 + Number(parts.minute)
      const weekday = parts.weekday === 'Mon' || parts.weekday === 'Tue' || parts.weekday === 'Wed'
        || parts.weekday === 'Thu' || parts.weekday === 'Fri'
      const peakWindow = (minutes >= 9 * 60 && minutes < 12 * 60)
        || (minutes >= 14 * 60 && minutes < 18 * 60)
      const peak = weekday && !HOLIDAYS.has(dateKey) && peakWindow
      return { tier: peak ? 'peak' : 'offpeak', holidayKnown: true, year }
    }

    /**
     * Parse the official account amount grammar (-.5, 1e+3 and 0E-16 included)
     * as decimal digits, without ever converting the money value to a float.
     * @returns {{negative:boolean, zero:boolean, whole:string, fraction:string}|null}
     */
    function parseDecimal(value) {
      const match = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/.exec(String(value).trim())
      if (!match) return null
      const integer = match[2] || ''
      const fraction = match[3] !== undefined ? match[3] : (match[4] || '')
      const exponent = match[5] === undefined ? 0 : Number(match[5])
      if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > 10000) return null
      let digits = (integer + fraction).replace(/^0+/, '')
      if (!digits) return { negative: false, zero: true, whole: '0', fraction: '' }
      digits = digits.replace(/0+$/, '')
      let point = integer.length + exponent - ((integer + fraction).length - (integer + fraction).replace(/^0+/, '').length)
      let whole
      let decimal
      if (point <= 0) {
        whole = '0'
        decimal = '0'.repeat(-point) + digits
      } else if (point >= digits.length) {
        whole = digits + '0'.repeat(point - digits.length)
        decimal = ''
      } else {
        whole = digits.slice(0, point)
        decimal = digits.slice(point)
      }
      return { negative: match[1] === '-', zero: false, whole, fraction: decimal }
    }

    /**
     * Format a decimal amount without converting it to a binary float.
     * Extra fractional digits beyond maxFractionDigits are truncated (not rounded).
     * @returns {string|null} null when value is not a valid decimal amount
     */
    function formatDecimal(value, { minFractionDigits = 0, maxFractionDigits = 2 } = {}) {
      const parsed = parseDecimal(value)
      if (!parsed) return null
      let fraction = parsed.fraction.slice(0, maxFractionDigits)
      if (fraction.length < minFractionDigits) fraction = fraction.padEnd(minFractionDigits, '0')
      while (fraction.length > minFractionDigits && fraction.endsWith('0')) fraction = fraction.slice(0, -1)
      const sign = parsed.negative && !parsed.zero && /[1-9]/.test(fraction) ? '-' : ''
      const grouped = parsed.whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
      return sign + grouped + (fraction ? '.' + fraction : '')
    }

    /**
     * Format a wallet using the official balance display conventions:
     * truncate to two places; a non-zero positive sub-cent amount is "<0.01",
     * and a negative sub-cent amount is "-0.01" rather than a misleading zero.
     */
    function formatWalletAmount(wallet, compact) {
      if (!wallet || typeof wallet.balance !== 'string') return null
      const parsed = parseDecimal(wallet.balance)
      if (!parsed) return null
      const currency = typeof wallet.currency === 'string' ? wallet.currency : ''
      const symbol = currency === 'CNY' ? '¥' : currency === 'USD' ? '$' : ''
      const prefix = compact && currency === 'CNY' ? '' : symbol
      const suffix = symbol ? '' : (currency ? ' ' + currency : '')
      if (parsed.zero) return prefix + '0' + (compact ? '' : '.00') + suffix
      const tiny = parsed.whole === '0' && !/[1-9]/.test(parsed.fraction.slice(0, 2))
      if (tiny) {
        if (parsed.negative) return '-'.concat(prefix, '0.01', suffix)
        return '<'.concat(prefix, '0.01', suffix)
      }
      const rawAbs = parsed.whole + (parsed.fraction ? '.' + parsed.fraction : '')
      const number = formatDecimal(rawAbs, compact
        ? { maxFractionDigits: 2 }
        : { minFractionDigits: 2, maxFractionDigits: 2 })
      return (parsed.negative ? '-' : '') + prefix + number + suffix
    }

    /** Compact amount used in the narrow sidebar row; null means no readable amount. */
    function compactAmount(wallet) {
      return formatWalletAmount(wallet, true)
    }

    /** Amount with currency symbol and two places, for the detail page. */
    function moneyAmount(wallet) {
      return formatWalletAmount(wallet, false)
    }

    function primaryWallet(wallets) {
      if (!Array.isArray(wallets) || wallets.length === 0) return null
      return wallets.find(wallet => wallet && wallet.currency === 'CNY') || wallets.find(Boolean) || null
    }

    /** Accept a whole number of minutes from 1 through 1440, or report null. */
    function parseRefreshMinutes(value) {
      const text = typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : ''
      if (!/^\d+$/.test(text)) return null
      const minutes = Number(text)
      return Number.isSafeInteger(minutes) && minutes >= MIN_REFRESH_MINUTES && minutes <= MAX_REFRESH_MINUTES
        ? minutes
        : null
    }

    function getBrowserStorage() {
      try {
        return typeof window !== 'undefined' ? window.localStorage : undefined
      } catch (_error) {
        return undefined
      }
    }

    /** Only this plugin's own interval key is read; bad or blocked storage falls back to 1 minute. */
    function readRefreshMinutes(storage) {
      try {
        if (!storage || typeof storage.getItem !== 'function') return DEFAULT_REFRESH_MINUTES
        return parseRefreshMinutes(storage.getItem(REFRESH_STORAGE_KEY)) ?? DEFAULT_REFRESH_MINUTES
      } catch (_error) {
        return DEFAULT_REFRESH_MINUTES
      }
    }

    function writeRefreshMinutes(storage, minutes) {
      try {
        if (!storage || typeof storage.setItem !== 'function' || typeof storage.getItem !== 'function') return false
        storage.setItem(REFRESH_STORAGE_KEY, String(minutes))
        return storage.getItem(REFRESH_STORAGE_KEY) === String(minutes)
      } catch (_error) {
        return false
      }
    }

    function isNonZeroWallet(wallet) {
      const parsed = wallet && parseDecimal(wallet.balance)
      return Boolean(parsed && !parsed.zero)
    }

    function cleanWallets(value) {
      if (!Array.isArray(value)) return []
      return value.filter(wallet => wallet && typeof wallet === 'object' && typeof wallet.balance === 'string' && parseDecimal(wallet.balance) !== null)
    }

    /**
     * Convert one account remote result into renderable balance data. In
     * particular, a nominally ready response with no valid wallet is missing
     * data, never an actual zero balance. Only an explicit zero balance is 0.
     */
    function interpretBalanceResult(result) {
      const missing = phase => ({ phase, wallets: [], bonusWallets: [], amountText: null })
      if (!result || !result.ok) return missing('error')
      const balance = result.value
      if (balance === null || balance === undefined) return missing('unavailable')
      if (balance.status !== 'ready') return missing('error')
      const wallets = cleanWallets(balance.value)
      if (wallets.length === 0) return missing('unavailable')
      const primary = primaryWallet(wallets)
      const amountText = compactAmount(primary)
      if (amountText === null) return missing('unavailable')
      return {
        phase: 'ready', wallets, bonusWallets: cleanWallets(balance.bonusWallets), amountText,
      }
    }

    /**
     * Build the complete sidebar label from a state snapshot. The host only reads
     * this thunk when the sidebar store is refreshed, so apply() remounts the entry
     * whenever the returned string changes.
     */
    function buildLabel(state, t) {
      const tier = state.tier ? t('tier.' + state.tier) : null
      if (tier) {
        if (state.phase === 'loading') return t('label.loadingWithTier', { tier })
        if (state.phase === 'ready') return t('label.withTier', { tier, amount: state.amountText })
        return t('label.unavailableWithTier', { tier })
      }
      if (state.phase === 'loading') return t('label.loading')
      if (state.phase === 'ready') return t('label.ready', { amount: state.amountText })
      return t('label.unavailable')
    }

    // Color only the words that name a billing tier, leaving the surrounding
    // copy in the host's primary ink. The English alternatives precede "peak"
    // so "off-peak" is one green word rather than green "off-" + red "peak".
    const TIER_WORDS = /(峰|谷|\b(?:Off-peak|off-peak|Peak|peak)\b)/g

    /** Split copy into plain and tone-bearing runs without losing any text. */
    function splitTierText(text) {
      return String(text).split(TIER_WORDS).filter(Boolean).map(part => ({
        text: part,
        tone: part === '峰' || part === 'Peak' || part === 'peak'
          ? 'peak'
          : part === '谷' || part === 'Off-peak' || part === 'off-peak'
            ? 'offpeak'
            : null,
      }))
    }

    /** Render copy with semantic tone spans; its textContent remains unchanged. */
    function renderTierText(text, keyPrefix) {
      return splitTierText(text).map((part, index) => part.tone
        ? h('span', { key: keyPrefix + '-' + index, className: 'dshab-tier--' + part.tone }, part.text)
        : part.text)
    }

    function withTimeout(promise, ms) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timeout')), ms)
        Promise.resolve(promise).then(
          value => { clearTimeout(timer); resolve(value) },
          error => { clearTimeout(timer); reject(error) },
        )
      })
    }

    function formatRefreshTime(timestamp, localeId) {
      try {
        return new Intl.DateTimeFormat(localeId || 'zh-CN', {
          timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
        }).format(new Date(timestamp))
      } catch (_error) {
        const parts = shanghaiClock.formatToParts(new Date(timestamp))
        const pick = type => parts.find(part => part.type === type)?.value || ''
        return pick('hour') + ':' + pick('minute')
      }
    }

    const zh = {
      'label.withTier': '充值余额（{tier}）{amount}',
      'label.loadingWithTier': '充值余额（{tier}）…',
      'label.unavailableWithTier': '充值余额（{tier}）—',
      'label.loading': '充值余额…',
      'label.ready': '充值余额 {amount}',
      'label.unavailable': '充值余额 —',
      'tier.peak': '峰',
      'tier.offpeak': '谷',
      'tier.peakLabel': '峰时',
      'tier.offpeakLabel': '谷时',
      'tier.peakDesc': '费率较高',
      'tier.offpeakDesc': '费率较低',
      'tier.unknown': '时段待判定',
      'panel.title': '账号余额',
      'panel.subtitle': 'DeepSeek 账号 · 余额来自官方接口，峰谷按北京时间估算',
      'balance.label': '充值余额',
      'balance.loading': '正在读取账号余额…',
      'balance.errorTitle': '暂时读不到余额',
      'balance.errorHint': '暂时没能读取余额，目前不显示旧金额。请稍后点「立即刷新」重试；峰谷仍按内置规则估算。',
      'balance.unavailable': '当前没有可用的账号余额信息',
      'balance.unavailableHint': 'DeepSeek 账号未登录、余额数据缺失或账号服务暂不可用。请稍后刷新重试。',
      'balance.gift': '赠金余额',
      'balance.refresh': '立即刷新',
      'balance.refreshing': '刷新中…',
      'balance.updated': '更新于 {time}',
      'balance.footnote': '侧栏仅显示充值余额，不含赠金余额；超出两位的小数直接舍去，不足 0.01 的正数显示为 <0.01。',
      'balance.announceRefreshing': '正在刷新余额。',
      'balance.announceUpdated': '余额已更新：{amount}。',
      'balance.announceError': '余额刷新失败，目前不显示旧金额。',
      'tier.heading': '当前时段',
      'tier.rule': '周一至周五（不含法定节假日）9:00–12:00、14:00–18:00 为峰时；其余时间及周末、法定节假日全天为谷时。',
      'tier.unsupported': '{year} 年的法定节假日安排尚未收录，因此暂时无法判断峰谷。',
      'tier.coverage': '已收录 2026–2027 年节假日安排；余额与峰谷时段每 {minutes} 分钟一起刷新，峰谷按内置规则估算，仅供参考，实际计费以 DeepSeek 官方为准。',
      'schedule.heading': '自动刷新',
      'schedule.every': '每',
      'schedule.unit': '分钟',
      'schedule.save': '保存',
      'schedule.inputLabel': '自动刷新间隔（分钟）',
      'schedule.hint': '余额和峰谷时段共用这个间隔，切回窗口时也会按需补刷。输入 1–1440 的整数；保存后重新计时并立即刷新一次。',
      'schedule.saved': '已设置为每 {minutes} 分钟自动刷新余额和峰谷时段。',
      'schedule.sessionOnly': '已设置为每 {minutes} 分钟刷新，但无法保存此设置；重启 DSH 后可能恢复为上次保存的值。',
      'schedule.unsaved': '输入尚未保存；当前仍每 {minutes} 分钟刷新一次。',
      'schedule.invalid': '请输入 1–1440 之间的整数分钟数（例如 5），未保存任何更改。',
    }

    const en = {
      'label.withTier': 'Topped-up ({tier}) {amount}',
      'label.loadingWithTier': 'Topped-up ({tier}) …',
      'label.unavailableWithTier': 'Topped-up ({tier}) —',
      'label.loading': 'Topped-up …',
      'label.ready': 'Topped-up {amount}',
      'label.unavailable': 'Topped-up —',
      'tier.peak': 'Peak',
      'tier.offpeak': 'Off-peak',
      'tier.peakLabel': 'Peak',
      'tier.offpeakLabel': 'Off-peak',
      'tier.peakDesc': 'higher rate',
      'tier.offpeakDesc': 'lower rate',
      'tier.unknown': 'Tier unavailable',
      'panel.title': 'Account balance',
      'panel.subtitle': 'DeepSeek account · balance from the official API, tier estimated from Beijing time',
      'balance.label': 'Topped-up balance',
      'balance.loading': 'Reading your account balance…',
      'balance.errorTitle': 'Balance is unavailable right now',
      'balance.errorHint': 'Your balance could not be loaded, so no previous amount is shown. Try Refresh now again in a moment; the tier still follows the built-in schedule.',
      'balance.unavailable': 'No account balance information is available',
      'balance.unavailableHint': 'You may be signed out of DeepSeek, the balance data may be missing, or the account service may be unavailable. Try refreshing again shortly.',
      'balance.gift': 'Granted balance',
      'balance.refresh': 'Refresh now',
      'balance.refreshing': 'Refreshing…',
      'balance.updated': 'Updated at {time}',
      'balance.footnote': 'The sidebar shows topped-up balance only, not granted balance. Digits after two decimal places are dropped; a positive amount below 0.01 is shown as <0.01.',
      'balance.announceRefreshing': 'Refreshing your balance.',
      'balance.announceUpdated': 'Balance updated: {amount}.',
      'balance.announceError': 'Balance refresh failed. No previous amount is shown.',
      'tier.heading': 'Current tier',
      'tier.rule': 'Peak is Monday–Friday (excluding statutory holidays) 09:00–12:00 and 14:00–18:00 Beijing time. All other times, weekends and statutory holidays are off-peak.',
      'tier.unsupported': 'Statutory holidays for {year} have not been added yet, so the tier cannot be determined.',
      'tier.coverage': 'Holiday data covers 2026–2027. Balance and tier refresh together every {minutes} minutes; the tier is estimated from built-in rules, for reference only. DeepSeek’s official billing applies.',
      'schedule.heading': 'Automatic refresh',
      'schedule.every': 'Every',
      'schedule.unit': 'minutes',
      'schedule.save': 'Save',
      'schedule.inputLabel': 'Automatic refresh interval in minutes',
      'schedule.hint': 'Balance and tier share this interval; returning to the window may also refresh if due. Enter a whole number from 1 to 1440. Saving restarts the countdown and refreshes once now.',
      'schedule.saved': 'Automatic balance and tier refresh is now set to every {minutes} minute(s).',
      'schedule.sessionOnly': 'Refresh is set to every {minutes} minute(s), but the setting could not be saved. DSH may return to the previously saved setting after a restart.',
      'schedule.unsaved': 'Your input has not been saved; refresh is still every {minutes} minute(s).',
      'schedule.invalid': 'Enter a whole number of minutes from 1 to 1440 (for example, 5). No changes were saved.',
    }

    const CSS = `
.dshab-page {
  height: 100%;
  overflow: auto;
  box-sizing: border-box;
  padding: 20px 24px 48px;
  color: var(--dsw-alias-label-primary);
  font-family: var(--ds-font-family, inherit);
  background: transparent;
}
.dshab-container { width: 100%; max-width: 640px; }
.dshab-title { margin: 0; font-size: 18px; line-height: 26px; font-weight: 600; }
.dshab-subtitle { margin: 2px 0 0; color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 20px; }
.dshab-card {
  display: flex;
  flex-direction: column;
  gap: 0;
  margin-top: 20px;
  padding: 18px 20px;
  box-sizing: border-box;
  border: 0.5px solid var(--dsw-alias-settings-card-stroke);
  border-radius: var(--dsw-radius-xl);
  background: var(--dsw-alias-settings-card-fill);
}
.dshab-label { color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 22px; }
.dshab-amounts { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 20px; margin-top: 4px; }
.dshab-amount {
  color: var(--dsw-alias-label-primary);
  font-size: 30px;
  line-height: 40px;
  font-weight: 600;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
}
.dshab-gift {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
  margin-top: 14px;
  padding-top: 12px;
  border-top: 0.5px solid var(--dsw-alias-border-l2);
  font-size: 13px;
  line-height: 22px;
}
.dshab-giftValue { color: var(--dsw-alias-label-primary); font-variant-numeric: tabular-nums; }
.dshab-state { display: flex; flex-direction: column; gap: 4px; margin-top: 4px; padding: 4px 0; }
.dshab-stateMain { display: flex; align-items: center; gap: 8px; font-size: 15px; line-height: 26px; }
.dshab-stateTitle { color: var(--dsw-alias-label-primary); font-weight: 500; }
.dshab-stateHint { color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 20px; }
.dshab-spinner {
  width: 12px;
  height: 12px;
  box-sizing: border-box;
  flex: none;
  border: 1.5px solid var(--dsw-alias-border-l3);
  border-top-color: var(--dsw-alias-label-primary);
  border-radius: 50%;
  animation: dshab-spin 0.9s linear infinite;
}
@keyframes dshab-spin { to { transform: rotate(360deg); } }
.dshab-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 16px;
  margin-top: 14px;
}
.dshab-updated { color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 20px; font-variant-numeric: tabular-nums; }
.dshab-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 32px;
  padding: 0 12px;
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: var(--dsw-radius-md);
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 13px;
  line-height: 22px;
  cursor: pointer;
}
@media (hover: hover) {
  .dshab-button:hover:not([aria-disabled="true"]) { background: var(--dsw-alias-interactive-bg-hover); }
}
.dshab-button:focus-visible { outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 2px; }
.dshab-button[aria-disabled="true"] { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-interactive-bg-hover); cursor: default; }
.dshab-scheduleForm { display: flex; flex-direction: column; }
.dshab-scheduleRow { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
.dshab-interval { color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 22px; }
.dshab-input {
  width: 68px;
  height: 32px;
  box-sizing: border-box;
  padding: 0 8px;
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: var(--dsw-radius-md);
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 13px;
  line-height: 22px;
  text-align: center;
  font-variant-numeric: tabular-nums;
}
.dshab-input:focus-visible { outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 2px; }
.dshab-input[aria-invalid="true"] { border-color: var(--dsw-alias-label-primary); border-width: 1px; }
.dshab-scheduleFeedback { margin: 12px 0 0; color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 20px; }
.dshab-formError { margin: 12px 0 0; color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 20px; font-weight: 500; }
.dshab-scheduleHint { margin: 6px 0 0; color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 20px; }
.dshab-footnote { margin: 10px 2px 0; color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 20px; }
.dshab-tierRow { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px 16px; }
.dshab-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 9px;
  border-radius: 999px;
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-primary);
  font-size: 12px;
  line-height: 18px;
  font-weight: 500;
}
.dshab-dot { width: 6px; height: 6px; flex: none; border-radius: 50%; background: currentColor; }
.dshab-tier--peak, .dshab-badge--peak {
  color: var(--dsw-alias-state-error-primary, #ec1313);
  color: color-mix(in srgb, var(--dsw-alias-state-error-primary, #ec1313) 55%, var(--dsw-alias-label-primary, #0f1115));
}
.dshab-tier--offpeak, .dshab-badge--offpeak {
  color: var(--dsw-alias-state-success-primary, #22c55e);
  color: color-mix(in srgb, var(--dsw-alias-state-success-primary, #22c55e) 58%, var(--dsw-alias-label-primary, #0f1115));
}
.dshab-badge--unknown { color: var(--dsw-alias-label-primary); }
.dshab-rule { margin: 10px 0 0; color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 20px; }
.dshab-warning { margin: 8px 0 0; color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 20px; }
.dshab-coverage { margin: 4px 0 0; color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 20px; }
.dshab-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
@media (prefers-reduced-motion: reduce) { .dshab-spinner { animation: none; } }
@media (max-width: 480px) {
  .dshab-page { padding: 16px 16px 36px; }
  .dshab-card { padding: 16px; }
  .dshab-amount { font-size: 27px; line-height: 36px; }
}
`

    // The host sidebar accepts only a plain string as its panel label. These
    // scoped rules color the sixth CJK glyph (峰 or 谷 in 充值余额（…）…) without
    // replacing React-owned text nodes or changing the accessible label.
    const SIDEBAR_TIER_CSS = `
button[aria-label^="充值余额（峰）"]:has([data-dsh-panel-entry="${PANEL_ID}"]) > span:nth-child(2):not([id]),
button[aria-label^="充值余额（谷）"]:has([data-dsh-panel-entry="${PANEL_ID}"]) > span:nth-child(2):not([id]) {
  background-image: linear-gradient(90deg, var(--dsw-alias-label-primary) 0, var(--dsw-alias-label-primary) 5em, var(--dshab-sidebar-tone) 5em, var(--dshab-sidebar-tone) 6em, var(--dsw-alias-label-primary) 6em, var(--dsw-alias-label-primary) 100%);
  background-repeat: no-repeat;
  background-size: 100% 100%;
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent !important;
  -webkit-text-fill-color: transparent;
}
button[aria-label^="充值余额（峰）"]:has([data-dsh-panel-entry="${PANEL_ID}"]) > span:nth-child(2):not([id]) {
  --dshab-sidebar-tone: var(--dsw-alias-state-error-primary, #ec1313);
}
button[aria-label^="充值余额（谷）"]:has([data-dsh-panel-entry="${PANEL_ID}"]) > span:nth-child(2):not([id]) {
  --dshab-sidebar-tone: var(--dsw-alias-state-success-primary, #22c55e);
}
@supports (color: color-mix(in srgb, red, blue)) {
  button[aria-label^="充值余额（峰）"]:has([data-dsh-panel-entry="${PANEL_ID}"]) > span:nth-child(2):not([id]) {
    --dshab-sidebar-tone: color-mix(in srgb, var(--dsw-alias-state-error-primary, #ec1313) 55%, var(--dsw-alias-label-primary, #0f1115));
  }
  button[aria-label^="充值余额（谷）"]:has([data-dsh-panel-entry="${PANEL_ID}"]) > span:nth-child(2):not([id]) {
    --dshab-sidebar-tone: color-mix(in srgb, var(--dsw-alias-state-success-primary, #22c55e) 58%, var(--dsw-alias-label-primary, #0f1115));
  }
}
@media (forced-colors: active) {
  button[aria-label^="充值余额（峰）"]:has([data-dsh-panel-entry="${PANEL_ID}"]) > span:nth-child(2):not([id]),
  button[aria-label^="充值余额（谷）"]:has([data-dsh-panel-entry="${PANEL_ID}"]) > span:nth-child(2):not([id]) {
    background-image: none;
    color: CanvasText !important;
    -webkit-text-fill-color: CanvasText;
  }
}
`

    function BalanceIcon() {
      return h(React.Fragment, null,
        h('style', { 'data-dsh-account-balance-sidebar-colors': 'true' }, SIDEBAR_TIER_CSS),
        h('svg', {
          width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
          strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
          'aria-hidden': 'true', focusable: 'false', 'data-dsh-panel-entry': PANEL_ID,
        },
        h('path', { d: 'M4 7.5A2.5 2.5 0 0 1 6.5 5h10A2.5 2.5 0 0 1 19 7.5V8h1.5A1.5 1.5 0 0 1 22 9.5v5a1.5 1.5 0 0 1-1.5 1.5H19v.5a2.5 2.5 0 0 1-2.5 2.5h-10A2.5 2.5 0 0 1 4 16.5v-9Z' }),
        h('path', { d: 'M19 11h2.5v4H19a2 2 0 0 1 0-4Z' }),
        h('circle', { cx: 20, cy: 13, r: 0.8, fill: 'currentColor', stroke: 'none' }),
        h('path', { d: 'M8 9h6' })))
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-account-balance: dictionaries')
      const t = ctx.locale.bind(NS)
      const getLocale = () => ctx.locale.getSnapshot().active
      const subscribeLocale = listener => ctx.locale.subscribe(listener)
      const listeners = new Set()
      let disposed = false
      let inFlight = null
      let lastStartedAt = 0
      let requestGeneration = 0
      let sidebarReady = false
      let disposeSidebar = null
      let announceCompletion = false
      let timersActive = false
      let refreshTimer = null

      const initialTier = computeTier(new Date())
      let state = Object.freeze({
        phase: 'loading', refreshing: true, wallets: [], bonusWallets: [], amountText: '…',
        fetchedAt: null, tier: initialTier.tier, holidayKnown: initialTier.holidayKnown, year: initialTier.year,
        label: '', announcement: '', intervalMinutes: readRefreshMinutes(getBrowserStorage()), scheduleStatus: 'idle',
      })
      state = Object.freeze({ ...state, label: buildLabel(state, t) })

      function notify() {
        for (const listener of [...listeners]) {
          try { listener() } catch (error) { console.error('[dsh-account-balance] listener failed', error) }
        }
      }

      function commit(patch) {
        const previousLabel = state.label
        const draft = { ...state, ...patch }
        draft.label = patch.label !== undefined ? patch.label : buildLabel(draft, t)
        const next = Object.freeze(draft)
        state = next
        notify()
        if (next.label !== previousLabel) remountSidebar()
      }

      function refreshTier() {
        if (disposed) return
        const previousLabel = state.label
        const info = computeTier(new Date())
        const draft = { ...state, tier: info.tier, holidayKnown: info.holidayKnown, year: info.year }
        draft.label = buildLabel(draft, t)
        if (draft.label === state.label && draft.tier === state.tier && draft.holidayKnown === state.holidayKnown) return
        const next = Object.freeze(draft)
        state = next
        notify()
        if (next.label !== previousLabel) remountSidebar()
      }

      function sidebarOptions() {
        return {
          name: 'sidebar.panellist', id: PANEL_ID, order: 40,
          label: () => state.label,
        }
      }

      function mountSidebar() {
        return ctx.slots.register(sidebarOptions(), BalanceIcon)
      }

      function remountSidebar() {
        if (disposed || !sidebarReady) return
        if (disposeSidebar) disposeSidebar()
        disposeSidebar = mountSidebar()
      }

      const disposeSidebarInjection = ctx.slots.inject('sidebar.panellist', () => {
        sidebarReady = true
        disposeSidebar = mountSidebar()
        return () => {
          sidebarReady = false
          const dispose = disposeSidebar
          disposeSidebar = null
          if (dispose) dispose()
        }
      })

      function BalancePanel() {
        const snapshot = React.useSyncExternalStore(
          listener => { listeners.add(listener); return () => listeners.delete(listener) },
          () => state,
        )
        const localeRevision = React.useSyncExternalStore(subscribeLocale, () => ctx.locale.getSnapshot().revision)
        void localeRevision
        const localeId = getLocale()

        React.useEffect(() => {
          void refresh(false)
        }, [])

        const [draftMinutes, setDraftMinutes] = React.useState(() => String(snapshot.intervalMinutes))
        const [scheduleError, setScheduleError] = React.useState('')
        const submitSchedule = event => {
          if (event && typeof event.preventDefault === 'function') event.preventDefault()
          const result = saveRefreshMinutes(draftMinutes)
          if (!result.ok) {
            setScheduleError(t('schedule.invalid'))
            return
          }
          setDraftMinutes(String(result.minutes))
          setScheduleError('')
        }
        const draftValue = parseRefreshMinutes(draftMinutes)
        const dirtyDraft = draftValue !== null && draftValue !== snapshot.intervalMinutes
        const scheduleFeedback = dirtyDraft
          ? t('schedule.unsaved', { minutes: snapshot.intervalMinutes })
          : snapshot.scheduleStatus === 'saved'
            ? t('schedule.saved', { minutes: snapshot.intervalMinutes })
            : snapshot.scheduleStatus === 'sessionOnly'
              ? t('schedule.sessionOnly', { minutes: snapshot.intervalMinutes })
              : ''

        const tierWord = snapshot.tier ? t('tier.' + snapshot.tier + 'Label') : null
        const tierDesc = snapshot.tier ? t('tier.' + snapshot.tier + 'Desc') : null
        // Defense in depth: a ready snapshot without a readable wallet must not
        // fall through to a fabricated ¥0.00.
        const viewPhase = snapshot.phase === 'ready' && snapshot.wallets.length === 0 ? 'unavailable' : snapshot.phase
        let body
        if (viewPhase === 'ready') {
          const gifts = snapshot.bonusWallets.filter(isNonZeroWallet)
          body = [
            h('div', { key: 'amounts', className: 'dshab-amounts', 'aria-live': 'polite' },
              snapshot.wallets.map((wallet, index) => h('span', { className: 'dshab-amount', key: String(index) + ':' + wallet.currency }, moneyAmount(wallet)))),
            gifts.length > 0 ? h('div', { key: 'gifts', className: 'dshab-gift' },
              h('span', { className: 'dshab-label' }, t('balance.gift')),
              h('span', { className: 'dshab-giftValue' }, gifts.map(moneyAmount).join(' + '))) : null,
          ]
        } else if (viewPhase === 'loading') {
          body = h('div', { className: 'dshab-state', role: 'status', 'aria-live': 'polite' },
            h('div', { className: 'dshab-stateMain' }, h('span', { className: 'dshab-spinner', 'aria-hidden': 'true' }), t('balance.loading')))
        } else if (viewPhase === 'unavailable') {
          body = h('div', { className: 'dshab-state', role: 'status', 'aria-live': 'polite' },
            h('div', { className: 'dshab-stateMain dshab-stateTitle' }, t('balance.unavailable')),
            h('div', { className: 'dshab-stateHint' }, t('balance.unavailableHint')))
        } else {
          body = h('div', { className: 'dshab-state', role: 'alert' },
            h('div', { className: 'dshab-stateMain dshab-stateTitle' }, t('balance.errorTitle')),
            h('div', { className: 'dshab-stateHint' }, renderTierText(t('balance.errorHint'), 'error-hint')))
        }

        const tierBadge = snapshot.tier
          ? h('span', { className: 'dshab-badge dshab-badge--' + snapshot.tier, role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' },
            h('span', { className: 'dshab-dot', 'aria-hidden': 'true' }), tierWord + ' · ' + tierDesc)
          : h('span', { className: 'dshab-badge dshab-badge--unknown', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' }, t('tier.unknown'))

        const tierNotes = [
          h('p', { key: 'rule', className: 'dshab-rule' }, renderTierText(t('tier.rule'), 'rule')),
          snapshot.tier ? null : h('p', { key: 'warning', className: 'dshab-warning', role: 'status' }, renderTierText(t('tier.unsupported', { year: snapshot.year }), 'warning')),
          h('p', { key: 'coverage', className: 'dshab-coverage' }, renderTierText(t('tier.coverage', { minutes: snapshot.intervalMinutes }), 'coverage')),
        ]
        const describedBy = 'dshab-schedule-hint' + (scheduleError ? ' dshab-schedule-error' : '')

        return h('div', { className: 'dshab-page' },
          h('style', null, CSS),
          h('div', { className: 'dshab-container' },
            h('span', { className: 'dshab-sr-only', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' }, snapshot.announcement),
            h('h1', { className: 'dshab-title' }, t('panel.title')),
            h('p', { className: 'dshab-subtitle' }, renderTierText(t('panel.subtitle'), 'subtitle')),
            h('section', { className: 'dshab-card', 'aria-labelledby': 'dshab-balance-title', 'aria-busy': snapshot.refreshing ? 'true' : 'false' },
              h('div', { className: 'dshab-label', id: 'dshab-balance-title' }, t('balance.label')),
              body,
              h('div', { className: 'dshab-actions' },
                h('span', { className: 'dshab-updated' },
                  snapshot.fetchedAt ? t('balance.updated', { time: formatRefreshTime(snapshot.fetchedAt, localeId) }) : ''),
                h('button', {
                  type: 'button', className: 'dshab-button',
                  'aria-disabled': snapshot.refreshing ? 'true' : undefined,
                  onClick: () => { if (!snapshot.refreshing) void refresh(true, true) },
                }, snapshot.refreshing ? t('balance.refreshing') : t('balance.refresh')))),
            h('p', { className: 'dshab-footnote' }, t('balance.footnote')),
            h('section', { className: 'dshab-card', 'aria-labelledby': 'dshab-tier-title' },
              h('div', { className: 'dshab-tierRow' },
                h('span', { className: 'dshab-label', id: 'dshab-tier-title' }, t('tier.heading')),
                tierBadge),
              tierNotes),
            h('section', { className: 'dshab-card', 'aria-labelledby': 'dshab-schedule-title' },
              h('form', { className: 'dshab-scheduleForm', onSubmit: submitSchedule, noValidate: true },
                h('label', { className: 'dshab-label', id: 'dshab-schedule-title', htmlFor: 'dshab-schedule-minutes' }, t('schedule.heading')),
                h('div', { className: 'dshab-scheduleRow' },
                  h('span', { className: 'dshab-interval', 'aria-hidden': 'true' }, t('schedule.every')),
                  h('input', {
                    id: 'dshab-schedule-minutes', className: 'dshab-input', type: 'text', inputMode: 'numeric',
                    autoComplete: 'off', spellCheck: false, value: draftMinutes,
                    'aria-label': t('schedule.inputLabel'),
                    'aria-invalid': scheduleError ? 'true' : undefined,
                    'aria-describedby': describedBy,
                    onChange: event => {
                      setDraftMinutes(event.target.value)
                      if (scheduleError) setScheduleError('')
                    },
                  }),
                  h('span', { className: 'dshab-interval', 'aria-hidden': 'true' }, t('schedule.unit')),
                  h('button', { type: 'submit', className: 'dshab-button' }, t('schedule.save'))),
                scheduleError ? h('p', { id: 'dshab-schedule-error', className: 'dshab-formError', role: 'alert' }, scheduleError) : null,
                !scheduleError && scheduleFeedback ? h('p', { className: 'dshab-scheduleFeedback', role: 'status' }, renderTierText(scheduleFeedback, 'schedule-feedback')) : null,
                h('p', { className: 'dshab-scheduleHint', id: 'dshab-schedule-hint' }, renderTierText(t('schedule.hint'), 'schedule-hint'))))))
      }

      const disposeMain = ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_ID }, BalancePanel))

      function accountMetadata() {
        const active = getLocale()
        try {
          const ui = typeof ctx.get === 'function' ? ctx.get('accountUi') : undefined
          if (ui && typeof ui.clientMetadata === 'function') return ui.clientMetadata(active)
        } catch (_error) { /* use the public client identity below */ }
        const version = (typeof process !== 'undefined' && process.env && process.env.DSH_CLIENT_VERSION) || '0.3.0-rc.5'
        return { version, locale: active, timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60 }
      }

      async function readBalance() {
        const finish = patch => {
          if (disposed) return
          const info = computeTier(new Date())
          const announcement = announceCompletion
            ? t(patch.phase === 'ready' ? 'balance.announceUpdated' : 'balance.announceError',
              patch.phase === 'ready' ? { amount: patch.amountText } : {})
            : state.announcement
          announceCompletion = false
          const draft = {
            ...state, ...patch, refreshing: false,
            fetchedAt: patch.phase === 'ready' ? Date.now() : null,
            tier: info.tier, holidayKnown: info.holidayKnown, year: info.year,
            announcement,
          }
          draft.label = buildLabel(draft, t)
          commit(draft)
        }
        let result
        try {
          result = await withTimeout(ctx.remote.account.getBalance(accountMetadata()), REQUEST_TIMEOUT)
        } catch (_error) {
          finish({ phase: 'error', wallets: [], bonusWallets: [], amountText: null })
          return
        }
        finish(interpretBalanceResult(result))
      }

      function refresh(force, announce = false) {
        if (disposed) return Promise.resolve()
        if (inFlight) {
          if (announce && !announceCompletion) {
            announceCompletion = true
            commit({ announcement: t('balance.announceRefreshing') })
          }
          return inFlight
        }
        const now = Date.now()
        if (!force && now - lastStartedAt < FOCUS_REFRESH_GAP) return Promise.resolve()
        lastStartedAt = now
        const generation = ++requestGeneration
        if (announce) {
          announceCompletion = true
          commit({ refreshing: true, announcement: t('balance.announceRefreshing') })
        } else {
          commit({ refreshing: true })
        }
        const run = readBalance().finally(() => {
          if (generation === requestGeneration) inFlight = null
        })
        inFlight = run
        return run
      }

      function clearRefreshTimer() {
        if (refreshTimer !== null) {
          clearInterval(refreshTimer)
          refreshTimer = null
        }
      }

      function restartRefreshTimer() {
        clearRefreshTimer()
        if (disposed || !timersActive) return
        refreshTimer = setInterval(() => {
          if (!disposed) void refresh(true)
        }, state.intervalMinutes * 60_000)
      }

      /** Validate, apply for this session, persist if possible, and restart the countdown. */
      function saveRefreshMinutes(value) {
        const minutes = parseRefreshMinutes(value)
        if (minutes === null) return { ok: false, minutes: null, persisted: false }
        const persisted = writeRefreshMinutes(getBrowserStorage(), minutes)
        commit({ intervalMinutes: minutes, scheduleStatus: persisted ? 'saved' : 'sessionOnly' })
        restartRefreshTimer()
        void refresh(true)
        return { ok: true, minutes, persisted }
      }

      ctx.effect(() => {
        lastStartedAt = 0
        const onVisibility = () => { if (document.visibilityState === 'visible') void refresh(false) }
        const onFocus = () => { void refresh(false) }
        const onAccountRefresh = () => { void refresh(true) }
        const offLocale = ctx.locale.subscribe(() => refreshTier())
        const offAccountRefresh = ctx.on('account-ui/refresh', onAccountRefresh)
        window.addEventListener('focus', onFocus)
        document.addEventListener('visibilitychange', onVisibility)
        timersActive = true
        restartRefreshTimer()
        void refresh(true)
        return () => {
          disposed = true
          timersActive = false
          requestGeneration++
          inFlight = null
          announceCompletion = false
          clearRefreshTimer()
          window.removeEventListener('focus', onFocus)
          document.removeEventListener('visibilitychange', onVisibility)
          if (typeof offLocale === 'function') offLocale()
          if (typeof offAccountRefresh === 'function') offAccountRefresh()
          if (typeof disposeSidebarInjection === 'function') disposeSidebarInjection()
          if (typeof disposeMain === 'function') disposeMain()
        }
      }, 'dsh-account-balance: account, sidebar, and clock lifetime')

      // Returned for focused lifecycle tests. Cordis ignores an apply() return value.
      return { getState: () => state, saveRefreshMinutes }
    }

    return {
      inject: ['slots', 'locale', 'remote', 'remote.account'],
      apply,
      __test: {
        HOLIDAYS, HOLIDAY_RANGES, computeTier, parseDecimal, formatDecimal, compactAmount, moneyAmount,
        primaryWallet, cleanWallets, interpretBalanceResult, buildLabel, splitTierText, renderTierText, CSS, SIDEBAR_TIER_CSS, BalanceIcon, zh, en,
        REFRESH_STORAGE_KEY, DEFAULT_REFRESH_MINUTES, MIN_REFRESH_MINUTES, MAX_REFRESH_MINUTES,
        parseRefreshMinutes, readRefreshMinutes, writeRefreshMinutes,
      },
    }
  },
})
