import { Component } from 'react'

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { error: null, stack: null, copied: false }
  }

  static getDerivedStateFromError(error) {
    return { error: error && error.message ? error.message : String(error) }
  }

  componentDidCatch(error, info) {
    this.setState({ stack: (info && info.componentStack) || '' })
    try {
      document.getElementById('boot-splash')?.remove()
    } catch {
      /* ignore */
    }

    console.error('[UI ErrorBoundary]', error, info)
  }

  buildErrorText() {
    const lines = [
      'LeagueBuddy 界面错误',
      `时间: ${new Date().toISOString()}`,
      `版本: ${(typeof window !== 'undefined' && window.lol && window.lol.__version) || '未知'}`,
      `错误信息: ${this.state.error || ''}`,
    ]
    if (this.state.stack) lines.push(`组件栈:\n${this.state.stack}`)
    if (typeof window !== 'undefined') {
      lines.push(`页面: ${location.href}`)
      lines.push(`环境: ${navigator.userAgent}`)
    }
    return lines.join('\n')
  }

  async copyError() {
    const text = this.buildErrorText()
    try {
      if (typeof window !== 'undefined' && window.lol && typeof window.lol.copyText === 'function') {
        await window.lol.copyText(text)
      } else if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(text)
      }
      this.setState({ copied: true })
      setTimeout(() => this.setState({ copied: false }), 2000)
    } catch {
      /* ignore */
    }
  }

  render() {
    if (this.state.error) {
      return (
        <div className="eb-wrap">
          <div className="eb-card">
            <div className="eb-icon">!</div>
            <div className="eb-title">界面出错了</div>
            <div className="eb-msg">{this.state.error}</div>
            <div className="eb-actions">
              <button className="btn" onClick={() => { this.setState({ error: null, stack: null }); location.reload() }}>
                重新加载
              </button>
              <button className="btn" onClick={() => this.copyError()}>
                {this.state.copied ? '已复制错误信息' : '复制错误信息'}
              </button>
              <button className="btn primary" onClick={() => this.setState({ error: null, stack: null })}>
                忽略，继续用
              </button>
            </div>
            {this.state.stack ? (
              <details className="eb-details">
                <summary>技术细节</summary>
                <pre>{this.buildErrorText()}</pre>
              </details>
            ) : null}
          </div>
        </div>
      )
    }
    return this.props.children
  }
}
