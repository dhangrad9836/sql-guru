/* Minimal static server for local preview. Run: bun run dev */
import path from 'node:path';
import fs from 'node:fs';

const root = path.resolve(import.meta.dir, '..');
const port = Number(process.env.PORT || 4173);

const server = Bun.serve({
  hostname: '127.0.0.1',
  port,
  async fetch(req) {
    const url = new URL(req.url);
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/' || rel === '') rel = '/index.html';
    const filePath = path.join(root, rel);
    if (!filePath.startsWith(root)) return new Response('Forbidden', { status: 403 });
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      return new Response('Not found: ' + rel, { status: 404, headers: { 'content-type': 'text/plain' } });
    }
    const file = Bun.file(filePath);
    const headers = {};
    if (filePath.endsWith('.wasm')) headers['content-type'] = 'application/wasm';
    if (filePath.endsWith('.js')) headers['content-type'] = 'text/javascript; charset=utf-8';
    return new Response(file, { headers });
  },
});

console.log('MRI·SQL preview → http://127.0.0.1:' + server.port);
console.log('Serving ' + root);
