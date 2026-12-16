export default function Segmented({ value, options = [], onChange, ariaLabel, className = '' }) {
  return (
    <div className={`cd-segmented ${className}`.trim()} role="tablist" aria-label={ariaLabel}>
      {options.map((option) => {
        const key = Array.isArray(option) ? option[0] : option.value
        const label = Array.isArray(option) ? option[1] : option.label
        const active = key === value
        return (
          <button
            key={String(key)}
            type="button"
            role="tab"
            aria-selected={active}
            className={'cd-seg-btn' + (active ? ' is-active' : '')}
            onClick={() => {
              if (!active && onChange) onChange(key)
            }}
          >
            {label}
          </button>
        )
      })}
    </div>
  )
}
