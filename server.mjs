import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { spawn } from 'node:child_process';

const types = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};
const server = createServer(async (req, res) => {
  try {
    const route = new URL(req.url, 'http://127.0.0.1').pathname;
    const file = route === '/' ? 'studio.html' : route.slice(1);
    if (
      !/^(?:(?:js|css|studio|assets)\/(?:[\w-]+\/)*[\w.-]+|(?:studio|order|index)\.html)$/.test(file) ||
      !types[extname(file)]
    )
      throw Error();
    const bytes = await readFile(new URL(file, import.meta.url));
    res.writeHead(200, { 'Content-Type': types[extname(file)], 'Cache-Control': 'no-store' });
    res.end(bytes);
  } catch {
    res.writeHead(404).end();
  }
});
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') server.listen(0, '127.0.0.1');
  else throw e;
});
server.listen(Number(process.env.PORT) || 4173, '127.0.0.1', () => {
  const url = 'http://127.0.0.1:' + server.address().port + '/studio.html';
  console.log('Clay Studio 2.0  ' + url + '   (Ctrl+C to stop)');
  if (process.argv.includes('--open') && process.platform === 'win32') {
    spawn('explorer.exe', [url], { windowsHide: true, stdio: 'ignore' }).unref();
  }
});
