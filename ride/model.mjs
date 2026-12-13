export const cassettes = {
  34: [11, 12, 13, 14, 15, 17, 19, 21, 24, 27, 30, 34],
  30: [11, 12, 13, 14, 15, 16, 17, 19, 21, 24, 27, 30],
  45: [11, 12, 13, 15, 17, 19, 21, 23, 25, 28, 33, 39, 45],
}
export const weatherURL =
  'https://api.open-meteo.com/v1/forecast?latitude=31.2304&longitude=121.4737&current=temperature_2m&timeformat=unixtime'
export const inRange = (v, min, max) =>
  Number.isFinite(v) && v >= min && v <= max
export function fresh(data, now = Date.now()) {
  return (
    inRange(data?.temperature_2m, -30, 55) &&
    inRange(now / 1000 - data.time, -300, 3600)
  )
}
// Fixed air mass and volume. Convert gauge psi to absolute pressure and °C to K.
function atTemp(psi, from, to) {
  const atm = 14.696
  return ((psi + atm) * (to + 273.15)) / (from + 273.15) - atm
}
export function pressures(ref, indoor, outdoor, low = null, high = null) {
  if (
    !Array.isArray(ref) ||
    ref.length !== 2 ||
    !ref.every((n) => inRange(n, 20, 130))
  )
    return { error: '超出估算范围，请核对负载和实测胎宽' }
  if (
    (low !== null && !inRange(low, 1, 160)) ||
    (high !== null && !inRange(high, 1, 160)) ||
    (low !== null && high !== null && low >= high)
  )
    return { error: '请检查器材压力上下限' }
  if (!inRange(indoor, -30, 55) || !inRange(outdoor, -30, 55))
    return { error: '请设置室内和室外温度' }
  const pump = ref.map((p) => atTemp(p, outdoor, indoor))
  // Round once at the pump, without first rounding the conversion to tenths.
  const values = pump.map(Math.round)
  // Check both endpoints, including the outdoor result of rounding the pump reading.
  const all = [
    ...ref,
    ...pump,
    ...values,
    ...values.map((p) => atTemp(p, indoor, outdoor)),
  ]
  if (high !== null && Math.max(...all) >= high - 1e-8)
    return { error: '已达或超过器材上限，暂停建议' }
  if (low !== null && Math.min(...all) < low - 1e-8)
    return { error: '低于器材下限，暂停建议' }
  return { values }
}

export function gears(rings, cogs, mm, rpm, speed) {
  if (
    !inRange(mm, 1500, 2500) ||
    !inRange(rpm, 40, 150) ||
    !inRange(speed, 1, 100) ||
    !rings.length ||
    rings.length > 2 ||
    (rings.length === 2 && rings[0] <= rings[1]) ||
    cogs.length < 7 ||
    cogs.length > 14 ||
    !rings.every((t) => Number.isInteger(t) && inRange(t, 24, 64)) ||
    !cogs.every(
      (t, i) =>
        Number.isInteger(t) && inRange(t, 9, 55) && (!i || t > cogs[i - 1]),
    )
  )
    return null
  // Split overlapping ratios at the geometric mean of the chainrings
  // divided by the geometric center of the cassette. Use teeth, not a fixed speed.
  const centerProduct =
    cogs[Math.floor((cogs.length - 1) / 2)] * cogs[Math.floor(cogs.length / 2)]
  const ringProduct = rings[0] * rings.at(-1)
  const rows = cogs.map((rear, i) =>
    rings.map((front, j) => {
      const factor = (((mm * 60) / 1e6) * front) / rear
      const cross =
        rings.length === 2 && (j === 0 ? i >= cogs.length - 2 : i < 2)
      const upper = front * front * centerProduct >= rear * rear * ringProduct
      const preferred = !cross && (rings.length === 1 || (j === 0) === upper)
      return {
        front,
        rear,
        cross,
        preferred,
        position: cogs.length - i,
        kmh: rpm * factor,
        cadence: speed / factor,
      }
    }),
  )
  const options = rows
    .flat()
    .filter((g) => g.preferred)
    .sort((a, b) => Math.abs(a.cadence - rpm) - Math.abs(b.cadence - rpm))
  return { rows, best: options[0], next: options[1] }
}

// Approximate 30 kg and 70 kg wheel loads from the Berto 15% drop graph.
// https://www.renehersecycles.com/wp-content/uploads/2015/03/BQTireDrop.pdf
const curves = [
  [25, 55, 141],
  [28, 47, 117],
  [32, 37, 94],
  [37, 30, 71],
]
function berto(kg, width) {
  const index = curves.findIndex((c, i) => i > 0 && width <= c[0])
  const a = curves[index - 1],
    b = curves[index]
  const f = (width - a[0]) / (b[0] - a[0])
  const estimate = (c) => c[1] + ((kg - 30) * (c[2] - c[1])) / 40
  return estimate(a) * (1 - f) + estimate(b) * f
}

