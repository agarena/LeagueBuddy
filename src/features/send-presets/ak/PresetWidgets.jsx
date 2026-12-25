import { useContext } from 'react'
import { CONTROLS_TEXT, NAME_STRATEGIES, PRESET_TARGETS, PREVIEW_TEXT, SELECTION_TEXT } from '../akariI18n.js'
import { ShortcutSelector, SettingsRow } from './controls.jsx'
import { SendEnvContext } from '../sendEnv.js'
import { IconCopy, IconDoc, IconEarth, IconEnemy, IconFriendly, IconSend } from './icons.jsx'

const TARGET_ICON = { friendly: <IconFriendly size={16} />, enemy: <IconEnemy size={16} />, all: <IconEarth size={16} /> }

export function getSendButtonText(gamePhase) {
  if (gamePhase === 'in-game') return CONTROLS_TEXT.sendToGame
  if (gamePhase === 'lobby' || gamePhase === 'champ-select') return CONTROLS_TEXT.sendToChat
  return CONTROLS_TEXT.send
}

export function PresetSendControls({ shortcuts, onSetShortcut, gamePhase, canSend, executionDisabledReason = '', onSend, onDryRun, occupiedMap, idPrefix = 'native' }) {
  const env = useContext(SendEnvContext)
  const inGameNativeReason = env.inGameNativeReason || ''
  const sendText = getSendButtonText(gamePhase)
  const nativeBlocked = gamePhase === 'in-game' && !!inGameNativeReason
  const sendDisabled = !canSend || !!executionDisabledReason || nativeBlocked
  const disabledReason = executionDisabledReason
    || (gamePhase === 'draft' ? CONTROLS_TEXT.draftOnly : (nativeBlocked ? inGameNativeReason : CONTROLS_TEXT.unavailable))
  return (
    <div className="ak-send-controls">
      {PRESET_TARGETS.map((t) => (
        <SettingsRow
          key={t.id}
          label={t.label}
          labelDescription={t.description}
          labelWidth={160}
          gap={24}
          icon={TARGET_ICON[t.icon]}
        >
          <div className="ak-send-row-controls">
            <div className="ak-shortcut-inline">
              <span className="ak-shortcut-label">{CONTROLS_TEXT.shortcut}</span>
              <ShortcutSelector
                shortcutId={shortcuts[t.id] || null}
                targetId={`${idPrefix}-${t.id}`}
                occupiedMap={occupiedMap}
                onChange={(id) => onSetShortcut(t.id, id)}
              />
            </div>
            <span className="ak-divider-v" />
            <span className="ak-tip-wrap" title={sendDisabled ? disabledReason : undefined}>
              <button
                type="button"
                className="ak-btn ak-btn-small"
                disabled={sendDisabled}
                onClick={() => onSend(t.id)}
              >
                <IconSend size={14} />{sendText}
              </button>
            </span>
            <span className="ak-tip-wrap" title={executionDisabledReason || CONTROLS_TEXT.dryRunDescription}>
              <button
                type="button"
                className="ak-btn ak-btn-small ak-btn-secondary"
                disabled={!!executionDisabledReason}
                onClick={() => onDryRun(t.id)}
              >
                <IconDoc size={14} />{CONTROLS_TEXT.dryRun}
              </button>
            </span>
          </div>
        </SettingsRow>
      ))}
    </div>
  )
}

