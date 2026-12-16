import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const experimentRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const server = await createServer({
  configFile: path.join(experimentRoot, 'vite.config.mjs'),
  root: experimentRoot,
})
await server.listen()
server.printUrls()