// SL8 Lab policy, not manufacturer limits or a validated impact threshold.
// RH Pro reference: 80 kg, 30 mm, 21 mm hooked, tubes, top-tier road,
// medium / intermediate, smooth asphalt, firm: 4.20 / 4.65 bar.
// SILCA Lite 80 kg, 30 mm: 67.5 / 69.5 psi. The common mean is used
// as an optional performance reference, never a prescribed wheel split.
const psiPerBar = 14.5037738
const roadMix = {
  road: { comfort: 0, normal: 1 / 3, fast: 2 / 3 },
  smooth: { comfort: 1 / 4, normal: 1 / 2, fast: 1 },
  rough: { comfort: 0, normal: 0, fast: 0 },
  wet: { comfort: 0, normal: 0, fast: 0 },
  impact: { comfort: 0, normal: 0, fast: 0 },
}
export function target({
  rider,
  bike,
  kit,
  width,
  rearWidth,
  balance,
  surface,
  pace,
}) {
  if (!inRange(rider, 35, 135) || !inRange(bike, 3, 35) || !inRange(kit, 0, 30))
    return { error: '请检查骑手、车和装备重量' }
  const widths = [width, rearWidth ?? width]
  if (!widths.every((w) => inRange(w, 25, 37)) || !inRange(balance, 35, 50))
    return { error: '仅支持 25–37 mm 实测胎宽、35–50% 前轮负载' }
  const mix = roadMix[surface]?.[pace]
  if (!inRange(mix, 0, 1)) return { error: '请重新选择路面和骑行偏好' }
  const mass = rider + bike + kit,
    loads = [(mass * balance) / 100, (mass * (100 - balance)) / 100]
  if (!loads.every((kg) => inRange(kg, 27, 70)))
    return { error: '单轮载重超出图表范围（27–70 kg），请复核配重' }

  const impact = surface === 'impact'
  const wheels = widths.map((w, i) => {
    const staticPsi = berto(loads[i], w)
    // Scale the shared support reference by total load and each actual width.
    // On sharp edges give both tires the heavier wheel's load at their own width.
    const scale = berto(mass / 2, w) / berto(40, 30)
    const reserve = (impact ? 4.65 : 4.2) * psiPerBar * scale
    const base = Math.max(
      staticPsi,
      reserve,
      impact ? berto(Math.max(...loads), w) : 0,
    )
    // Approximate local sensitivities from the 70–90 kg and 28–32 mm checks.
    // Outside those samples retain the nearest reference's ratio to the
    // equal-load Berto estimate. This keeps the result monotone in load/width.
    const m = Math.max(70, Math.min(90, mass))
    const t = Math.max(28, Math.min(32, w))
    const efficiency =
      (68.5 * (m / 80) ** 0.15 * (30 / t) ** 1.6 * berto(mass / 2, w)) /
      berto(m / 2, t)
    const uplift = mix * Math.max(0, efficiency - base)
    return {
      staticPsi,
      reserve,
      base,
      uplift,
      psi: Math.ceil(base + uplift - 1e-8),
    }
  })
  const ref = wheels.map((w) => w.psi)
  return { ref, loads, mass, wheels, widths, impact, mix }
}
export const stationURL = 'https://www.nmc.cn/rest/real/'
export function observation(json, now = Date.now()) {
  const time =
    Date.parse(json.publish_time?.replace(' ', 'T') + ':00+08:00') / 1000
  const data = {
    temperature_2m: json.weather?.temperature,
    time,
    source: '中央气象台',
  }
  if (
    json.station?.province !== '上海市' ||
    !['上海', '徐家汇'].includes(json.station?.city) ||
    !fresh(data, now)
  )
    throw Error('无有效实况')
  return data
}
export function watts(speed, grade, mass, width) {
  const v = speed / 3.6,
    angle = Math.atan(grade / 100)
  const crr =
    width <= 25 ? 0.0048 : width <= 28 ? 0.0045 : width <= 30 ? 0.004 : 0.0037
  return Math.max(
    0,
    Math.round(
      (mass * 9.81 * v * (Math.sin(angle) + crr * Math.cos(angle)) +
        0.5 * 0.35 * 1.225 * v ** 3) /
        0.97,
    ),
  )
}
export function climbSpeed(power, grade, mass, width) {
  let low = 0,
    high = 100
  for (let i = 0; i < 24; i++) {
    const mid = (low + high) / 2
    if (watts(mid, grade, mass, width) < power) low = mid
    else high = mid
  }
  return Math.round(high * 10) / 10
}
