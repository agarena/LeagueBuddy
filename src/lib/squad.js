// 小队分组的展示辅助：主进程算出的 partyGroup（{ id, kind, size }）→ 字母、配色键、标签文案。
// kind 为 'party' 表示已确认同队（来自同一个房间），'inferred' 表示按近期同场推断的疑似组队。

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']

export function squadOf(partyGroup) {
  const id = Number(partyGroup && partyGroup.id) || 0
  if (id <= 0) return null
  const letter = LETTERS[(id - 1) % LETTERS.length]
  return {
    id,
    letter,
    key: letter.toLowerCase(),
    cls: 'sq-' + String.fromCharCode(97 + ((id - 1) % 4)),
    size: Number(partyGroup.size) || 0,
    kind: partyGroup.kind === 'inferred' ? 'inferred' : 'party',
    label: `小队 ${letter}`,
    inferred: partyGroup.kind === 'inferred'
  }
}

// 一支队伍里各小队的人数：按字母顺序，返回 [{ letter, cls, count, inferred }]
export function squadChipsOf(squads) {
  const map = new Map()
  for (const squad of Array.isArray(squads) ? squads : []) {
    if (!squad) continue
    const hit = map.get(squad.letter) || { letter: squad.letter, cls: squad.cls, count: 0, inferred: false }
    hit.count += 1
    hit.inferred = hit.inferred || squad.inferred
    map.set(squad.letter, hit)
  }
  return [...map.values()].sort((a, b) => a.letter.localeCompare(b.letter))
}
