// 阿卡丽组件共享的 i18n：直接用阿卡丽自带的中文语言包，并切换为 zh-CN。
import dayjs from 'dayjs'
import duration from 'dayjs/plugin/duration'
import relativeTime from 'dayjs/plugin/relativeTime'
import { i18next } from '@renderer-shared/i18n/index'

let ready = false

dayjs.extend(relativeTime)
dayjs.extend(duration)

export function ensureAkariI18n() {
  if (!ready) {
    ready = true
    try {
      i18next.changeLanguage('zh-CN')
    } catch {
      /* ignore */
    }
  }
  return i18next
}
