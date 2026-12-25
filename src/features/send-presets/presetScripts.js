// 预置脚本源码与默认选项统一放在 core/send-presets/scripts.js（CJS），前后端共用同一份。
import sharedScripts from '../../../core/send-presets/scripts.js'

export const DEFAULT_CODE = sharedScripts.DEFAULT_CODE
export const DEFAULT_RATING_OPTIONS = sharedScripts.DEFAULT_RATING_OPTIONS
export const DEFAULT_JUNGLE_OPTIONS = sharedScripts.DEFAULT_JUNGLE_OPTIONS
export const DEFAULT_PREMADE_OPTIONS = sharedScripts.DEFAULT_PREMADE_OPTIONS
export const createInitialCustomItems = sharedScripts.createInitialCustomItems
export const createInitialFixedItems = sharedScripts.createInitialFixedItems
export const defaultTargetShortcuts = sharedScripts.defaultTargetShortcuts
export const getPresetScriptCode = sharedScripts.getPresetScriptCode
