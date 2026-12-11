import fs from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const modelDir = path.join(root, 'resources', 'models', 'asr-zh')
const manifest = JSON.parse(await fs.readFile(path.join(modelDir, 'MODEL.json'), 'utf8'))
const cacheDir = path.join(root, '.tmp', 'models')
const archive = path.join(cacheDir, path.basename(new URL(manifest.release).pathname))
const required = [...Object.keys(manifest.files), 'LICENSE-2.0.txt', 'MODEL.json']
const complete = await Promise.all(required.map((name) => fs.access(path.join(modelDir, name)).then(() => true, () => false)))
if (complete.every(Boolean)) {
  console.log('Model files already present')
  process.exit(0)
}

await fs.mkdir(cacheDir, { recursive: true })
let archiveHash = ''
try {
  archiveHash = crypto.createHash('sha256').update(await fs.readFile(archive)).digest('hex')
} catch {}

if (archiveHash !== manifest.releaseSha256) {
  console.log('Downloading speech model from upstream...')
  const response = await fetch(manifest.release, { redirect: 'follow' })
  if (!response.ok || !response.body) throw new Error(`Model download failed: HTTP ${response.status}`)
  await pipeline(response.body, (await import('node:fs')).createWriteStream(archive))
  archiveHash = crypto.createHash('sha256').update(await fs.readFile(archive)).digest('hex')
  if (archiveHash !== manifest.releaseSha256) throw new Error('Downloaded model SHA256 does not match MODEL.json')
}

await fs.mkdir(modelDir, { recursive: true })
await fs.copyFile(path.join(modelDir, 'MODEL.json'), path.join(cacheDir, 'MODEL.json'))
await fs.copyFile(path.join(modelDir, 'LICENSE-2.0.txt'), path.join(cacheDir, 'LICENSE-2.0.txt'))
const extract = (await import('node:child_process')).execFileSync
extract('tar', ['-xjf', archive, '-C', cacheDir])
const candidates = [cacheDir, path.join(cacheDir, path.basename(archive).replace(/\.tar\.bz2$/, ''))]
const sourceDir = []
for (const dir of candidates) {
  try {
    const entries = await fs.readdir(dir)
    if (entries.includes('encoder.int8.onnx')) sourceDir.push(dir)
  } catch {}
}
if (!sourceDir.length) throw new Error('Downloaded archive does not contain the expected model files')
const source = sourceDir[0]
for (const [name, meta] of Object.entries(manifest.files)) {
  const from = path.join(source, name)
  const to = path.join(modelDir, name)
  const data = await fs.readFile(from)
  if (data.length !== meta.bytes) throw new Error(`Model file size mismatch: ${name}`)
  const hash = crypto.createHash('sha256').update(data).digest('hex')
  if (hash !== meta.sha256) throw new Error(`Model file SHA256 mismatch: ${name}`)
  await fs.copyFile(from, to)
}
console.log('Speech model installed and verified')
