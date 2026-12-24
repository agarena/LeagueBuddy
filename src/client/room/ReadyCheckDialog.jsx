// 找到对局：盖在房间上方的接受弹窗（倒计时环 + 金色接受 + 拒绝）。
// 只显示真实状态（已接受 / 已拒绝 / 全员已接受），不做假的进度点。
import { useEffect, useRef, useState } from 'react'
import { IconCheck } from '../../components/Icon.jsx'
import { remainingSeconds } from '../../lib/clientRoom.js'

export default function ReadyCheckDialog({ readyCheck, queue, automation, busy, tickNow, onAccept, onDecline }) {
  const check = readyCheck || {}
  const active = !!check.active
  const remain = active ? remainingSeconds(check.deadlineAt, tickNow) : 0
  // 倒计时环按本次确认出现时看到的最大剩余秒数算比例（客户端只给截止时间，不给总时长）
  const totalRef = useRef(0)
  const [total, setTotal] = useState(0)
  useEffect(() => {
    if (!active) { totalRef.current = 0; return undefined }
    if (remain > totalRef.current) { totalRef.current = remain; setTotal(remain) }
    return undefined
  }, [active, remain])
  const ratio = total ? Math.max(0, Math.min(1, remain / total)) : 0
  const accepted = !!check.accepted
  const declined = !!check.declined
  const everyone = check.state === 'EveryoneReady'
  const auto = automation && automation.autoAccept
  const delaySec = Number(automation && automation.autoAcceptDelaySec) || 0
  const done = declined || everyone

  let title = '准备进入选人'
  let sub = '请在倒计时内接受，超时视为未接受并退出本次队列'
  if (declined) { title = '已拒绝本局'; sub = '稍后会回到房间，可以重新开始匹配' }
  else if (everyone) { title = '所有人已接受'; sub = '即将进入选人' }
  else if (accepted) { title = '已接受'; sub = '等待其他玩家确认；倒计时结束前仍可以点「拒绝」取消接受' }

  return (
    <div className={'lb-ready-mask' + (active ? ' open' : '')} role="dialog" aria-modal="true" aria-label="对局已找到">
      <div className="lb-ready-card">
        <span className="lb-ready-pill"><i />对局已找到</span>
        <h2>{title}</h2>
        <p className="lb-ready-sub">{queue && queue.name ? `${queue.name} · ` : ''}{sub}</p>
        <div className={'lb-ready-ring' + (remain <= 5 && !done ? ' low' : '')} style={{ '--p': done ? 1 : ratio }} role="timer" aria-label="剩余秒数">
          <b>{done ? <IconCheck size={56} /> : remain}</b>
          {done ? null : <span>秒</span>}
        </div>
        <div className="lb-ready-acts">
          <button
            type="button"
            className={'lb-b2 lb-b2-gold lb-ready-accept' + (accepted ? ' done' : '')}
            disabled={!!busy || accepted || declined}
            onClick={onAccept}
          >
            {accepted ? '已接受 · 等待其他玩家确认' : busy === 'ready:accept' ? '正在接受…' : '接受对局'}
          </button>
          <button type="button" className="lb-b2 lb-ready-decline" disabled={!!busy || declined} onClick={onDecline}>
            {accepted ? '拒绝（取消接受）' : '拒绝'}
          </button>
        </div>
        <div className="lb-ready-foot">
          {auto ? <span>自动接受已开启{delaySec ? `（等待 ${delaySec} 秒后自动接受）` : ' · 立即自动接受'}</span> : <span>自动接受未开启 · 开关在房间右上角</span>}
        </div>
      </div>
    </div>
  )
}
