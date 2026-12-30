// Tiny static server for local testing: npm start
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
const root = resolve(new URL('..', import.meta.url).pathname);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };
const port = process.env.PORT || 8080;
http.createServer(async (req, res) => {
  let path = normalize(join(root, decodeURIComponent(req.url.split('?')[0])));
  if (path !== root && !path.startsWith(root + sep)) { res.writeHead(403).end(); return; }
  if (path === root || req.url.endsWith('/')) path = join(path, 'index.html');
  try { const data = await readFile(path); res.writeHead(200, { 'Content-Type': types[extname(path)] || 'application/octet-stream' }).end(data); }
  catch { res.writeHead(404).end('Not found'); }
}).listen(port, () => console.log(`http://localhost:${port}`));
