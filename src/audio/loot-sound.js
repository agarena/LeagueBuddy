const STORAGE_KEY = 'loot-sound-off'

let context = null

export function isLootSoundEnabled() {
  try {
    return localStorage.getItem(STORAGE_KEY) !== '1'
  } catch {
    return true
  }
}

export function setLootSoundEnabled(enabled) {
  try {
    if (enabled) localStorage.removeItem(STORAGE_KEY)
    else localStorage.setItem(STORAGE_KEY, '1')
  } catch {
    /* 本地存储不可用时只在当前页面生效 */
  }
}

function ensureContext() {
  if (context) return context
  if (typeof window === 'undefined') return null
  const Ctor = window.AudioContext || window.webkitAudioContext
  if (!Ctor) return null
  context = new Ctor()
  return context
}

function note(ctx, { freq, at = 0, duration = 0.08, gain = 0.035, type = 'sine', slideTo = null }) {
  const osc = ctx.createOscillator()
  const amp = ctx.createGain()
  const start = ctx.currentTime + at
  const end = start + duration
  osc.type = type
  osc.frequency.setValueAtTime(freq, start)
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, end)
  amp.gain.setValueAtTime(0.0001, start)
  amp.gain.exponentialRampToValueAtTime(gain, start + Math.min(0.018, duration / 3))
  amp.gain.exponentialRampToValueAtTime(0.0001, end)
  osc.connect(amp)
  amp.connect(ctx.destination)
  osc.start(start)
  osc.stop(end + 0.02)
}

export function playLootSound(kind) {
  if (!isLootSoundEnabled()) return
  try {
    const ctx = ensureContext()
    if (!ctx) return
    if (ctx.state === 'suspended') ctx.resume()
    if (kind === 'select') {
      note(ctx, { freq: 720, duration: 0.045, gain: 0.022, type: 'triangle', slideTo: 880 })
    } else if (kind === 'confirm') {
      note(ctx, { freq: 440, duration: 0.075, gain: 0.03, type: 'triangle', slideTo: 660 })
    } else if (kind === 'success') {
      note(ctx, { freq: 523.25, at: 0, duration: 0.11, gain: 0.035, type: 'sine' })
      note(ctx, { freq: 659.25, at: 0.075, duration: 0.11, gain: 0.035, type: 'sine' })
      note(ctx, { freq: 783.99, at: 0.15, duration: 0.16, gain: 0.04, type: 'sine' })
    } else if (kind === 'error') {
      note(ctx, { freq: 190, duration: 0.16, gain: 0.035, type: 'sawtooth', slideTo: 120 })
    }
  } catch {
    /* 音效播放失败不影响操作 */
  }
}
