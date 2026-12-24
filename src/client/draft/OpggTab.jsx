// 选人页签「OP.GG」：直接嵌入阿卡丽的 OP.GG 窗口组件（Vue 岛），数据经主进程代理请求 OP.GG。
import AkariOpgg from '../../vendor-ui/AkariOpgg.jsx'

export default function OpggTab({ assets, mode, selectedChampionId = 0 }) {
  return <AkariOpgg assets={assets} mode={mode || 'ranked'} championId={Number(selectedChampionId) || 0} />
}
