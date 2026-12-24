// 阿卡丽组件里 useNumberFormatter 读取语言设置；这里固定为中文，避免引入它的 pinia store。
export function useAppCommonStore() {
  return { settings: { locale: 'zh-CN' } }
}
