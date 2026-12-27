// Optional one-file edition. The normal website and local server require no bundler.
// ESBUILD_BINARY_PATH=... node tools/portable.mjs path/to/new.html
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const output = process.argv[2];
if (!output) throw Error('Provide an output HTML path.');
const root = fileURLToPath(new URL('../', import.meta.url));
// Git can check out text with CRLF on Windows. Normalise it before inlining
// text or encoding an SVG so the same commit builds identical HTML everywhere.
const read = (file) => readFileSync(resolve(root, file), 'utf8').replace(/\r\n?/g, '\n');
const asset = (file, type) => {
  const bytes = type === 'image/svg+xml' ? Buffer.from(read(file)) : readFileSync(resolve(root, file));
  return 'data:' + type + ';base64,' + bytes.toString('base64');
};
const bundle = (file) =>
  execFileSync(
    process.env.ESBUILD_BINARY_PATH || 'esbuild',
    [file, '--bundle', '--format=esm', '--target=es2022', '--minify', '--legal-comments=inline'],
    {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 8000000,
    }
  ).replace(/<\/script/gi, '<\\/script');
const css = read('studio/studio.css').replaceAll('presets.png', asset('studio/presets.png', 'image/png'));
const script = (file) => '<script>' + read(file) + '</script>';
const html = read('studio.html')
  .replaceAll('assets/claystudio_logo.svg', asset('assets/claystudio_logo.svg', 'image/svg+xml'))
  .replace(/<link rel="stylesheet"[^>]*>/, () => '<style>' + css + '</style>')
  .replace(/<script defer src="([^"]+)"><\/script>/g, (_, file) => script(file))
  .replace(/<script type="module"[^>]*><\/script>/, () =>
    [
      '<!-- Three.js\n' + read('studio/vendor/LICENSE') + ' -->',
      '<script type="text/plain" id="worker-source">' + bundle('studio/export-worker.js') + '</script>',
      '<script type="module">' + bundle('studio/app.js') + '</script>',
    ].join('\n')
  );
writeFileSync(resolve(output), html, { flag: 'wx' });
