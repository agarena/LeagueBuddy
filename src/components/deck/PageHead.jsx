export default function PageHead({ code, en, title, meta, actions, strip = [] }) {
  return (
    <section className="cd-scope-head" aria-label={`${title}页头`}>
      <div className="cd-scope-top">
        <div className="cd-scope-title">
          <div className="cd-eyebrow">
            <i className="cd-eyebrow-tick" aria-hidden="true" />
            {code} <em>//</em> {en}
          </div>
          <h1 className="cd-page-title">{title}</h1>
        </div>
        {meta ? <div className="cd-scope-meta">{meta}</div> : <div />}
        <div className="cd-scope-actions">{actions}</div>
      </div>
      {strip.length ? (
        <div className="cd-scope-strip">
          {strip.map((item, index) => (
            <span className={`cd-scope-item ${item.className || ''}`.trim()} key={`${item.label}-${index}`}>
              <label>{item.label}</label>
              <b>
                {item.value}
                {item.after ? <em className={item.tone ? `is-${item.tone}` : ''}> {item.after}</em> : null}
              </b>
            </span>
          ))}
        </div>
      ) : null}
    </section>
  )
}
