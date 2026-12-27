// Optional Windows CLI integration test. The normal test suite does not
// start any external applications. See docs/PRINT.md for prerequisites.
import { readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';

function text(file) {
  return readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
}
const json = (file) => JSON.parse(text(file));

// The CLI consumes full profiles. Resolve the parent and template settings
// from this installation instead of shipping machine or filament presets.
function resolveProfile(root, type, name) {
  const item = json(join(root, type, name + '.json'));
  const result = item.inherits ? resolveProfile(root, type, item.inherits) : {};
  for (const template of item.include || []) Object.assign(result, resolveProfile(root, type, template));
  const key = {
    machine: 'printer_settings_id',
    process: 'print_settings_id',
    filament: 'filament_settings_id',
  }[type];
  Object.assign(result, item, { [key]: type === 'filament' ? [name] : name });
  for (const field of ['include', 'inherits', 'description']) delete result[field];
  return result;
}

function runBatch(folder, exe) {
  const fixtures = json(join(folder, 'results.json'));
  const root = join(dirname(exe), 'resources', 'profiles', 'BBL');
  const out = join(folder, 'bambu');
  mkdirSync(out);
  const env = { ...process.env, APPDATA: join(out, 'config'), LOCALAPPDATA: join(out, 'local') };
  mkdirSync(env.APPDATA);
  mkdirSync(env.LOCALAPPDATA);
  for (const [type, name] of Object.entries({
    machine: 'Bambu Lab X1 Carbon 0.4 nozzle',
    process: '0.20mm Standard @BBL X1C',
    filament: 'Bambu PLA Basic @BBL X1C',
  })) {
    const profile = resolveProfile(root, type, name);
    writeFileSync(join(out, type + '.json'), JSON.stringify(profile, null, 2));
  }
  const summary = [];
  for (const { id, bounds, triangles } of fixtures) {
    assert.match(id, /^[a-z0-9-]+$/);
    const dir = join(out, id);
    mkdirSync(dir);
    const result = spawnSync(
      exe,
      [
        '--info',
        '--load-settings',
        'machine.json;process.json',
        '--load-filaments',
        'filament.json',
        '--arrange',
        '1',
        '--orient',
        '0',
        '--slice',
        '0',
        '--outputdir',
        id,
        join('..', id + '.stl'),
      ],
      { cwd: out, env, windowsHide: true, encoding: 'utf8', timeout: 180000 }
    );
    if (result.error) throw result.error;
    writeFileSync(join(dir, 'console.txt'), result.stdout + '\n' + result.stderr);
    assert.equal(result.status, 0, id + ' ' + result.stderr + ' ' + result.stdout);
    const info = Object.fromEntries(
      [...result.stdout.matchAll(/^(\w+)\s*=\s*([^\r\n]+)/gm)].map((m) => [m[1], m[2].trim()])
    );
    assert.equal(info.manifold, 'yes');
    assert.equal(Number(info.number_of_parts), 1);
    assert.equal(Number(info.number_of_facets), triangles);
    const xyz = [Number(info.size_x), Number(info.size_y), Number(info.size_z)];
    [bounds.width, bounds.depth, bounds.height].forEach((size, i) =>
      assert.ok(Math.abs(xyz[i] - size) < 0.001)
    );
    const slices = json(join(dir, 'result.json'));
    assert.equal(slices.return_code, 0);
    assert.equal(slices.sliced_plates.length, 1);
    const plate = slices.sliced_plates[0];
    assert.equal(plate.triangle_count, triangles);
    const gcode = join(dir, 'plate_1.gcode');
    const bytes = statSync(gcode).size;
    const header = text(gcode).slice(0, 2048);
    const layers = Number(header.match(/; total layer number:\s*(\d+)/)?.[1]);
    assert.ok(layers > 0 && bytes > 1024);
    const row = {
      id,
      xyz,
      triangles,
      layers,
      bytes,
      warning: plate.warning_message,
      version: header.match(/; BambuStudio ([\d.]+)/)?.[1],
    };
    summary.push(row);
    console.log(row);
  }
  writeFileSync(join(out, 'summary.json'), JSON.stringify(summary, null, 2));
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url) &&
  process.argv[2] === '--bambu'
) {
  const exe = process.argv[4] || 'C:/Program Files/Bambu Studio/bambu-studio.exe';
  runBatch(resolve(process.argv[3]), resolve(exe));
}
