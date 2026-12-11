// Integration adapter: only the vendored input addon is exposed. Requiring this
// module never installs a hook; callers must explicitly initialize the runtime.
import * as input from '../../../native/win32-x64/lib/input'

export * from '../../../native/win32-x64/lib/input'
export const nativeInput = input

export const NATIVE_SUPPORT = {
  nativeInput: {
    get available() {
      return process.platform === 'win32' && input.isLoaded() && input.instance.isInstalled
    },
    availableOnCurrentPlatform: process.platform === 'win32',
    requiresElevation: true
  }
}

export function initializeNativeRuntime() {
  if (process.platform !== 'win32') {
    throw new Error('Akari native input supports Windows x64 only')
  }
  input.load()
  input.instance.install()
  process.once('exit', () => {
    if (input.instance.isInstalled) input.instance.uninstall()
  })
  return { isElevated: null, inputInitializationError: undefined }
}
