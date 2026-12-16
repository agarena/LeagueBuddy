export default function StatusChip({ tone = '', children, title, className = '' }) {
  return (
    <span className={`cd-chip ${tone ? `is-${tone}` : ''} ${className}`.trim()} title={title}>
      {children}
    </span>
  )
}
