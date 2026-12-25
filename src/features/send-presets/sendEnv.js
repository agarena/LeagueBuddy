import { createContext } from 'react'

// 原生输入可用性环境：来自主进程实时状态，仅通过原有禁用态与原版文案提示体现，不新增界面控件。
export const SendEnvContext = createContext({
  shortcutUnavailableReason: '',
  inGameNativeReason: '',
})
