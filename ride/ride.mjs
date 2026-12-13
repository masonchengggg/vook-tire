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
  rider: 70,
  weightReviewed: false,
  bike: 7.2,
  kit: 1.5,
  width: 30,
  rearWidth: null,
  balance: 45,
  surface: 'road',
  pace: 'comfort',
  grade: 5,
  effort: 180,
  ringText: '',
  cogText: '',
  low: null,
  high: null,
  indoor: 20,
  manualWeather: null,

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
  // v8 manual temperatures were display-only. Start compensation with live weather.
  if (!inRange(saved?.indoor, -30, 55)) {
    cfg.indoor = 20
    cfg.manualWeather = null
  }
} catch {
  show('storageWarning', true)
}
for (const k of ['rpm', 'speed', 'grade', 'effort', 'surface', 'pace'])
  $(k).value = cfg[k]
for (const id of ['surface', 'pace'])
  $(id).onchange = () => {
    cfg[id] = $(id).value
    replay('tire')
    save()
    render()
  }
let attempt = 0
let page = 'tire',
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
  replay(name)
  window.scrollTo(0, 0)
}
$('toTire').onclick = () => go('tire')
$('toGear').onclick = () => go('gear')
function currentWeather() {
  if (fresh(cfg.manualWeather)) return cfg.manualWeather
  return fresh(cfg.weather) ? cfg.weather : null
}
let editingOutside = false
function editAir() {
  editingOutside = false
  set('airError', '')
  $('indoor').value = cfg.indoor
  weather()
  $('climate').showModal()
}
$('weather').onclick = editAir
$('closeAir').onclick = () => $('climate').close()
$('outside').oninput = () => {
  editingOutside = true
  airLabels()
}
function airLabels() {
  const manual = editingOutside
    ? !!$('outside').value.trim()
    : fresh(cfg.manualWeather)
  set('outsideLabel', manual ? '室外 · 手动' : '室外 · 自动')
  set(
    'syncText',
    manual || fresh(cfg.manualWeather)
      ? '恢复自动'
      : failed
        ? '重新获取'
        : '刷新气温',
  )
  set(
    'applyAir',
    editingOutside && manual ? '保存 · 室外 1 小时后恢复自动' : '保存',
  )
}
function saveAir(auto) {
  const read = (id) => parse($(id).value.replace('−', '-'))
  const indoor = read('indoor')
  if (!inRange(indoor, -30, 55))
    return set('airError', '室温请输入 −30 至 55°C')
  if (auto || (editingOutside && !$('outside').value.trim())) {
    cfg.manualWeather = null
    auto = true
  } else if (editingOutside) {
    const t = read('outside')
    if (!inRange(t, -30, 55)) return set('airError', '室外请输入 −30 至 55°C')
    cfg.manualWeather = {
      temperature_2m: Math.round(t * 10) / 10,
      time: Date.now() / 1000,
    }
  }
  cfg.indoor = Math.round(indoor * 10) / 10
  editingOutside = false
  save()
  weather()
  $('climate').close()
  if (auto) refresh()
}
$('air').onsubmit = (e) => {
  e.preventDefault()
  saveAir(false)
}
function weather() {
  const reading = currentWeather()
  const manual = fresh(cfg.manualWeather)
  set('city', manual ? '手动' : '上海')
  set('temp', reading ? reading.temperature_2m + '°' : pending ? '···' : '—')
  $('weather').setAttribute(
    'aria-label',
    $('city').textContent +
      '室外气温' +
      (reading ? reading.temperature_2m + '°C' : '暂无数据') +
      '，点按设置',
  )
  const time = reading
    ? new Date(reading.time * 1000).toLocaleTimeString('zh-CN', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Shanghai',
      })
    : ''
  set(
    'last',
    manual
      ? '手动 · ' + time
      : pending
        ? '正在获取…'
        : reading
          ? (failed ? '缓存' : reading.source || 'Open-Meteo') + ' · ' + time
          : '暂时无法获取',
  )
  if (!editingOutside) $('outside').value = reading?.temperature_2m ?? ''
  airLabels()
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
      const request = new AbortController()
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
$('sync').onclick = () => saveAir(true)
function resumeWeather() {
  weather()
  if (!fresh(cfg.manualWeather)) refresh()
}
setInterval(() => {
  if (document.hidden) return
  weather()
  if (
    !fresh(cfg.manualWeather) &&
    (!fresh(cfg.weather) ||
      (Date.now() / 1000 - cfg.weather.time > 1200 &&
        Date.now() - attempt > 900000))
  )
    refresh()
}, 60000)
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) resumeWeather()
})
window.addEventListener('pageshow', (e) => {
  if (e.persisted) resumeWeather()
})
window.addEventListener('online', resumeWeather)
function confirmWeight(rider) {
  const { error } = target({ ...cfg, rider })
  if (error) {
    edit(true)
    $('rider').value = rider
    set('err', error)
    return
  }
  cfg.rider = rider
  cfg.weightReviewed = true
  save()
  render()
}
$('useDefault').onclick = () => confirmWeight(70)
$('keepWeight').onclick = () => confirmWeight(cfg.rider)
function tire() {
  show('weightHint', cfg.rider === 74 && !cfg.weightReviewed)
  const {
    ref,
    error: invalid,
    loads,
    mass,
    wheels,
    widths,
    impact,
  } = target(cfg)
  const reading = currentWeather()
  const { values, error } = invalid
    ? { error: invalid }
    : reading
      ? pressures(ref, cfg.indoor, reading.temperature_2m, cfg.low, cfg.high)
      : { error: pending ? '正在获取上海气温…' : '点此填写室外气温 ›' }
  const widthLabel =
    widths && widths[0] !== widths[1] ? widths.join('/') : cfg.width
  set(
    'editMass',
    mass ? mass.toFixed(1) + ' kg · ' + widthLabel + ' mm ›' : '检查重量 ›',
  )
  set(
    'loadInfo',
    loads
      ? '前轮负载 ' +
          loads[0].toFixed(1) +
          ' kg · 后轮 ' +
          loads[1].toFixed(1) +
          ' kg'
      : '请检查参数',
  )
  const outsideSample =
    mass < 70 || mass > 90 || widths?.some((w) => w < 28 || w > 32)
  const note = impact
    ? '接缝冲击按较重一轮预留支撑，请减速避让。'
    : ['rough', 'wet'].includes(cfg.surface)
      ? '保留内胎支撑，不额外降压或按速度加压。'
      : ''
  set(
    'terrainNote',
    values
      ? note + (outsideSample ? '超出主要参考样本，请谨慎核对。' : '')
      : '',
  )
  show('splitInfo', !!values)
  if (values) {
    const gap = Math.round((values[1] - values[0]) * 10) / 10
    set(
      'gap',
      gap
        ? '为什么' +
            (gap > 0 ? '后轮' : '前轮') +
            '高 ' +
            Math.abs(gap) +
            ' psi？'
        : '为什么前后轮相同？',
    )
    set(
      'splitMath',
      '前轮占重 ' +
        cfg.balance +
        '%，后轮多承重 ' +
        (loads[1] - loads[0]).toFixed(1) +
        ' kg。前后胎宽分别为 ' +
        widths.join(' / ') +
        ' mm。',
    )
    for (const [i, w] of wheels.entries()) {
      for (const [j, key] of ['staticPsi', 'base', 'uplift', 'psi'].entries()) {
        $('pressureSteps').tBodies[0].rows[j].cells[i + 1].textContent =
          (j === 2 ? '+' : '') + w[key].toFixed(key === 'psi' ? 0 : 1)
      }
      $('pressureSteps').tBodies[0].rows[4].cells[i + 1].textContent = values[i]
    }
  }
  const dial = $('front').closest('.split')
  const length = values ? Math.max(...values.map((v) => String(v).length)) : 0
  dial.classList.toggle('long', length >= 4)
  dial.classList.toggle('wide', length >= 5)
  for (const [i, id] of ['front', 'rear'].entries()) {
    const n = values?.[i],
      el = $(id)
    const changed = el.textContent !== String(n ?? '—')
    set(id, n ?? '—')
    el.parentElement.style.setProperty(
      '--reading',
      ((n || 0) / 140) * 274 + 'deg',
    )
    if (changed) flash(el)
  }
  set(
    'summary',
    error || `室内 ${cfg.indoor}°C → 室外 ${reading.temperature_2m}°C  ›`,
  )
  $('summary').classList.toggle('warn', !!error && (!!reading || !pending))
  $('summary').onclick =
    error && (reading || invalid) ? () => edit(true) : editAir
  set(
    'limitInfo',
    cfg.low === null || cfg.high === null
      ? '限压未填全 · 核对外胎、轮圈与内胎 ›'
      : '限压 ' + cfg.low + '–' + cfg.high + ' psi · 请预留升温余量 ›',
  )
}
$('scrub').oninput = () => {
  $('speed').value = $('scrub').value
  $('speed').oninput()
}
for (const key of ['rpm', 'speed', 'grade', 'effort']) {
  $(key).oninput = () => {
    const bounds = {
      grade: [0, 25],
      effort: [40, 1000],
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
    for (const id of ['rotor', 'alt', 'matrix', 'caption']) set(id, '')
    return
  }
  $('scrub').value = speed
  const { best: g, next, rows } = result
  const label = (g) => g.front + ' × ' + g.rear + ' · ' + g.position + '档'
  const prev = $('choice').dataset.gear
  $('choice').innerHTML =
    '<strong>' +
    g.front +
    ' <em>×</em> ' +
    g.rear +
    '</strong><div>' +
    (rings.length === 1 ? '单盘' : g.front === rings[0] ? '大盘' : '小盘') +
    ' · 后拨第 ' +
    g.position +
    ' 档</div><span>' +
    speed +
    ' km/h 时 <b>' +
    g.cadence.toFixed(1) +
    ' rpm</b></span><span>' +
    rpm +
    ' rpm 时 <b>' +
    g.kmh.toFixed(1) +
    ' km/h</b></span>'
  if (prev !== label(g) || !$('rotor').firstChild) {
    $('choice').dataset.gear = label(g)
    rotor(g.rear)
    flash($('choice').firstChild)
  }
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
    const gear = at(v)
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
      gear.front +
      '×' +
      gear.rear +
      ' · ' +
      gear.position +
      '档' +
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
    '<thead><tr><th>后拨 · 飞轮</th>' +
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
      .slice()
      .reverse()
      .map(
        (row) =>
          '<tr><th scope="row"><span class="gearNo' +
          (row.includes(g) ? ' selected' : '') +
          '">' +
          row[0].position +
          '档</span> ' +
          row[0].rear +
          'T</th>' +
          row
            .map(
              (v) =>
                '<td class="' +
                (v === g ? 'best' : v.cross ? 'cross' : '') +
                '">' +
                v[cfg.view].toFixed(1) +
                (v === g ? ' ✓' : v.cross ? ' ×' : !v.preferred ? ' ↗' : '') +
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
const tireFields = [
    'rider',
    'bike',
    'kit',
    'width',
    'rearWidth',
    'balance',
    'low',
    'high',
  ],
  gearFields = ['rings', 'cogs', 'mm', 'ringText', 'cogText']
const photo = document.querySelector('.photo img')
photo.onerror = () => {
  photo.parentElement.hidden = true
}
photo.onload = () => {
  photo.parentElement.hidden = false
}
if (photo.complete && !photo.naturalWidth) photo.parentElement.hidden = true
let editingTire
function extra() {
  show('ringField', $('rings').value === 'other')
  show('cogField', $('cogs').value === 'other')
}
$('rings').onchange = $('cogs').onchange = extra
function edit(tire) {
  editingTire = tire
  if (tire && photo.parentElement.hidden && navigator.onLine) {
    photo.parentElement.hidden = false
    photo.src = photo.getAttribute('src')
  }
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
    Object.assign(cfg, next, { weightReviewed: true })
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
// Finite motion. These graphics stay still between interactions.
function flash(node) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  node.animate(
    [
      { opacity: 0.55, transform: 'translateY(6px)' },
      { opacity: 1, transform: 'translateY(0)' },
    ],
    { duration: 280, easing: 'ease-out' },
  )
}
function replay(id) {
  const poster = $(id).querySelector('.poster')
  poster.classList.remove('play')
  void poster.offsetWidth
  poster.classList.add('play')
}
function rotor(count) {
  const paths = Array.from({ length: 5 }, (_, i) => {
    const teeth = i === 2 ? count : Math.max(10, count + (2 - i) * 4),
      r = 98 - i * 12.5
    let d = ''
    for (let j = 0; j < teeth; j++) {
      for (const [offset, scale] of [
        [0, 0.92],
        [0.14, 0.93],
        [0.26, 1],
        [0.63, 1],
        [0.74, 0.93],
        [0.87, 0.92],
      ]) {
        const a = ((j + offset) * Math.PI * 2) / teeth
        d +=
          (d ? 'L' : 'M') +
          (Math.cos(a) * r * scale).toFixed(2) +
          ' ' +
          (Math.sin(a) * r * scale).toFixed(2)
      }
    }
    let holes = ''
    for (let k = 0; k < 10; k++)
      holes +=
        '<circle transform="rotate(' +
        k * 36 +
        ')" cx="' +
        r * 0.79 +
        '" cy="0" r="' +
        r * 0.047 +
        '" fill="#0c0c0d"/>'
    return (
      '<path d="' +
      d +
      'Z" fill="url(#' +
      (i === 2 ? 'rose' : 'steel') +
      ')" stroke="#ffe0bd" stroke-width=".45"/>' +
      holes +
      '<circle r="' +
      r * 0.72 +
      '" fill="#121318"/>'
    )
  }).join('')
  $('rotor').innerHTML =
    '<svg viewBox="-101 -101 202 202"><defs><linearGradient id="steel" x2="0.8" y2="1"><stop stop-color="#b6a9a0"/><stop offset=".25" stop-color="#1b1b20"/><stop offset=".48" stop-color="#aaa4a0"/><stop offset=".65" stop-color="#141316"/><stop offset="1" stop-color="#686565"/></linearGradient><linearGradient id="rose" x2=".7" y2="1"><stop stop-color="#fff5df"/><stop offset=".34" stop-color="#cf6a32"/><stop offset=".65" stop-color="#fff0d6"/><stop offset="1" stop-color="#ffac85"/></linearGradient></defs>' +
    paths +
    '<circle r="30" stroke="#958573"/><circle r="26" stroke="#ffb988"/><circle r="21" stroke="#46484c"/></svg>'
}
for (const poster of document.querySelectorAll('.poster')) {
  let paths = ''
  for (let i = 0; i < 38; i++) {
    const u = i / 37
    paths +=
      '<path d="M-5 ' +
      (109 + u * 164) +
      ' C125 ' +
      (0 + 285 * u) +
      ' 275 ' +
      (360 - u * 140) +
      ' 410 ' +
      (-50 + 150 * u) +
      '" />'
  }
  poster.insertAdjacentHTML(
    'afterbegin',
    '<svg aria-hidden="true" class="flow" viewBox="0 0 400 257" preserveAspectRatio="none">' +
      paths +
      '</svg>',
  )
  poster.onclick = (e) => {
    if (!e.target.closest('button')) replay(page)
  }
}
replay('tire')

render()
resumeWeather()
if ('serviceWorker' in navigator) {
  const previous = navigator.serviceWorker.controller
  let changed = false
  if (previous)
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      changed = true
      set('offline', '新版已就绪 · 点此刷新')
      $('offline').href = './'
    })
  set('offline', 'SL8 Lab · v9 · 检查更新')
  navigator.serviceWorker
    .register('./sw.js', { scope: './', updateViaCache: 'none' })
    .then(() => navigator.serviceWorker.ready)
    .then(() => {
      if (!changed) set('offline', 'SL8 Lab · v9 · 已缓存，可离线计算')
    })
    .catch(() => set('offline', 'SL8 Lab · v9 · 未能缓存，点击重试'))
} else set('offline', 'SL8 Lab · v9 · 在线版')
