'use strict'

function parseUxCommandLine(line, pidHint = null) {
  if (!line) return null
  const text = String(line)
  const pick = (pattern) => {
    const m = text.match(pattern)
    return m ? String(m[1]).replace(/^"|"$/g, '') : null
  }
  const port = Number(pick(/--app-port=("[^"]+"|\S+)/))
  const token = pick(/--remoting-auth-token=("[^"]+"|\S+)/)
  if (!port || !token) return null
  const pidMatch = Number(pick(/--app-pid=("[^"]+"|\S+)/))
  const pid = Number(pidHint) || (pidMatch || null)
  const installDir = pick(/--install-directory=("[^"]+"|\S+)/) || pick(/--product-install-directory=("[^"]+"|\S+)/)
  const region = pick(/--region=("[^"]+"|\S+)/)
  const rsoPlatformId = pick(/--rso[_-]platform[_-]id=("[^"]+"|\S+)/i)
  const originalRsoPlatformId = pick(/--rso[_-]original[_-]platform[_-]id=("[^"]+"|\S+)/i)
  const riotClientPort = Number(pick(/--riotclient-app-port=("[^"]+"|\S+)/)) || 0
  const riotClientAuthToken = pick(/--riotclient-auth-token=("[^"]+"|\S+)/) || ''
  return {
    port,
    token,
    pid,
    protocol: 'https',
    source: 'process',
    installDir: installDir || null,
    region: region || null,
    rsoPlatformId: rsoPlatformId || null,
    originalRsoPlatformId: originalRsoPlatformId || null,
    riotClientPort,
    riotClientAuthToken,
  }
}

module.exports = { parseUxCommandLine }
