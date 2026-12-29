import { groupSize } from './radial-controls.js?v=2.0.6';
// Marks are rebuilt after the inspector reconciles its controls. They are
// derived UI, never serialized into a project or into an undo snapshot.
const scope = () => document.getElementById('inspector');
const selectors = {
  kind: '.patterns',
  color: '.material h2',
  type: '[data-act^="type:"][aria-pressed="true"]',
  lock: '[data-act^="lock:"][aria-pressed="true"]',
  mode: '[data-act^="mode:"][aria-pressed="true"]',
  symmetry: '.check',
  radial: '#num-radialMM',
  local: '.slice-brush',
  added: '.step b',
  removed: '.pair',
};
function target(key) {
  const root = scope();
  if (key === 'radial') return root.querySelector(selectors.radial)?.closest('.field');
  return selectors[key]
    ? root.querySelector(selectors[key])
    : root.querySelector('#num-' + key)?.closest('.field');
}

function mark(row, related) {
  const node = target(row.key);
  if (!node) return;
  node.dataset.edited = related ? 'linked' : 'changed';
  const prior = (related ? '연동 · 기본 ' : '기본 ') + row.old;
  const label = node.querySelector('label');
  if (label && row.key !== 'radial') {
    label.dataset.prior = prior;
    node.querySelector('input').setAttribute('aria-description', prior);
  }
  node.closest('details')?.querySelector('summary')?.setAttribute('data-edited', 'changed');
  if (row.key === 'kind')
    node.querySelector('[aria-pressed="true"]')?.setAttribute('data-edited', 'changed');
}

export function showEdits({ rows, linked }, ui, section) {
  const n = rows.length;
  document.querySelectorAll('[data-act="changes"]').forEach((el) => {
    el.querySelector('span').textContent = n ? '수정 ' + n + '개' : '수정 내역';
    el.setAttribute('aria-label', '수정 내역 ' + n + '개');
    el.toggleAttribute('data-active', !!n);
  });
  for (const tool of ['profile', 'section', 'dimensions']) {
    const count = rows.filter((item) => item.tool === tool).length;
    for (const button of document.querySelectorAll(
      '#tools [data-act="tool:' + tool + '"], #mobileTools [data-act="tool:' + tool + '"]'
    )) {
      button.toggleAttribute('data-modified', !!count);
      if (count) button.setAttribute('aria-description', '수정 ' + count + '개');
      else button.removeAttribute('aria-description');
    }
  }
  if (ui.tool === 'presets') return;
  const selected =
    ui.tool === 'profile'
      ? ui.front
      : section.symmetry && ui.top >= 0
        ? ui.top % groupSize(section)
        : ui.top;
  const active = (row) => row.tool === ui.tool && (row.index === null || row.index === selected);
  linked.filter(active).forEach((row) => mark(row, true));
  rows.filter(active).forEach((row) => mark(row, false));
  if (ui.tool === 'profile' && rows.some((row) => active(row) && row.index !== null))
    scope().querySelector('.step b')?.setAttribute('data-edited', 'changed');
}

// Reveal the correct point and detail group without focusing a number input
// (opening the phone keyboard would hide the item we just brought into view).
export function revealEdit(item) {
  const node = target(item.key) ?? scope().querySelector('h2');
  if (!node) return;
  const details = node.closest('details');
  if (details) details.open = true;
  node.scrollIntoView({ block: 'center', inline: 'nearest' });
  if (!matchMedia('(prefers-reduced-motion:reduce)').matches)
    node.animate?.([{ backgroundColor: '#eddbcc' }, { backgroundColor: 'transparent' }], 1000);
}
