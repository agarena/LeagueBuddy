'use strict'

const TIME_ZONE = 'Asia/Shanghai'
const WEEKDAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
const TIME_BUCKETS = [
  { index: 0, label: '00:00-06:00', startHour: 0, endHour: 6 },
  { index: 1, label: '06:00-12:00', startHour: 6, endHour: 12 },
  { index: 2, label: '12:00-18:00', startHour: 12, endHour: 18 },
  { index: 3, label: '18:00-24:00', startHour: 18, endHour: 24 }
]

const partsFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hourCycle: 'h23'
})

function shanghaiSlot(timestamp) {
  const date = timestamp instanceof Date ? timestamp : new Date(timestamp)
  if (Number.isNaN(date.getTime())) return null
  const parts = Object.fromEntries(partsFormatter.formatToParts(date).map((part) => [part.type, part.value]))
  const year = Number(parts.year)
  const month = Number(parts.month)
  const day = Number(parts.day)
  const hour = Number(parts.hour)
  const weekday = (new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 6) % 7
  return { weekday, timeBucket: Math.floor(hour / 6) }
}

function aggregateTimeGrid(records) {
  const cells = []
  for (let weekday = 0; weekday < WEEKDAYS.length; weekday++) {
    for (const bucket of TIME_BUCKETS) {
      cells.push({
        weekday,
        weekdayLabel: WEEKDAYS[weekday],
        timeBucket: bucket.index,
        timeLabel: bucket.label,
        games: 0,
        wins: 0,
        losses: 0,
        winRate: 0
      })
    }
  }
  const bySlot = new Map(cells.map((cell) => [`${cell.weekday}:${cell.timeBucket}`, cell]))
  for (const record of records || []) {
    const slot = shanghaiSlot(record.gameCreation)
    if (!slot) continue
    const cell = bySlot.get(`${slot.weekday}:${slot.timeBucket}`)
    cell.games += 1
    if (record.win === true) cell.wins += 1
    else if (record.win === false) cell.losses += 1
    cell.winRate = cell.games ? cell.wins / cell.games : 0
  }
  return {
    timeZone: TIME_ZONE,
    weekdays: WEEKDAYS.map((label, index) => ({ index, label })),
    timeBuckets: TIME_BUCKETS.map(({ index, label, startHour, endHour }) => ({ index, label, startHour, endHour })),
    cells
  }
}

function recommendTimeSlot(grid, minimumSample = 5) {
  const candidates = (grid.cells || [])
    .filter((cell) => cell.games >= minimumSample)
    .sort((a, b) => b.winRate - a.winRate || b.games - a.games || a.weekday - b.weekday || a.timeBucket - b.timeBucket)
  if (!candidates.length) {
    return { eligible: false, minimumSample, reason: 'INSUFFICIENT_SAMPLE' }
  }
  return { eligible: true, minimumSample, ...candidates[0] }
}

module.exports = {
  TIME_ZONE,
  WEEKDAYS,
  TIME_BUCKETS,
  shanghaiSlot,
  aggregateTimeGrid,
  recommendTimeSlot
}
