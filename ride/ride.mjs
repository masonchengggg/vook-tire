import {
  target,
  watts,
  climbSpeed,
  stationURL,
  observation,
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
  rider: 74,
  bike: 7.2,
  kit: 1.5,
  width: 30,
  balance: 45,
  surface: 'road',
  pace: 'comfort',
  grade: 5,
  effort: 180,
  ringText: '',
  cogText: '',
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
for (const k of ['room', 'rpm', 'speed', 'grade', 'effort', 'surface', 'pace'])
  $(k).value = cfg[k]
for (const id of ['surface', 'pace'])
  $(id).onchange = () => {
    cfg[id] = $(id).value
    save()
    render()
  }
let attempt = 0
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
          ? (failed ? '缓存 ' : (cfg.weather.source || 'Open-Meteo') + ' ') +
            time
          : '请手动输入气温',
  )
  set('syncText', manual ? '恢复自动' : failed ? '重新获取' : '刷新气温')
  if (page === 'tire') tire()
}
async function refresh() {
  if (pending) return
  attempt = Date.now()
  pending = true
  failed = false
  weather()
  try {
    let lastError
    for (const url of [
      stationURL + 'WwcJd',
      stationURL + 'bwUMl',
      weatherURL,
    ]) {
      request = new AbortController()
      const timer = setTimeout(() => request.abort(), 3800)
      try {
        const res = await fetch(url, {
          cache: 'no-store',
          signal: request.signal,
          referrerPolicy: 'no-referrer',
        })
        if (!res.ok) throw Error('http')
        const json = await res.json()
        const cur = url === weatherURL ? json.current : observation(json)
        if (!fresh(cur)) throw Error('stale')
        cfg.weather = cur
        save()
        return
      } catch (e) {
        lastError = e
      } finally {
        clearTimeout(timer)
      }
    }
    failed = !!lastError
  } finally {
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
      (!fresh(cfg.weather) ||
        (Date.now() / 1000 - cfg.weather.time > 1200 &&
          Date.now() - attempt > 900000))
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
  const { ref, error: invalid, loads, mass, pad } = target(cfg)
  const offline = !manual && !Number.isFinite(road)
  const { values, error } = invalid
    ? { error: invalid }
    : pressures(
        ref,
        offline ? 20 : pump,
        offline ? 20 : road,
        cfg.low,
        cfg.high,
      )
  const visible = offline && indoor ? null : values
  set('psiTitle', indoor && !offline ? '室内打气参考' : '室外冷胎参考')
  set(
    'editMass',
    mass ? mass.toFixed(1) + ' kg · ' + cfg.width + ' mm ›' : '检查重量 ›',
  )
  set(
    'loadInfo',
    loads
      ? '前轮负载 ' +
          loads[0].toFixed(1) +
          ' kg · 后轮 ' +
          loads[1].toFixed(1) +
          ' kg · 修正 +' +
          pad +
          ' psi'
      : '请检查参数',
  )
  set('editBase', '车辆参数 ›')
  $('front')
    .closest('.split')
    .classList.toggle('long', !!values?.some((v) => v >= 100))
  set('front', values?.[0] ?? '—')
  set('rear', values?.[1] ?? '—')
  set(
    'summary',
    error ||
      (offline
        ? '未做温差换算 · 可手填气温'
        : '室外 ' + road + '°C　冷胎前 ' + ref[0] + ' / 后 ' + ref[1] + ' psi'),
  )
  $('summary').classList.toggle('warn', !!error)
  set(
    'limitInfo',
    cfg.low === null || cfg.high === null
      ? '模型估算 · 请核对胎宽、重量和器材限压 ›'
      : '限压 ' + cfg.low + '–' + cfg.high + ' psi · 请预留升温余量 ›',
  )
  const messages = []
  for (const [i, id] of ['nowF', 'nowR'].entries()) {
    const n = optional(id)
    if (n === null) continue
    const name = i ? '后轮' : '前轮'
    const d = visible ? Math.round((values[i] - n) * 10) / 10 : 0
    messages.push(
      name +
        (!inRange(n, 0, 180)
          ? '读数无效'
          : cfg.high !== null && n > cfg.high
            ? '超上限，勿骑行'
            : cfg.low !== null && n < cfg.low
              ? '低于下限，检查漏气'
              : !visible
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
for (const key of ['room', 'rpm', 'speed', 'nowF', 'nowR', 'grade', 'effort']) {
  $(key).oninput = () => {
    const bounds = {
      grade: [0, 25],
      effort: [40, 1000],
      room: [-30, 55],
      rpm: [40, 150],
      speed: [1, 100],
    }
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
  const { rings, cogs } = drive(cfg)
  const speed = num('speed'),
    rpm = num('rpm')
  const result = gears(rings, cogs, cfg.mm, rpm, speed)
  set('drive', rings.join('/') + ' · ' + cogs[0] + '–' + cogs.at(-1) + 'T ›')
  show('analysisPanel', !!result)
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
    '<small>T</small></strong><span>' +
    speed +
    ' km/h 时 <b>' +
    g.cadence.toFixed(1) +
    ' rpm</b></span><span>' +
    rpm +
    ' rpm 时 <b>' +
    g.kmh.toFixed(1) +
    ' km/h</b></span>'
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
  const mass = cfg.rider + cfg.kit + cfg.bike
  const at = (v) => gears(rings, cogs, cfg.mm, rpm, v)?.best
  const grade = num('grade'),
    power = num('effort')
  set('gearWeight', mass.toFixed(1) + ' kg ›')
  $('power').innerHTML =
    '平路 ' +
    speed +
    ' km/h 约 <b>' +
    watts(speed, 0, mass, cfg.width) +
    ' W</b>'
  if (inRange(grade, 0, 25) && inRange(power, 40, 1000)) {
    const up = climbSpeed(power, grade, mass, cfg.width),
      climb = at(up)
    set(
      'scenarios',
      climb
        ? '上坡 ' +
            up +
            ' km/h · ' +
            label(climb) +
            ' · ' +
            climb.cadence.toFixed(1) +
            ' rpm' +
            (climb.cadence < 60 ? '（偏重）' : '') +
            '\n下坡 ' +
            speed +
            ' km/h · ' +
            label(g) +
            ' · ' +
            g.cadence.toFixed(1) +
            ' rpm · 约 ' +
            watts(speed, -grade, mass, cfg.width) +
            ' W'
        : '超出计算范围',
    )
  } else set('scenarios', '坡度 0–25%，功率 40–1000 W')
  let previous,
    guide =
      '<thead><tr><th>km/h</th><th>W</th><th>档位</th><th>rpm</th></tr></thead><tbody>'
  for (let v = 10; v <= 50; v++) {
    const preferred =
      rings.length === 1 || v >= rows[3][1].kmh ? rings[0] : rings[1]
    const gear = gears(rings, cogs, cfg.mm, rpm, v)
      .rows.flat()
      .filter((g) => !g.cross && g.front === preferred)
      .sort((a, b) => Math.abs(a.cadence - rpm) - Math.abs(b.cadence - rpm))[0]
    if (previous && label(previous) === label(gear)) continue
    const change = previous && gear.front !== previous.front
    guide +=
      '<tr><th>' +
      v +
      '</th><td>' +
      watts(v, 0, mass, cfg.width) +
      '</td><td class="' +
      (change ? 'change' : '') +
      '">' +
      label(gear) +
      (change ? ' ↔' : '') +
      '</td><td>' +
      gear.cadence.toFixed(1) +
      '</td></tr>'
    previous = gear
  }
  $('guide').innerHTML = guide + '</tbody>'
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
function drive(c) {
  const rings = (c.rings === 'other' ? c.ringText : c.rings)
    .split('/')
    .map(Number)
  const cogs =
    cassettes[c.cogs] ??
    c.cogText
      .trim()
      .split(/[,，\s]+/)
      .map(Number)
  return { rings, cogs }
}
const tireFields = ['rider', 'bike', 'kit', 'width', 'balance', 'low', 'high'],
  gearFields = ['rings', 'cogs', 'mm', 'ringText', 'cogText']
let editingTire
function extra() {
  show('ringField', $('rings').value === 'other')
  show('cogField', $('cogs').value === 'other')
}
$('rings').onchange = $('cogs').onchange = extra
function edit(tire) {
  editingTire = tire
  for (const key of [...tireFields, ...gearFields]) {
    $(key).value = cfg[key] ?? ''
    $(key).disabled = tire !== tireFields.includes(key)
  }
  extra()
  show('tirePrefs', tire)
  show('gearPrefs', !tire)
  set('prefTitle', tire ? '车辆与负载' : '传动设置')
  set('err', '')
  $('prefs').showModal()
}
for (const id of ['editBase', 'limitInfo', 'editMass', 'gearWeight'])
  $(id).onclick = () => edit(true)
$('settings').onclick = $('drive').onclick = () => edit(page === 'tire')
$('cancel').onclick = () => $('prefs').close()
$('form').onsubmit = (e) => {
  e.preventDefault()
  if (editingTire) {
    const next = Object.fromEntries(tireFields.map((k) => [k, optional(k)]))
    const { error } = target({ ...cfg, ...next })
    if (error) return set('err', error)
    const { low, high } = next
    if (
      [low, high].some((v) => v !== null && !inRange(v, 1, 160)) ||
      (low ?? 0) >= (high ?? 161)
    )
      return set('err', '请核对上下限')
    Object.assign(cfg, next)
  } else {
    const next = Object.fromEntries(
      gearFields.map((k) => [k, k === 'mm' ? num(k) : $(k).value]),
    )
    const { rings, cogs } = drive(next)
    if (!gears(rings, cogs, next.mm, 90, 30))
      return set(
        'err',
        '请检查牙盘（24–64T，大盘在前）、飞轮（7–14 片，9–55T，递增）及周长（1500–2500 mm）',
      )
    Object.assign(cfg, next)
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
