import {
  gears,
  cassettes,
  pressures,
  inRange,
  weatherURL,
  fresh,
} from './model.mjs'

const $ = (id) => document.getElementById(id)
const show = (id, on) => ($(id).hidden = !on)
const set = (id, s) => ($(id).textContent = s)
const parse = (str) =>
  /^-?\d+(?:[.,]\d+)?$/.test(str.trim()) ? Number(str.replace(',', '.')) : NaN
const num = (id) => parse($(id).value)
const optional = (id) => ($(id).value.trim() ? num(id) : null)
const cfg = {
  baseF: null,
  baseR: null,
  low: null,
  high: null,
  room: 20,
  where: 'in',
  rings: '50/34',
  cogs: '34',
  mm: 2143,
  rpm: 90,
  speed: 30,
  view: 'kmh',
  weather: null,
}
const storageKey = 'vook-ride-1'
function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(cfg))
  } catch {
    show('storageWarning', true)
  }
}
try {
  const saved = JSON.parse(localStorage.getItem(storageKey))
  if (saved)
    for (const key of Object.keys(cfg)) if (key in saved) cfg[key] = saved[key]
} catch {
  show('storageWarning', true)
}
// Optional local-only first-launch setup. Never replace a saved reference.
const preset = location.hash.match(/^#p=(\d{2,3}),(\d{2,3})$/)
if (preset) {
  if (
    cfg.baseF === null &&
    preset.slice(1).every((p) => inRange(+p, 20, 130))
  ) {
    cfg.baseF = +preset[1]
    cfg.baseR = +preset[2]
    save()
  }
  // Keep the fragment available for Add to Home Screen where supported.
}
for (const k of ['room', 'rpm', 'speed']) $(k).value = cfg[k]
let page = 'tire',
  manual = false,
  request,
  pending = false,
  failed = false
function switcher(id) {
  for (const b of $(id).children) {
    b.setAttribute('aria-pressed', b.dataset.value === cfg[id])
    b.onclick = () => {
      cfg[id] = b.dataset.value
      save()
      switcher(id)
      render()
    }
  }
}
switcher('where')
switcher('view')
function render() {
  show('tire', page === 'tire')
  show('gear', page === 'gear')
  $('toGear').setAttribute('aria-current', page === 'gear' ? 'page' : 'false')
  $('toTire').setAttribute('aria-current', page === 'tire' ? 'page' : 'false')
  if (page === 'tire') tire()
  else gear()
}
function go(name) {
  page = name
  render()
  window.scrollTo(0, 0)
}
$('toTire').onclick = () => go('tire')
$('toGear').onclick = () => go('gear')
$('weather').onclick = () => {
  go('tire')
  $('air').scrollIntoView({ block: 'center' })
  if (!manual) refresh()
  $('outside').focus({ preventScroll: true })
}
function weather() {
  const ready = fresh(cfg.weather)
  set('temp', ready ? cfg.weather.temperature_2m + '°' : pending ? '···' : '—')
  if (!manual) $('outside').value = ready ? cfg.weather.temperature_2m : ''
  const time = ready
    ? new Date(cfg.weather.time * 1000).toLocaleTimeString('zh-CN', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Shanghai',
      })
    : ''
  set(
    'last',
    manual
      ? '手动气温'
      : pending
        ? '正在获取…'
        : ready
          ? (failed ? '上次更新 ' : '上海 ') + time
          : '请手动输入气温',
  )
  set('syncText', manual ? '恢复自动' : failed ? '重新获取' : '刷新气温')
  if (page === 'tire') tire()
}
async function refresh() {
  if (pending) return
  pending = true
  failed = false
  weather()
  request = new AbortController()
  const timer = setTimeout(() => request.abort(), 8000)
  try {
    const res = await fetch(weatherURL, {
      cache: 'no-store',
      signal: request.signal,
      referrerPolicy: 'no-referrer',
    })
    if (!res.ok) throw Error()
    const { current } = await res.json()
    if (!fresh(current)) throw Error()
    cfg.weather = current
    save()
  } catch {
    failed = true
  } finally {
    clearTimeout(timer)
    pending = false
    weather()
  }
}
$('sync').onclick = () => {
  manual = false
  weather()
  refresh()
}
$('outside').oninput = () => {
  manual = true
  weather()
}
setInterval(() => {
  if (!document.hidden) {
    weather()
    if (
      !manual &&
      (!fresh(cfg.weather) || Date.now() / 1000 - cfg.weather.time > 1200)
    )
      refresh()
  }
}, 60000)
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    weather()
    if (!manual) refresh()
  }
})
window.addEventListener('pageshow', (e) => {
  if (e.persisted) {
    weather()
    if (!manual) refresh()
  }
})
window.addEventListener('online', () => {
  if (!manual) refresh()
})
function tire() {
  const indoor = cfg.where === 'in',
    road = num('outside'),
    pump = indoor ? num('room') : road
  show('roomField', indoor)
  $('air').classList.toggle('single', !indoor)
  const ref = [cfg.baseF, cfg.baseR],
    ready = ref.every((v) => v !== null)
  const { values, error } = pressures(ref, pump, road, cfg.low, cfg.high)
  set('psiTitle', indoor ? '室内打气读数' : '室外打气读数')
  set('editBase', ready ? '修改基准 ›' : '设置基准 ›')
  $('front')
    .closest('.split')
    .classList.toggle('long', !!values?.some((v) => v >= 100))
  set('front', values?.[0] ?? '—')
  set('rear', values?.[1] ?? '—')
  set(
    'summary',
    !ready
      ? '先设置你常用的前后轮冷胎压'
      : error ||
          '室外 ' +
            road +
            '°C  ·  目标前 ' +
            ref[0] +
            ' / 后 ' +
            ref[1] +
            ' psi',
  )
  $('summary').classList.toggle('warn', !!error && ready)
  const missing = [
    cfg.low === null ? '下限' : '',
    cfg.high === null ? '上限' : '',
  ]
    .filter(Boolean)
    .join('、')
  set(
    'limitInfo',
    !ready
      ? '设置常用冷胎压与器材限制　›'
      : missing
        ? '未设器材' + missing + '，仅供温差换算。去设置 ›'
        : '设定范围 ' +
          cfg.low +
          '–' +
          cfg.high +
          ' psi · 请预留日晒和升温余量。',
  )
  const messages = []
  for (const [i, id] of ['nowF', 'nowR'].entries()) {
    const n = optional(id)
    if (n === null) continue
    const name = i ? '后轮' : '前轮'
    const d = values ? Math.round((values[i] - n) * 10) / 10 : 0
    messages.push(
      name +
        (!inRange(n, 0, 180)
          ? '读数无效'
          : cfg.high !== null && n > cfg.high
            ? '超上限，勿骑行'
            : cfg.low !== null && n < cfg.low
              ? '低于下限，检查漏气'
              : !values
                ? '暂无法比较'
                : Math.abs(d) < 0.5
                  ? '接近目标'
                  : d > 0
                    ? '补 ' + d + ' psi'
                    : '高 ' + -d + ' psi'),
    )
  }
  set(
    'adjust',
    messages.join('  ·  ') || '输入打气地点的冷胎读数，查看与目标的差值。',
  )
}
$('clear').onclick = () => {
  $('nowF').value = $('nowR').value = ''
  tire()
}
for (const key of ['room', 'rpm', 'speed', 'nowF', 'nowR']) {
  $(key).oninput = () => {
    const bounds = { room: [-30, 55], rpm: [40, 150], speed: [1, 100] }
    if (bounds[key] && inRange(num(key), ...bounds[key])) {
      cfg[key] = num(key)
      save()
    }
    render()
  }
}
for (const btn of document.querySelectorAll('[data-step]')) {
  btn.onclick = () => {
    const k = btn.dataset.id,
      rpm = k === 'rpm'
    $(k).value = Math.min(
      rpm ? 150 : 100,
      Math.max(
        rpm ? 40 : 1,
        Math.round(
          ((num(k) || (rpm ? 90 : 30)) + Number(btn.dataset.step)) * 10,
        ) / 10,
      ),
    )
    $(k).oninput()
  }
}
function gear() {
  const rings = cfg.rings.split('/').map(Number),
    cogs = cassettes[cfg.cogs]
  const speed = num('speed'),
    rpm = num('rpm')
  const result = gears(rings, cogs, cfg.mm, rpm, speed)
  set('drive', cfg.rings + ' · 11–' + cfg.cogs + 'T ›')
  if (!result) {
    set('choice', '踏频 40–150 rpm，时速 1–100 km/h')
    for (const id of ['cass', 'alt', 'matrix', 'caption']) set(id, '')
    return
  }
  const { best: g, next, rows } = result
  const label = (g) => g.front + ' × ' + g.rear
  $('choice').innerHTML =
    '<strong>' +
    label(g) +
    '<small>T</small></strong>' +
    speed +
    ' km/h 时 <b>' +
    g.cadence.toFixed(1) +
    ' rpm</b>　' +
    rpm +
    ' rpm 时 <b>' +
    g.kmh.toFixed(1) +
    ' km/h</b>'
  $('cass').innerHTML = cogs
    .map(
      (c) =>
        '<div class="' +
        (c === g.rear ? 'hot' : '') +
        '"><i style="height:' +
        Math.round(c * 1.35) +
        'px"></i>' +
        c +
        '</div>',
    )
    .join('')
  set(
    'alt',
    (Math.abs(g.cadence - rpm) > 10 ? '偏离目标较多 · ' : '') +
      '备选 ' +
      label(next) +
      '  ·  ' +
      next.cadence.toFixed(1) +
      ' rpm',
  )
  const kmh = cfg.view === 'kmh'
  set('tableTitle', kmh ? '各档时速' : '各档踏频')
  set(
    'caption',
    (kmh ? rpm + ' rpm 下的时速（km/h）' : speed + ' km/h 下的踏频（rpm）') +
      ' · ' +
      cfg.mm +
      ' mm',
  )
  $('matrix').innerHTML =
    '<thead><tr><th>飞轮</th>' +
    rings
      .map(
        (n, i) =>
          '<th>' +
          (rings.length === 1 ? '单盘' : i ? '小盘' : '大盘') +
          ' ' +
          n +
          'T</th>',
      )
      .join('') +
    '</tr></thead><tbody>' +
    rows
      .map(
        (row, i) =>
          '<tr><th scope="row">' +
          cogs[i] +
          'T</th>' +
          row
            .map(
              (v) =>
                '<td class="' +
                (v === g ? 'best' : v.cross ? 'cross' : '') +
                '">' +
                v[cfg.view].toFixed(1) +
                (v === g ? ' ✓' : '') +
                '</td>',
            )
            .join('') +
          '</tr>',
      )
      .join('') +
    '</tbody>'
}
function edit() {
  for (const key of ['baseF', 'baseR', 'low', 'high', 'rings', 'cogs', 'mm']) {
    $(key).value = cfg[key] ?? ''
    $(key).disabled =
      (page === 'gear') !== ['rings', 'cogs', 'mm'].includes(key)
  }
  show('tirePrefs', page === 'tire')
  show('gearPrefs', page === 'gear')
  set('prefTitle', page === 'tire' ? '胎压设置' : '传动设置')
  set('err', '')
  $('prefs').showModal()
}
$('limitInfo').onclick =
  $('settings').onclick =
  $('editBase').onclick =
  $('drive').onclick =
    edit
$('cancel').onclick = () => $('prefs').close()
$('form').onsubmit = (e) => {
  e.preventDefault()
  if (page === 'tire') {
    const baseF = num('baseF'),
      baseR = num('baseR'),
      low = optional('low'),
      high = optional('high')
    const { error } = pressures([baseF, baseR], 20, 20, low, high)
    if (error) return set('err', error)
    Object.assign(cfg, { baseF, baseR, low, high })
  } else {
    if (!inRange(num('mm'), 1500, 2500))
      return set('err', '请填写 1500 至 2500 mm 的周长')
    Object.assign(cfg, {
      mm: num('mm'),
      rings: $('rings').value,
      cogs: $('cogs').value,
    })
  }
  save()
  render()
  $('prefs').close()
}
render()
refresh()
if ('serviceWorker' in navigator) {
  navigator.serviceWorker
    .register('./sw.js', { scope: './', updateViaCache: 'none' })
    .then(() => navigator.serviceWorker.ready)
    .then(() => set('offline', 'Vook Ride · 已缓存，可离线计算'))
    .catch(() => set('offline', '未能缓存，请联网重新打开'))
}
