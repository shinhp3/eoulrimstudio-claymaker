import { Viewport } from './viewport.js?v=2.0.6';
import { bindSheet } from './sheet.js';
import { changesFor } from './changes.js?v=2.0.6';
import { showEdits, revealEdit } from './change-controls.js?v=2.0.6';
import { updateControls, updateNavigation, bindControlInputs } from './controls.js?v=2.0.5';
import { buildMesh, footLimit, radiusAt } from './geometry.js?v=2.0.6';
import { radialPosition } from './geo-curves.js?v=2.0.6';
import { defaultReach, reaches, removeSlice, sliceAt, slicePoints } from './slice-edit.js?v=2.0.6';
import { frontOutline, moveFrontPoint } from './front-profile.js?v=2.0.6';
import { presets, categories, createModel } from './presets.js';
import {
  checkProject,
  copy,
  round,
  History,
  insertPoint,
  removePoint,
  save,
  restore,
  bounds,
} from './project.js?v=2.0.6';
import { changePreset, dragTopPoint, edit, setPattern } from './edit.js?v=2.0.6';
import { label, button, gallery, toolList, panel, sliceLabel, rangeLabel } from './panels.js?v=2.0.6';
import { icon, hydrateIcons } from './icons.js?v=2.0.3';
import { embedded } from './services.js?v=2.0.6';
import { menu, help, resetDialog, photo, exportDialog, download, changeDialog } from './dialogs.js?v=2.0.6';

