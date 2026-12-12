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
export function atTemp(psi, from, to) {
  return ((psi + 14.696) * (to + 273.15)) / (from + 273.15) - 14.696
}
// Never silently clip the target to a limit. Check both ends, including pump rounding.
export function pressures(ref, pump, road, low, high) {
  if (!inRange(road, -30, 55) || !inRange(pump, -30, 55))
    return { error: '请确认打气和骑行气温（−30 至 55°C）' }
  if (!ref.every((n) => inRange(n, 20, 130)))
    return { error: '请填写两轮的常用冷胎压（20 至 130 psi）' }
  if (
    (low !== null && !inRange(low, 1, 160)) ||
    (high !== null && !inRange(high, 1, 160)) ||
    (low !== null && high !== null && low >= high)
  )
    return { error: '请检查器材压力上下限' }
  const values = ref.map(
    (p) => Math.ceil(atTemp(p, road, pump) * 10 - 1e-8) / 10,
  )
  const all = [...ref, ...values, ...values.map((p) => atTemp(p, pump, road))]
  if (high !== null && Math.max(...all) > high + 1e-8)
    return { error: '预计超过器材上限，暂停建议。请核对温度与基准。' }
  if (low !== null && Math.min(...all) < low - 1e-8)
    return { error: '预计低于设定下限，暂停建议。请核对温度与基准。' }
  return { values }
}

export function gears(rings, cogs, mm, rpm, speed) {
  if (
    !inRange(mm, 1500, 2500) ||
    !inRange(rpm, 40, 150) ||
    !inRange(speed, 1, 100) ||
    !rings.length ||
    !cogs.length ||
    !rings.every((t) => Number.isInteger(t) && inRange(t, 24, 64)) ||
    !cogs.every(
      (t, i) =>
        Number.isInteger(t) && inRange(t, 9, 55) && (!i || t > cogs[i - 1]),
    )
  )
    return null
  const rows = cogs.map((rear, i) =>
    rings.map((front, j) => {
      const factor = (((mm * 60) / 1e6) * front) / rear
      const cross =
        rings.length === 2 && (j === 0 ? i >= cogs.length - 2 : i < 2)
      return { front, rear, cross, kmh: rpm * factor, cadence: speed / factor }
    }),
  )
  const options = rows
    .flat()
    .filter((g) => !g.cross)
    .sort((a, b) => Math.abs(a.cadence - rpm) - Math.abs(b.cadence - rpm))
  return { rows, best: options[0], next: options[1] }
}
