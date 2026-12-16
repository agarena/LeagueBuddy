export default function PageHead({ code, title, en, meta, actions, strip = [], extra }) {
  return (
    <section className="rd-scope cd-page-head" aria-label={`${title}页头`}>
      <div className="rd-scope-top">
        <div className="rd-scope-title">
          <div className="rd-eyebrow">
            <i className="rd-eyebrow-tick" aria-hidden="true" />
            {code} <em>//</em> {en}
          </div>
          <h1>{title}</h1>
        </div>
        {meta ? <div className="cd-page-meta">{meta}</div> : <div />}
        <div className="rd-scope-actions">{actions}</div>
      </div>
      <div className="rd-scope-strip">
        {strip.map((item, index) => (
          <span className={`rd-strip-item ${item.className || ''}`} key={`${item.label}-${index}`}>
            <label>{item.label}</label>
            <b>
              {item.value}
              {item.tone ? <em className={`is-${item.tone}`}> {item.after || ''}</em> : null}
            </b>
          </span>
        ))}
        {extra}
      </div>
    </section>
  )
}
