// A small web server for the built apps, so the browser tests see them as a real site would.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { join, normalize, extname, sep } from 'node:path'
import { gzipSync } from 'node:zlib'

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
  '.sql': 'text/plain',
}

export async function serve(root) {
  const base = normalize(root)
  const server = createServer(async (req, res) => {
    const path = normalize(join(base, decodeURIComponent(new URL(req.url, 'http://x').pathname)))
    if (path !== base && !path.startsWith(base + sep)) {
      res.writeHead(403)
      return res.end()
    }
    try {
      const body = await readFile(path === base ? join(base, 'pos.html') : path)
      // compressed like GitHub Pages does, so loading times mean something
      const gzip = /gzip/.test(req.headers['accept-encoding'] || '')
      res.writeHead(200, {
        'content-type': types[extname(path)] || 'application/octet-stream',
        ...(gzip ? { 'content-encoding': 'gzip' } : {}),
      })
      res.end(gzip ? gzipSync(body) : body)
    } catch {
      res.writeHead(404)
      res.end('Not found')
    }
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () =>
      new Promise((r) => {
        server.closeAllConnections()
        server.close(r)
      }),
  }
}
