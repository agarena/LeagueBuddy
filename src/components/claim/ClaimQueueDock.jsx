const SOURCE_LABELS = {
  manual: '手动领取',
  auto: '启动自动领取',
  'auto-manual': '自动领取试跑',
}

const STATUS_LABELS = {
  queued: '排队中',
  running: '进行中',
  ok: '成功',
  skipped: '已跳过',
  failed: '失败',
}

function jobSummary(job) {
  const tasks = job.tasks || []
  const done = tasks.filter((task) => task.status !== 'queued' && task.status !== 'running').length
  const active = tasks.some((task) => task.status === 'running')
  if (job.status === 'queued') return '排队中'
  if (job.status === 'running') return `进行中 ${Math.max(1, Math.min(tasks.length, done + (active ? 1 : 0)))}/${tasks.length}`
  if (job.status === 'completed') return `完成 ${tasks.length}/${tasks.length}`
  if (job.status === 'partial') return `部分完成 ${done}/${tasks.length}`
  if (job.status === 'failed') return '执行失败'
  return ''
}

function jobTone(job) {
  if (job.status === 'completed') return 'is-done'
  if (job.status === 'failed') return 'is-fail'
  if (job.status === 'partial') return 'is-warn'
  if (job.status === 'running') return 'is-running'
  return 'is-queued'
}

function formatClock(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

function TaskMark({ status }) {
  if (status === 'running') return <span className="cq-mark is-running" aria-hidden="true"><i className="spin" /></span>
  if (status === 'ok') return <span className="cq-mark is-ok" aria-hidden="true">✓</span>
  if (status === 'skipped') return <span className="cq-mark is-skip" aria-hidden="true">－</span>
  if (status === 'failed') return <span className="cq-mark is-fail" aria-hidden="true">×</span>
  return <span className="cq-mark is-queued" aria-hidden="true" />
}

export default function ClaimQueueDock({ queue, collapsed, refreshing = false, onToggle, onOpenJob }) {
  const jobs = (queue && queue.jobs) || []
  if (!jobs.length) return null
  const activeJob = jobs.find((job) => job.status === 'running' || job.status === 'queued')
  const visibleJobs = jobs.slice(0, 4)
  const runningCount = jobs.filter((job) => job.status === 'running' || job.status === 'queued').length

  if (collapsed) {
    return (
      <button type="button" className="claim-queue-pill" onClick={onToggle} aria-label="展开领取队列">
        <span className={`cq-dot${activeJob ? ' is-active' : ''}`} aria-hidden="true" />
        <b>领取队列</b>
        <span>{activeJob ? jobSummary(activeJob) : `${jobs.length} 次记录`}</span>
      </button>
    )
  }

  return (
    <aside className="claim-queue-dock" aria-label="领取队列">
      <header className="cq-head">
        <div className="cq-head-main">
          <span className={`cq-dot${activeJob ? ' is-active' : ''}`} aria-hidden="true" />
          <div>
            <b>领取队列</b>
            <small>{refreshing ? '队列已完成，正在刷新页面状态…' : activeJob ? `${runningCount} 个任务在后台执行` : '后台没有正在执行的任务'}</small>
          </div>
        </div>
        <button type="button" className="cq-collapse" onClick={onToggle} aria-label="收起领取队列">收起</button>
      </header>
      <div className="cq-jobs">
        {visibleJobs.map((job) => (
          <section key={job.id} className={`cq-job ${jobTone(job)}`}>
            <div className="cq-job-head">
              <span className="cq-job-source">{SOURCE_LABELS[job.source] || '领取'}</span>
              <span className="cq-job-time">{formatClock(job.createdAt)}</span>
              <em className="cq-job-state">{jobSummary(job)}</em>
              {job.finishedAt ? (
                <button type="button" className="cq-job-detail" onClick={() => onOpenJob && onOpenJob(job)}>详情</button>
              ) : null}
            </div>
            <div className="cq-task-list">
              {(job.tasks || []).map((task) => {
                const shortLabel = String(task.label || '').replace(/^赏金[魄瑰]罗商店·/, '')
                const rawSummary = String(task.summary || STATUS_LABELS[task.status] || '')
                const summary = shortLabel && rawSummary.startsWith(shortLabel)
                  ? rawSummary.slice(shortLabel.length).replace(/^[:：]\s*/, '')
                  : rawSummary
                return (
                  <div key={task.id} className={`cq-task is-${task.status}`}>
                    <TaskMark status={task.status} />
                    <div className="cq-task-body">
                      <b>{task.label}</b>
                      <span>{summary}</span>
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
        ))}
        {jobs.length > visibleJobs.length ? <div className="cq-more">还有 {jobs.length - visibleJobs.length} 次更早的领取记录</div> : null}
      </div>
    </aside>
  )
}