const $ = (id) => document.getElementById(id);
const action = (id) => document.querySelector('[data-act="' + id + '"]');
const mobile = matchMedia('(max-width:900px), (max-width:1024px) and (max-height:550px)');
const landscape = matchMedia('(max-width:1024px) and (orientation:landscape) and (max-height:550px)');
const history = new History();
const ui = {
  view: 'perspective',
  tool: mobile.matches ? 'presets' : 'dimensions',
  grid: true,
  cut: true,
  compare: false,
  slice: 1,
  brush: defaultReach,
  front: -1,
  top: -1,
  category: 3,
};
const toolForView = { perspective: 'dimensions', front: 'profile', top: 'section' };
const viewForTool = { profile: 'front', section: 'top', dimensions: 'perspective', presets: 'perspective' };
let model, mesh, d, viewport, sheet, before, toastTimer, changes;
const dlg = $('dialog');
function notice(message) {
  clearTimeout(toastTimer);
  $('notice').hidden = false;
  $('notice').textContent = message;
  toastTimer = setTimeout(() => ($('notice').hidden = true), 3600);
}
function autosave() {
  try {
    save(model);
    $('save').innerHTML = icon('save') + '자동 저장됨';
  } catch {
    $('save').textContent = '저장 안 됨';
    notice('자동 저장이 꺼져 있어요. 프로젝트 파일을 저장해 주세요.');
  }
}
function selected() {
  return ui.view === 'front' ? ui.front : ui.view === 'top' ? ui.top : -1;
}
function sliceTool() {
  const layer = sliceAt(model.section, ui.slice);
  const open = !!$('inspector').querySelector('details[open] .slice-value');
  // The normal top view keeps its whole-vessel drag. Opening the height
  // controls or working on a lower ring selects a local brush by default.
  const active = ui.slice !== 1 || open || !!layer;
  const brush = ui.brush && (layer?.reach ?? ui.brush);
  const showSlice = ui.view === 'top' && (active || model.section.mode !== 'all');
  return { ...ui, brush, reach: active && showSlice ? brush : 0, showSlice };
}
function updateSliceUI() {
  const root = $('inspector');
  const rail = root.querySelector('input[type=range][data-key=slice]');
  if (!rail) return;
  const { slice, brush } = sliceTool();
  root.querySelector('.slice-value').value = sliceLabel(model, slice);
  root.querySelector('.slice-span').value = rangeLabel(slice, brush);
  rail.style.setProperty('--low', (brush ? Math.max(0, slice - brush) * 100 : 0) + '%');
  rail.style.setProperty('--high', (brush ? Math.min(1, slice + brush) * 100 : 100) + '%');
  for (const b of root.querySelectorAll('[data-act^="reach:"]'))
    b.setAttribute('aria-pressed', Number(b.dataset.act.split(':')[1]) === brush);
  const active = sliceAt(model.section, slice);
  root
    .querySelectorAll('.slice-list button')
    .forEach((b, i) => b.setAttribute('aria-pressed', model.section.slices[i] === active));
  const reset = root.querySelector('[data-act="reset-slice"]');
  if (reset) reset.disabled = !active;
}
// When the group opens near the bottom of a short sheet, put its slider and
// brush below the sticky symmetry switch. Leave normal scrolling untouched.
function revealSlice() {
  const root = $('inspector');
  const range = root.querySelector('details[open] .slice-brush');
  if (!range) return;
  const scroller = mobile.matches ? root : $('right');
  const box = scroller.getBoundingClientRect();
  const sticky = root.querySelector('.section-head').offsetHeight;
  const top = box.top + sticky + 5;
  const start = $('num-slice').closest('.field').getBoundingClientRect().top;
  const end = range.getBoundingClientRect().bottom;
  if (start >= top && end <= box.bottom) return;
  const title = range.closest('details').querySelector('summary').getBoundingClientRect().top;
  scroller.scrollTop += (end - title + 6 <= box.bottom - top ? title : start) - top;
}
function refresh() {
  viewport.update(model, mesh, { ...sliceTool(), selected: selected() });
  $('size').textContent = [d.width, d.depth, d.height].map((n) => +n.toFixed(1)).join(' × ') + ' mm';
  $('size').hidden = ui.view !== 'perspective';
  $('guide').textContent =
    ui.view === 'perspective' ? '드래그로 회전 · 스크롤로 확대' : '점을 드래그해 모양을 바꾸세요';
  if (ui.compare) $('size').textContent = '비교용 종이컵 72 × 73 mm';
  $('name').textContent = model.name;
  action('undo').disabled = !history.past.length;
  action('redo').disabled = !history.future.length;
  action('cut').hidden = ui.view === 'perspective';
  action('symmetry').hidden =
    ui.view !== 'top' || !mobile.matches || landscape.matches || !$('right').classList.contains('closed');
  action('symmetry').setAttribute('aria-pressed', model.section.symmetry);
  action('compare').hidden = ui.view !== 'perspective';
  for (const id of ['grid', 'compare', 'cut']) action(id).setAttribute('aria-pressed', ui[id]);
}
function fillSlider(el) {
  el.style.setProperty('--fillPos', ((100 * (el.valueAsNumber - el.min)) / (el.max - el.min) || 0) + '%');
}
function inspector(keep = true) {
  const container = $('inspector');
  const scroller = mobile.matches ? container : $('right');
  const scroll = keep ? scroller.scrollTop : 0;
  // Pattern-specific fields can disappear on reset and reappear on undo.
  // Keep the first surviving visible input in the same place when possible.
  const visible = [];
  if (scroll > 0) {
    const box = scroller.getBoundingClientRect();
    for (const field of container.querySelectorAll('input[type=number]')) {
      const rect = field.getBoundingClientRect();
      if (rect.height && rect.bottom > box.top && rect.top < box.bottom) visible.push([field.id, rect.top]);
    }
  }
  const edge = frontOutline(mesh, ui.cut);
  updateControls(container, panel(model, d, sliceTool(), edge), keep);
  if (ui.tool === 'section') updateSliceUI();
  changes = changesFor(model, d, edge);
  showEdits(changes, ui, model.section);
  container.querySelectorAll('input[type=range]').forEach(fillSlider);
  for (const [id, top] of visible) {
    const rect = $(id)?.getBoundingClientRect();
    if (!rect?.height) continue;
    scroller.scrollTop += rect.top - top;
    return;
  }
  scroller.scrollTop = scroll;
}
function render(keep = true) {
  const ready = mobile.matches;
  $('right').classList.toggle('picking', ui.tool === 'presets');
  document
    .querySelector('.grip')
    .setAttribute(
      'aria-label',
      ui.tool === 'presets' ? '끌어서 크기 변경, 눌러서 프리셋 닫기' : '편집창 크기 변경. 끌거나 누르세요.'
    );
  updateNavigation($('presets'), ready ? '' : gallery(ui.category, model.preset));
  updateNavigation($('tools'), toolList(ui.tool));
  updateNavigation(
    $('mobileTools'),
    toolList($('right').classList.contains('closed') ? '' : ui.tool, true)
  );
  updateNavigation(
    $('views'),
    Object.keys(toolForView)
      .map((k) => button('view:' + k, label[k], k, '', `aria-pressed="${ui.view === k}"`))
      .join('')
  );
  inspector(keep);
  refresh();
}

