// docs/ を、GitHub Pages と同じ /ai-slop/ の下で配る。
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const docs = fileURLToPath(new URL('../../docs/', import.meta.url));
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

createServer(async (request, response) => {
  const { pathname } = new URL(request.url ?? '/', 'http://localhost');
  if (!pathname.startsWith('/ai-slop/')) { response.writeHead(404).end(); return; }
  const name = normalize(decodeURIComponent(pathname.slice('/ai-slop/'.length)) || 'index.html');
  try {
    if (name.startsWith('..')) throw new Error();
    const file = name.endsWith('/') ? join(name, 'index.html') : name;
    const body = await readFile(join(docs, file));
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body);
  } catch { response.writeHead(404).end(); }
}).listen(4173, 'localhost');