export function PreviewPanel({ previewedLines, onClose, onCopy, constrained = false }) {
  if (!previewedLines) return null
  const lines = previewedLines.lines || []
  const text = lines.join('\n')
  return (
    <div className="ak-preview-wrap">
      <div className={'ak-preview-box' + (lines.length ? '' : ' is-empty')}>
        <div className="ak-preview-head">
          <span className="ak-preview-title">{PREVIEW_TEXT.title}</span>
          <div className="ak-inline-btns">
            <button type="button" className="ak-btn ak-btn-tiny ak-btn-quaternary" disabled={!text} onClick={() => onCopy(text)}><IconCopy size={14} />{PREVIEW_TEXT.copy}</button>
            <button type="button" className="ak-btn ak-btn-tiny ak-btn-quaternary" onClick={onClose}>{PREVIEW_TEXT.close}</button>
          </div>
        </div>
        {lines.length ? (
          <div className={'ak-preview-lines' + (constrained ? ' is-constrained' : '')}>
            {lines.map((line, i) => (
              <div key={i} className="ak-preview-line">
                <span className="ak-line-no">{i + 1}</span>
                <span className="ak-line-text">{line}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="ak-preview-empty">{PREVIEW_TEXT.empty}</div>
        )}
      </div>
    </div>
  )
}

export function PresetDisplayOptionsPanel({ title, options, values, onToggle }) {
  return (
    <div className="ak-display-panel">
      <div className="ak-sub-title">{title}</div>
      <div className="ak-options-grid">
        {options.map((opt) => (
          <label key={opt.value} className="ak-check-item">
            <input type="checkbox" checked={!!values[opt.value]} onChange={(e) => onToggle(opt.value, e.target.checked)} />
            <span className="ak-check-text">
              <span className="ak-opt-label">{opt.label}</span>
              <span className="ak-opt-desc">{opt.description}</span>
            </span>
          </label>
        ))}
      </div>
    </div>
  )
}

export function NameDisplayStrategySelector({ value, onChange }) {
  return (
    <div className="ak-display-panel">
      <div className="ak-sub-title">名字展示</div>
      <div className="ak-radio-list">
        {NAME_STRATEGIES.map((opt) => (
          <label key={opt.value} className="ak-radio-item">
            <input type="radio" name="name-display-strategy" checked={value === opt.value} onChange={() => onChange(opt.value)} />
            <span className="ak-check-text">
              <span className="ak-opt-label">{opt.label}</span>
              <span className="ak-opt-desc">{opt.description}</span>
            </span>
          </label>
        ))}
      </div>
    </div>
  )
}

function championAvatar(player, size = 24) {
  const style = { width: size, height: size }
  if (player.championId > 0) {
    return <img src={`/champion-icons/${player.championId}.png`} alt="" className="ak-champ-avatar" style={style} />
  }
  return <span className="ak-profile-fallback" style={style} title="尚未选择英雄">{player.gameName.slice(0, 1)}</span>
}

export function PlayerSelectionPanel({ teams, selectedPuuids, onChange }) {
  const total = teams.reduce((sum, t) => sum + t.players.length, 0)
  const selectedCount = teams.reduce((sum, t) => sum + t.players.filter((p) => selectedPuuids.includes(p.puuid)).length, 0)
  const allSelected = total > 0 && selectedCount === total

  function toggle(puuid, checked) {
    const next = new Set(selectedPuuids)
    if (checked) next.add(puuid)
    else next.delete(puuid)
    onChange([...next])
  }

  return (
    <div className="ak-display-panel">
      <div className="ak-sel-head">
        <span className="ak-sub-title" style={{ margin: 0 }}>{SELECTION_TEXT.playersTitle(selectedCount, total)}</span>
        <div className="ak-inline-btns">
          <button type="button" className="ak-btn ak-btn-tiny ak-btn-quaternary" onClick={() => onChange(teams.flatMap((t) => t.players.map((p) => p.puuid)))}>{SELECTION_TEXT.selectAll}</button>
          <button type="button" className="ak-btn ak-btn-tiny ak-btn-quaternary" onClick={() => onChange([])}>{SELECTION_TEXT.clear}</button>
        </div>
      </div>
      <div className="ak-team-grid">
        {teams.map((team) => {
          const teamSelected = team.players.filter((p) => selectedPuuids.includes(p.puuid)).length
          const teamAll = teamSelected === team.players.length && team.players.length > 0
          return (
            <div key={team.teamIdentifier} className="ak-team-card">
              <div className="ak-team-card-head">
                <div className="ak-team-title">
                  <span className="ak-team-dot" style={{ background: team.indicatorColor }} />
                  <span>{team.primaryLabel}</span>
                  <span className="ak-team-sub">· {team.secondaryLabel}</span>
                  <span className="ak-team-sub">({teamSelected}/{team.players.length})</span>
                </div>
                <label className="ak-mini-check">
                  <input
                    type="checkbox"
                    checked={teamAll}
                    onChange={(e) => {
                      const ids = new Set(selectedPuuids)
                      team.players.forEach((p) => { if (e.target.checked) ids.add(p.puuid); else ids.delete(p.puuid) })
                      onChange([...ids])
                    }}
                  />
                  <span>{SELECTION_TEXT.selectAll}</span>
                </label>
              </div>
              <div className="ak-player-rows">
                {team.players.map((p) => (
                  <label key={p.puuid} className="ak-player-row">
                    <input type="checkbox" checked={selectedPuuids.includes(p.puuid)} onChange={(e) => toggle(p.puuid, e.target.checked)} />
                    {championAvatar(p, 24)}
                    <span className="ak-player-name">{p.gameName}{p.tagLine ? <em>#{p.tagLine}</em> : null}</span>
                  </label>
                ))}
              </div>
            </div>
          )
        })}
        {allSelected ? null : null}
      </div>
    </div>
  )
}

const GROUP_COLORS = [
  { bg: 'rgba(79,227,193,0.16)', fg: '#4fe3c1' },
  { bg: 'rgba(111,184,255,0.16)', fg: '#6fb8ff' },
  { bg: 'rgba(169,151,255,0.16)', fg: '#a997ff' },
  { bg: 'rgba(232,184,106,0.16)', fg: '#e8b86a' },
]

export function PremadeSelectionPanel({ teams, selectedIndices, onChange }) {
  const groupsPerTeam = teams.map((team) => {
    const map = new Map()
    for (const p of team.players) {
      if (p.premadeGroup == null) continue
      if (!map.has(p.premadeGroup)) map.set(p.premadeGroup, [])
      map.get(p.premadeGroup).push(p)
    }
    const groups = [...map.entries()]
      .sort((a, b) => a[0] - b[0])
      .filter(([, list]) => list.length >= 2)
      .map(([index, players], idx) => ({ index, players, color: GROUP_COLORS[(index - 1) % GROUP_COLORS.length], letter: String.fromCharCode(64 + index), order: idx }))
    return { team, groups }
  })
  const totalGroups = groupsPerTeam.reduce((s, x) => s + x.groups.length, 0)
  const selectedGroups = groupsPerTeam.reduce((s, x) => s + x.groups.filter((g) => selectedIndices.includes(g.index)).length, 0)

  function toggleGroup(index, checked) {
    const set = new Set(selectedIndices)
    if (checked) set.add(index)
    else set.delete(index)
    onChange([...set])
  }

  return (
    <div className="ak-display-panel">
      <div className="ak-sel-head">
        <span className="ak-sub-title" style={{ margin: 0 }}>{SELECTION_TEXT.premadeTitle(selectedGroups, totalGroups)}</span>
        <div className="ak-inline-btns">
          <button type="button" className="ak-btn ak-btn-tiny ak-btn-quaternary" disabled={!totalGroups} onClick={() => onChange(groupsPerTeam.flatMap((x) => x.groups.map((g) => g.index)))}>{SELECTION_TEXT.selectAll}</button>
          <button type="button" className="ak-btn ak-btn-tiny ak-btn-quaternary" disabled={!totalGroups} onClick={() => onChange([])}>{SELECTION_TEXT.clear}</button>
        </div>
      </div>
      <div className="ak-team-grid">
        {groupsPerTeam.map(({ team, groups }) => (
          <div key={team.teamIdentifier} className="ak-team-card">
            <div className="ak-team-card-head">
              <div className="ak-team-title">
                <span className="ak-team-dot" style={{ background: team.indicatorColor }} />
                <span>{team.primaryLabel}</span>
                <span className="ak-team-sub">· {team.secondaryLabel}</span>
                <span className="ak-team-sub">({SELECTION_TEXT.groupCount(groups.length)})</span>
              </div>
              {groups.length ? (
                <label className="ak-mini-check">
                  <input
                    type="checkbox"
                    checked={groups.every((g) => selectedIndices.includes(g.index))}
                    onChange={(e) => {
                      const set = new Set(selectedIndices)
                      groups.forEach((g) => { if (e.target.checked) set.add(g.index); else set.delete(g.index) })
                      onChange([...set])
                    }}
                  />
                  <span>{SELECTION_TEXT.selectAll}</span>
                </label>
              ) : null}
            </div>
            {!groups.length ? (
              <div className="ak-no-premade">{SELECTION_TEXT.emptyPremadeGroups}</div>
            ) : (
              <div className="ak-group-list">
                {groups.map((g) => {
                  const checked = selectedIndices.includes(g.index)
                  return (
                    <label key={g.index} className="ak-group-card" style={{ borderColor: `${g.color.fg}55` }}>
                      <div className="ak-group-card-top">
                        <input type="checkbox" checked={checked} onChange={(e) => toggleGroup(g.index, e.target.checked)} />
                        <span className="ak-group-size" style={{ background: g.color.bg, color: g.color.fg }}>{SELECTION_TEXT.bucketSize(g.players.length)}</span>
                        <span className="ak-group-letter">{g.letter}</span>
                      </div>
                      <div className="ak-group-members">
                        {g.players.map((p) => (
                          <div key={p.puuid} className="ak-group-member">
                            {championAvatar(p, 20)}
                            <span className="ak-player-name">{p.gameName}{p.tagLine ? <em>#{p.tagLine}</em> : null}</span>
                          </div>
                        ))}
                      </div>
                    </label>
                  )
                })}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