// A drag/slider gesture is one reversible transaction. Never replace a valid
// preview or the saved project with a failed geometry.
function begin() {
  before ||= copy(model);
}
function apply(next, quality = 'preview', visualOnly = false) {
  const safe = checkProject(next);
  if (safe.footH) {
    const max = footLimit(safe);
    if (safe.footD > max && max >= 2) {
      safe.footD = max;
      notice('굽이 바닥을 벗어나 지름을 ' + max + ' mm로 맞췄습니다.');
    }
  }
  const output = visualOnly ? mesh : buildMesh(safe, quality);
  if (model && model.preset !== safe.preset) {
    ui.category = categories.indexOf(presets.find((p) => p.id === safe.preset).category);
    ui.front = ui.view === 'front' ? Math.floor(safe.profile.length / 2) : -1;
  }
  model = safe;
  mesh = output;
  d = bounds(mesh);
  if (ui.top >= model.section.points.length) ui.top = -1;
  if (ui.front >= model.profile.length) ui.front = -1;
}
function finish() {
  if (!before) return;
  const start = before;
  before = null;
  try {
    apply(model);
    if (history.record(start, model)) autosave();
  } catch (e) {
    apply(start);
    notice(e.message);
  }
  inspector();
  refresh();
}
function commit(mutate, { openProject = false, visualOnly = false } = {}) {
  finish();
  const next = copy(model),
    prev = model;
  try {
    const result = mutate(next);
    apply(result ?? next, 'preview', visualOnly);
    if (history.record(prev, model)) autosave();
    if (openProject) {
      resetUI();
      viewport.fit(true);
    }
    render(!openProject);
    return true;
  } catch (e) {
    notice(e.message);
    render();
    return false;
  }
}
function resetUI() {
  ui.front = -1;
  ui.top = -1;
  ui.slice = model.section.slices?.[0].at ?? 1;
  ui.brush = defaultReach;
  ui.compare = false;
  ui.category = categories.indexOf(presets.find((p) => p.id === model.preset).category);
  ui.view = 'perspective';
  ui.tool = mobile.matches ? 'presets' : 'dimensions';
}
function undo(redo) {
  finish();
  const previous = history.step(model, redo);
  if (previous === model) return;
  apply(previous);
  autosave();
  render();
}
function switchView(view, tool = toolForView[view], full = false) {
  finish();
  ui.view = view;
  ui.tool = tool;
  ui.compare = false;
  if (view === 'front' && ui.front < 0) ui.front = Math.floor(model.profile.length / 2);
  $('right').classList.remove('closed');
  if (full && mobile.matches && !landscape.matches) $('right').classList.add('closed');
  render(false);
}
function select(index) {
  if (ui.view === 'perspective') return;
  ui[ui.view] = index;
  if (index >= 0 && ui.tool !== toolForView[ui.view]) {
    ui.tool = toolForView[ui.view];
    render(false);
  } else {
    inspector();
    refresh();
  }
}
function drag(index, values) {
  const next = copy(ui.view === 'top' && before ? before : model);
  try {
    const { reach } = sliceTool();
    if (ui.view === 'front') moveFrontPoint(next, index, values, ui.cut, mesh);
    else dragTopPoint(next, index, values, ui.slice, reach);
    apply(next, 'draft');
    refresh();
    const p = model.profile[index];
    const changes =
      ui.view === 'front'
        ? { r: frontOutline(mesh, ui.cut).at(p.z + model.footH), z: p.z }
        : {
            radialMM: radialPosition(model, index, ui.slice, !!reach).value,
            angle:
              (reach ? slicePoints(model.section, ui.slice)?.[index]?.angle : null) ??
              model.section.points[index].angle,
          };
    for (const [key, value] of Object.entries(changes)) {
      const field = $('num-' + key);
      if (field) field.value = round(value);
    }
  } catch (e) {
    notice(e.message);
  }
}

