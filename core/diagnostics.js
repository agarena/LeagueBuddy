'use strict'

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function redactSensitive(input) {
  let text = input == null ? '' : String(input)
  if (!text) return ''

  text = text.replace(/(--remoting-auth-token)(=|\s+)("[^"]*"|\S+)/gi, '$1$2<redacted>')
  text = text.replace(/(--riotclient-auth-token)(=|\s+)("[^"]*"|\S+)/gi, '$1$2<redacted>')
  text = text.replace(/\briot:[^\s@"']+/gi, 'riot:<redacted>')
  text = text.replace(/\b(Basic)\s+[A-Za-z0-9+/=]{6,}/gi, '$1 <redacted>')
  text = text.replace(
    /\b(authorization|proxy-authorization|cookie|set-cookie|x-riot-token)\b(\s*[:=]\s*)[^\r\n]+/gi,
    '$1$2<redacted>'
  )
  text = text.replace(
    /((?:^|[\s,{["'])(?:access[_-]?token|refresh[_-]?token|auth[_-]?token|token|password|passwd|secret|api[_-]?key)["']?\s*[:=]\s*["']?)[^\s"'&,}\]]+/gi,
    '$1<redacted>'
  )
  text = text.replace(/(https?:\/\/[^\s/:@]+:)[^\s/@]+(@)/gi, '$1<redacted>$2')
  return text
}

function formatContext(context) {
  if (!context || typeof context !== 'object') return []
  const lines = []
  for (const [key, value] of Object.entries(context)) {
    if (value == null || value === '') continue
    if (Array.isArray(value)) {
      if (!value.length) continue
      lines.push(`${key}:`)
      for (const item of value) lines.push(`  - ${redactSensitive(item)}`)
      continue
    }
    if (typeof value === 'object') {
      try {
        lines.push(`${key}: ${redactSensitive(JSON.stringify(value))}`)
      } catch {
        lines.push(`${key}: [无法序列化]`)
      }
      continue
    }
    lines.push(`${key}: ${redactSensitive(value)}`)
  }
  return lines
}

function buildDiagnostic({ code, title, reason, error, context } = {}) {
  const lines = []
  lines.push('LeagueBuddy 错误诊断信息')
  lines.push(`时间: ${new Date().toISOString()}`)
  if (code) lines.push(`错误码: ${code}`)
  if (title) lines.push(`标题: ${title}`)
  if (reason) lines.push(`说明: ${redactSensitive(reason)}`)
  const ctx = formatContext(context)
  if (ctx.length) {
    lines.push('现场信息:')
    for (const line of ctx) lines.push(`  ${line}`)
  }
  if (error) {
    const message = (error && error.message) || String(error)
    if (message && message !== reason) lines.push(`错误信息: ${redactSensitive(message)}`)
    const stack = error && error.stack
    if (stack) lines.push(`错误堆栈:\n${redactSensitive(stack)}`)
    if (error && error.code && String(error.code) !== String(code || '')) {
      lines.push(`原始错误码: ${error.code}`)
    }
  }
  return lines.join('\n')
}

function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]))
}

function formatErrorPageHtml({ title, detail, code, reason, solutions, logFile } = {}) {
  const solutionHtml = Array.isArray(solutions) && solutions.length
    ? `<div class="box"><div class="box-title">可以这样处理</div><ol>${solutions.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ol></div>`
    : ''
  const reasonHtml = reason ? `<p>${escapeHtml(reason)}</p>` : ''
  const codeHtml = code ? `<p class="code-line">错误码：<code>${escapeHtml(code)}</code></p>` : ''
  const logHtml = logFile ? `<p>日志文件：<code>${escapeHtml(logFile)}</code></p>` : ''
  const safeDetail = redactSensitive(detail || '')
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>LeagueBuddy</title>
<style>
html,body{margin:0;height:100%;background:#0a0e14;color:#eef4fa;font:14px/1.65 "Microsoft YaHei UI","Microsoft YaHei","PingFang SC","Segoe UI",sans-serif}
main{max-width:800px;margin:0 auto;padding:48px 28px 64px}
.tag{font-size:12px;letter-spacing:.16em;color:#c8aa6e;margin-bottom:10px}
h1{margin:0 0 12px;font-size:22px}
p{margin:10px 0;color:#a9b8c9}
pre{margin:14px 0;padding:14px 16px;border:1px solid #2c3c50;border-radius:8px;background:#111a26;color:#eef4fa;white-space:pre-wrap;word-break:break-word;font:12px/1.6 Consolas,"Microsoft YaHei",monospace;user-select:text}
code{padding:2px 6px;border-radius:4px;background:#17202e;color:#f0e6d2;font:12px Consolas,monospace;user-select:text;word-break:break-all}
.box{margin:14px 0;padding:12px 16px;border:1px solid #2c3c50;border-radius:8px;background:#111a26}
.box-title{font-weight:700;color:#f0e6d2;margin-bottom:6px}
ol{margin:0;padding-left:20px;color:#c8d4e2}
li{margin:4px 0}
.actions{display:flex;flex-wrap:wrap;gap:10px;margin:16px 0}
button{cursor:pointer;border:1px solid #2c3c50;border-radius:6px;background:#17202e;color:#eef4fa;padding:8px 14px;font:13px "Microsoft YaHei UI","Microsoft YaHei",sans-serif}
button.primary{border-color:#c8aa6e;background:#c8aa6e;color:#111a26;font-weight:700}
button:hover{opacity:.9}
.tip{margin-top:18px;font-size:12px;color:#7f8fa3}
.code-line{font-size:12px}
</style></head><body><main>
<div class="tag">LEAGUEBUDDY</div>
<h1>${escapeHtml(title || '程序启动遇到问题')}</h1>
<p>程序没有正常进入主界面。请按照下面的提示处理，或把错误信息/日志发给开发者。</p>
${reasonHtml}
${solutionHtml}
${codeHtml}
<pre id="diagText">${escapeHtml(safeDetail)}</pre>
${logHtml}
<div class="actions">
  <button class="primary" onclick="copyDiagnostic()">复制错误信息</button>
  <button onclick="openLogFolder()">打开日志目录</button>
  <button onclick="retryUI()">重试进入主界面</button>
  <button onclick="window.close()">关闭窗口</button>
</div>
<div class="tip">提示：如果按钮不可用，可直接选中上方文本复制。日志通常位于 程序文件\\userdata\\startup.log。</div>
<script>
function getDiag(){var el=document.getElementById('diagText');return el?el.textContent:'';}
function copyDiagnostic(){
  var text=getDiag();
  try{
    if(window.lol&&window.lol.copyText){window.lol.copyText(text).then(function(r){if(r&&r.ok)document.title='已复制';}).catch(function(){});}
  }catch(e){}
  try{var ta=document.createElement('textarea');ta.value=text;document.body.appendChild(ta);ta.select();document.execCommand('copy');document.body.removeChild(ta);}catch(e){}
}
function openLogFolder(){try{if(window.lol&&window.lol.openLogFolder)window.lol.openLogFolder();}catch(e){}}
function retryUI(){try{if(window.lol&&window.lol.retryMainUI)window.lol.retryMainUI();}catch(e){}}
</script>
</main></body></html>`
}

module.exports = {
  redactSensitive,
  buildDiagnostic,
  formatErrorPageHtml,
  escapeHtml,
}
