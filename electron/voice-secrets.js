'use strict'

function createVoiceSecrets({ safeStorage } = {}) {
  const storage = safeStorage || require('electron').safeStorage
  return {
    isAvailable() {
      return !!storage && typeof storage.isEncryptionAvailable === 'function' && storage.isEncryptionAvailable()
    },
    encrypt(value) {
      if (!this.isAvailable()) throw new Error('系统凭据加密不可用')
      return storage.encryptString(String(value || '')).toString('base64')
    },
    decrypt(value) {
      if (!value) return ''
      if (!this.isAvailable()) throw new Error('系统凭据解密不可用')
      return storage.decryptString(Buffer.from(String(value), 'base64'))
    },
  }
}

module.exports = { createVoiceSecrets }
