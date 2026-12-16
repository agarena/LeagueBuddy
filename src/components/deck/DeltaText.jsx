import { formatDeltaText } from '../../lib/deckFormat.js'

export default function DeltaText({ value, className = '' }) {
  const { text, direction } = formatDeltaText(value)
  return <span className={`cd-delta is-${direction} ${className}`.trim()}>{text}</span>
}
