import { useState } from 'react'
import {
  PREVIEW_TEXT,
  JUNGLE_CONFIG_OPTIONS,
  JUNGLE_DISPLAY_OPTIONS,
  PANE_DESCRIPTIONS,
  RATING_CONFIG_OPTIONS,
  RATING_DISPLAY_OPTIONS,
} from '../akariI18n.js'
import {
  NameDisplayStrategySelector,
  PlayerSelectionPanel,
  PremadeSelectionPanel,
  PresetDisplayOptionsPanel,
  PresetSendControls,
  PreviewPanel,
} from './PresetWidgets.jsx'

export default function NativePresetPane({
  kind,
  options,
  onUpdateOptions,
  gamePhase,
  canSend,
  teams,
  selectedPuuids,
  onSelectedPuuidsChange,
  selectedIndices,
  onSelectedIndicesChange,
  occupiedMap,
  onDryRunLines,
  onSendTarget,
  onToast,
}) {
  const [previewedLines, setPreviewedLines] = useState(null)
  const presetLabel = kind === 'rating' ? '表现评分' : kind === 'jungle' ? '打野偏好' : '组队状况'

  async function handleDryRun(targetId) {
    try {
      const lines = await onDryRunLines(targetId)
      setPreviewedLines({ targetId, createdAt: Date.now(), lines: Array.isArray(lines) ? lines : [] })
    } catch (error) {
      onToast(error?.message || '生成失败')
    }
  }

  function handleSend(targetId) {
    onSendTarget(targetId)
  }

  return (
    <div className="ak-native-pane">
      <div className="ak-pane-desc">{PANE_DESCRIPTIONS[kind]}</div>

      <div className="ak-pt-4">
        <PresetSendControls
          shortcuts={options.targetShortcuts || { friendly: null, enemy: null, all: null }}
          onSetShortcut={(target, shortcut) => onUpdateOptions({ targetShortcuts: { ...(options.targetShortcuts || {}), [target]: shortcut } })}
          gamePhase={gamePhase}
          canSend={canSend}
          occupiedMap={occupiedMap}
          idPrefix={kind}
          onSend={handleSend}
          onDryRun={handleDryRun}
        />
      </div>

      <PreviewPanel
        previewedLines={previewedLines}
        constrained={false}
        onClose={() => setPreviewedLines(null)}
        onCopy={(text) => {
          const done = () => onToast(PREVIEW_TEXT.copied)
          if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, done)
          else done()
        }}
      />

      {kind === 'rating' ? (
        <>
          <PresetDisplayOptionsPanel title="展示元素" options={RATING_DISPLAY_OPTIONS} values={options} onToggle={(key, val) => onUpdateOptions({ [key]: val })} />
          <PresetDisplayOptionsPanel title="配置" options={RATING_CONFIG_OPTIONS} values={options} onToggle={(key, val) => onUpdateOptions({ [key]: val })} />
          <NameDisplayStrategySelector value={options.nameDisplayStrategy} onChange={(nameDisplayStrategy) => onUpdateOptions({ nameDisplayStrategy })} />
          <PlayerSelectionPanel teams={teams} selectedPuuids={selectedPuuids} onChange={onSelectedPuuidsChange} />
        </>
      ) : null}

      {kind === 'jungle' ? (
        <>
          <PresetDisplayOptionsPanel title="展示模块" options={JUNGLE_DISPLAY_OPTIONS} values={options} onToggle={(key, val) => onUpdateOptions({ [key]: val })} />
          <PresetDisplayOptionsPanel title="配置" options={JUNGLE_CONFIG_OPTIONS} values={options} onToggle={(key, val) => onUpdateOptions({ [key]: val })} />
          <NameDisplayStrategySelector value={options.nameDisplayStrategy} onChange={(nameDisplayStrategy) => onUpdateOptions({ nameDisplayStrategy })} />
          <PlayerSelectionPanel teams={teams} selectedPuuids={selectedPuuids} onChange={onSelectedPuuidsChange} />
        </>
      ) : null}

      {kind === 'premade' ? (
        <>
          <NameDisplayStrategySelector value={options.nameDisplayStrategy} onChange={(nameDisplayStrategy) => onUpdateOptions({ nameDisplayStrategy })} />
          <PremadeSelectionPanel teams={teams} selectedIndices={selectedIndices} onChange={onSelectedIndicesChange} />
        </>
      ) : null}
    </div>
  )
}
