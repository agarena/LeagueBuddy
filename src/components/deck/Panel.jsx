export default function Panel({ code, title, en, meta, foot, className = '', bodyClassName = '', delay = 0, children }) {
  return (
    <section className={`cd-panel ${className}`.trim()} style={{ '--cd-delay': `${delay}ms` }}>
      <header className="cd-panel-head">
        <div className="cd-panel-id">
          {code ? <span className="cd-panel-code">{code}</span> : null}
          {title ? <h2 className="cd-panel-title">{title}</h2> : null}
          {en ? <span className="cd-panel-en">{en}</span> : null}
        </div>
        {meta ? <div className="cd-panel-meta">{meta}</div> : null}
      </header>
      <div className={`cd-panel-body ${bodyClassName}`.trim()}>{children}</div>
      {foot ? <footer className="cd-panel-foot">{foot}</footer> : null}
    </section>
  )
}