function handle(id) {
  const [cmd, v] = id.split(':');
  const i = Number(v);
  switch (cmd) {
    case 'view':
      switchView(v, toolForView[v], v === 'perspective');
      break;
    case 'tool':
      if (v === 'export') return handle('export');
      if (
        mobile.matches &&
        !landscape.matches &&
        ui.tool === v &&
        !$('right').classList.contains('closed')
      ) {
        $('right').classList.add('closed');
        render();
        break;
      }
      switchView(viewForTool[v], v);
      break;
    case 'expand':
      sheet.toggle();
      break;
    case 'category':
      ui.category = i;
      render(false);
      break;
    case 'preset':
      if (v !== model.preset) commit((m) => changePreset(m, v));
      break;
    case 'select':
      select(i);
      break;
    case 'add':
      commit((m) => {
        ui.front = insertPoint(m, ui.front, radiusAt);
      });
      break;
    case 'remove':
      commit((m) => {
        ui.front = removePoint(m, ui.front);
      });
      break;
    case 'type':
    case 'lock':
      commit((m) => {
        m.profile[ui.front][cmd] = v;
      });
      break;
    case 'kind':
      if (model.section.kind === v) break;
      commit((m) => {
        setPattern(m, v);
        ui.top = -1;
      });
      break;
    case 'count':
    case 'points':
      commit((m) => edit(m, cmd, i, ui));
      break;
    case 'reach': {
      if (!reaches.includes(i)) break;
      ui.brush = i;
      const layer = sliceAt(model.section, ui.slice);
      if (layer && i && layer.reach !== i) {
        commit((m) => {
          sliceAt(m.section, ui.slice).reach = i;
        });
      } else render();
      break;
    }
    case 'slice': {
      const layer = model.section.slices?.[i];
      if (layer) {
        ui.slice = layer.at;
        ui.brush ||= layer.reach;
        render();
      }
      break;
    }
    case 'reset-slice':
      commit((m) => removeSlice(m.section, ui.slice));
      break;
    case 'mode':
      commit((m) => {
        const s = m.section;
        s.mode = v;
        ui.slice = v === 'fall' ? s.from : v === 'band' ? (s.from + s.to) / 2 : 1;
      });
      break;
    case 'color':
      commit(
        (m) => {
          m.color = v;
        },
        { visualOnly: true }
      );
      break;
    case 'grid':
      ui.grid = !ui.grid;
      refresh();
      break;
    case 'symmetry':
      commit((m) => edit(m, 'symmetry', !m.section.symmetry, ui));
      break;
    case 'cut':
      ui.cut = !ui.cut;
      if (ui.view === 'front') inspector();
      refresh();
      break;
    case 'compare':
      if (ui.view !== 'perspective') switchView('perspective');
      ui.compare = !ui.compare;
      viewport.fit();
      refresh();
      break;
    case 'fit':
      viewport.center();
      break;
    case 'in':
      viewport.zoom(1.2);
      break;
    case 'out':
      viewport.zoom(1 / 1.2);
      break;
    case 'undo':
    case 'redo':
      undo(cmd === 'redo');
      break;
    case 'project':
      menu(model);
      break;
    case 'load':
      $('projectFile').click();
      break;
    case 'json':
      finish();
      download(
        model.name + '.clay.json',
        new TextEncoder().encode(JSON.stringify(model, null, 2)),
        'application/json'
      );
      if (dlg.open) dlg.close();
      break;
    case 'changes':
      finish();
      changeDialog(changes.rows, model.preset);
      break;
    case 'inspect-change': {
      const item = changes.rows[i];
      if (!item) break;
      dlg.close();
      const view = viewForTool[item.tool];
      if (item.key === 'local') {
        ui.slice = item.at;
        ui.brush ||= sliceAt(model.section, item.at).reach;
      }
      if (item.key === 'radial' || item.key === 'angle') ui.brush = 0;
      if (item.index !== null) ui[view] = item.index;
      switchView(view, item.tool);
      revealEdit(item);
      if (item.key === 'local') revealSlice();
      break;
    }
    case 'reset':
      finish();
      resetDialog();
      break;
    case 'confirm-reset':
      dlg.close();
      // Reset is one edit in the current view. Keep the camera, tool and sheet.
      commit((m) => ({ ...createModel(m.preset), name: m.name }));
      break;
    case 'help':
      help();
      break;
    case 'close':
      dlg.close();
      break;
    case 'quote':
    case 'capture':
      photo(model, d, () => viewport.capture(), cmd === 'quote');
      break;
    case 'export':
      finish();
      exportDialog(model, d);
      break;
    case 'cancel':
      window.parent.postMessage({ type: 'studio-cancel' }, location.origin);
      break;
  }
}
function onInput(el, final) {
  const key = el.dataset.key;
  if (!key) return;
  const value = el.type === 'checkbox' ? el.checked : el.type === 'color' ? el.value : el.valueAsNumber;
  if (key === 'slice') {
    if (Number.isFinite(value)) ui.slice = Math.max(0, Math.min(1, value / 100));
    updateSliceUI();
    refresh();
  } else {
    if (el.type === 'number' && (!Number.isFinite(value) || !el.validity.valid)) {
      notice('입력 범위는 ' + el.min + '~' + el.max + '입니다.');
      inspector();
      return;
    }
    if (el.type === 'number' || el.type === 'checkbox') {
      commit((m) => edit(m, key, value, key === 'radialMM' || key === 'angle' ? sliceTool() : ui, d, mesh));
      return;
    }
    begin();
    const m = copy(before);
    try {
      edit(m, key, value, ui, boundsAtStart());
      apply(m, 'draft', key === 'color');
      refresh();
    } catch (e) {
      notice(e.message);
    }
  }
  if (final) {
    if (before) finish();
    else inspector();
  } else if (el.type === 'range') {
    fillSlider(el);
    $('num-' + key).value = value;
  }
}
let startBounds;
function boundsAtStart() {
  if (startBounds?.before !== before) startBounds = { before, d };
  return startBounds.d;
}
function bind() {
  sheet = bindSheet($('right'), viewport, () => {
    $('right').classList.add('closed');
    render();
  });
  document.addEventListener('click', (e) => {
    const summary = e.target.closest('summary');
    if (summary?.querySelector('.slice-value') && !summary.parentElement.open)
      requestAnimationFrame(revealSlice);
    const b = e.target.closest('button[data-act]');
    if (b && !b.disabled) handle(b.dataset.act);
  });
  $('inspector').addEventListener(
    'toggle',
    (e) => {
      if (e.target.querySelector('.slice-value')) {
        if (ui.top >= 0) inspector();
        refresh();
      }
    },
    true
  );
  bindControlInputs($('inspector'), onInput, finish, (el) => {
    if (el.dataset.key === 'slice') ui.slice = el.valueAsNumber / 100;
    else if (before) {
      const prior = before;
      before = null;
      apply(prior);
    }
    inspector();
    refresh();
  });
  $('projectFile').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    const opener = dlg.querySelector('[data-act="load"]');
    if (!file || !dlg.open || !opener || opener.disabled) return;
    // Do not expose the old model for editing while a new file is being read.
    // Closing or leaving this menu cancels the pending import.
    const active = () => dlg.open && opener.isConnected;
    opener.disabled = true;
    opener.setAttribute('aria-busy', 'true');
    opener.textContent = '프로젝트를 읽고 있습니다…';
    try {
      if (file.size > 256 * 1024) throw Error('프로젝트 파일은 256 KB 이내로 선택하세요.');
      const content = await file.text();
      if (!active()) return;
      const result = checkProject(JSON.parse(content));
      if (commit(() => result, { openProject: true })) notice('프로젝트를 불러왔습니다.');
    } catch (err) {
      if (active()) notice(err instanceof SyntaxError ? '올바른 JSON 파일을 선택하세요.' : err.message);
    } finally {
      if (active()) dlg.close();
    }
  });
  dlg.addEventListener('change', (e) => {
    if (e.target.id === 'rename') {
      const name = e.target.value.trim();
      if (name)
        commit(
          (m) => {
            m.name = name;
          },
          { visualOnly: true }
        );
      else e.target.value = model.name;
    }
  });
  document.addEventListener('keydown', (e) => {
    if (!dlg.open && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (e.target.matches('input')) e.target.blur();
      if (!e.repeat) handle('json');
      return;
    }
    if (e.target.matches('input,select')) {
      if (e.key === 'Enter') e.target.blur();
      return;
    }
    if (dlg.open) return;
    if (e.metaKey || e.ctrlKey) {
      const k = e.key.toLowerCase();
      if (['z', 'y'].includes(k)) {
        e.preventDefault();
        undo(k === 'y' || e.shiftKey);
      }
    } else if (e.key === 'Delete' && ui.view === 'front' && ui.front >= 0) handle('remove');
    else if (e.key === 'Escape') select(-1);
  });
  mobile.addEventListener('change', () => {
    sheet.resetSize();
    $('right').classList.remove('closed');
    const leavingGallery = !mobile.matches && ui.tool === 'presets';
    if (leavingGallery) ui.tool = 'dimensions';
    // A phone or tablet can cross this breakpoint while rotating. Keep
    // the user's expanded controls, including the active slice, in place.
    render(!leavingGallery);
  });
  landscape.addEventListener('change', () => {
    sheet.resetSize();
    $('right').classList.remove('closed');
    render();
  });
  window.addEventListener('pagehide', () => {
    if (before) finish();
  });
}
function start() {
  hydrateIcons();
  if (embedded) {
    document.body.classList.add('embedded');
    action('quote').classList.add('embed');
    action('quote').textContent = '주문서에 담기';
    action('cancel').hidden = false;
  }
  try {
    apply(restore() ?? createModel());
  } catch {
    apply(createModel());
    notice('저장된 모델을 열 수 없어 기본 형태로 시작합니다.');
  }
  resetUI();
  viewport = new Viewport($('viewport'), { select, begin, drag, end: finish, error: notice });
  bind();
  render(false);
  $('loading').hidden = true;
}
try {
  start();
} catch (e) {
  console.error(e);
  $('loading').textContent = '3D 화면을 열 수 없습니다. WebGL 설정을 확인하세요.';
}
