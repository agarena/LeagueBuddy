import React from 'react'
import { createRoot } from 'react-dom/client'
import '../../../src/styles.css'
import MatchStatsPage from '../../../src/pages/MatchStatsPage.jsx'
import { staticApi } from './staticApi.js'
import './baseline.css'

function BaselineReplay() {
  return (
    <div className="app baseline-lab">
      <div className="baseline-ribbon">
        <b>战绩页重构实验</b>
        <span className="baseline-pill">现状回放</span>
        <span>静态快照 · 本机 1000 场对局</span>
        <span className="baseline-hint">仅实验目录 · 不改主项目代码</span>
        <a className="baseline-link" href="./redesign.html">阶段 3 风格方案 · 战绩指挥台 →</a>
      </div>
      <MatchStatsPage api={staticApi} visible />
    </div>
  )
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BaselineReplay />
  </React.StrictMode>
)
