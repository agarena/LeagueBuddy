// 找到对局：全屏倒计时 + 金色「接受对局」。只显示真实状态（已接受 / 已拒绝 / 全员已接受），不做假的进度点。
import { useEffect, useRef, useState } from 'react'
import { IconCheck } from '../../components/Icon.jsx'
import { remainingSeconds } from '../../lib/clientRoom.js'
import { artChampionFor } from '../ui.jsx'
import { Backdrop } from '../ui.jsx'

export default function ReadyCheckScreen({ readyCheck, queue, assets, automation, busy, tickNow, onAccept, onDecline }) {
  const check = readyCheck || {}
  const remain = check.active ? remainingSeconds(check.deadlineAt, tickNow) : 0
  // 倒计时环按本次确认出现时看到的最大剩余秒数算比例（客户端只给截止时间，不给总时长）
  const totalRef = useRef(0)
  const [total, setTotal] = useState(0)
  useEffect(() => {
    if (!check.active) { totalRef.current = 0; return undefined }
    if (remain > totalRef.current) { totalRef.current = remain; setTotal(remain) }
    return undefined
  }, [check.active, remain])
  const ratio = total ? Math.max(0, Math.min(1, remain / total)) : 0
  const accepted = !!check.accepted
  const declined = !!check.declined
  const everyone = check.state === 'EveryoneReady'
  const auto = automation && automation.autoAccept
  const delaySec = Number(automation && automation.autoAcceptDelaySec) || 0

  let title = '对局已找到'
  let sub = '请在倒计时结束前接受，超时视为未接受并退出本次队列'
  if (declined) { title = '已拒绝本局'; sub = '稍后会回到房间，可以重新开始匹配' }
  else if (everyone) { title = '所有人已接受'; sub = '即将进入选人' }
  else if (accepted) { title = '已接受'; sub = '等待其他玩家确认；倒计时结束前仍可以点「拒绝」取消接受' }

  return (
    <section className="cl-page lb-screen lb-center-screen lb-found-screen">
      <Backdrop championId={artChampionFor((queue && queue.group) || 'sr', assets)} assets={assets} />
      <div className="lb-found">
        <div className="lb-found-card">
          <span className="lb-pill"><i />匹配成功{(queue && queue.name) ? ` · ${queue.name}` : ''}</span>
          <div className={'lb-ring' + (remain <= 3 && !declined && !everyone ? ' low' : '')} style={{ '--p': declined || everyone ? 1 : ratio }} role="timer" aria-label="剩余秒数">
            <b>{declined || everyone ? <IconCheck size={56} /> : remain}</b>
            {declined || everyone ? null : <span>秒</span>}
          </div>
          <h1 className="lb-found-title">{title}</h1>
          <p className="lb-found-sub">{sub}</p>
          <button
            type="button"
            className={'lb-btn lb-btn-gold lb-accept' + (accepted ? ' done' : '')}
            disabled={!!busy || accepted || declined}
            onClick={onAccept}
          >
            {accepted ? <><IconCheck size={20} />已接受</> : busy === 'ready:accept' ? '正在接受…' : '接受对局'}
          </button>
          <button type="button" className="lb-btn-text danger" style={{ marginTop: 10 }} disabled={!!busy || declined} onClick={onDecline}>
            {accepted ? '拒绝（取消接受）' : '拒绝这局'}
          </button>
          <div className="lb-found-foot">
            {auto ? <span>自动接受已开启{delaySec ? `（等待 ${delaySec} 秒后自动接受）` : '（立即自动接受）'}</span> : <span>自动接受未开启 · 开关在房间右上角</span>}
          </div>
        </div>
      </div>
    </section>
  )
}
