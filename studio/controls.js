// Commit events on a number input run *between* pointerdown and click on
// the next field. Replacing the receiving button/input in that gap loses
// the tap, keyboard focus and ongoing range gestures, especially on phones.
// Preserve the control nodes whenever their roles are the same.
function patchNode(node, next) {
  if (node.nodeName !== next.nodeName) {
    node.replaceWith(next);
    return;
  }
  if (node.nodeType === Node.TEXT_NODE) {
    if (node.data !== next.data) node.data = next.data;
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  if (node.isEqualNode(next) && !node.querySelector('input') && node.tagName !== 'INPUT') return;
  for (const { name } of [...node.attributes]) {
    if (!next.hasAttribute(name)) node.removeAttribute(name);
  }
  for (const { name, value } of next.attributes) {
    if (node.getAttribute(name) !== value) node.setAttribute(name, value);
  }
  if (node.tagName === 'INPUT') {
    if (node.type === 'checkbox') node.checked = next.checked;
    else if (node.value !== next.value) node.value = next.value;
    return;
  }
  reconcile(node, next);
}

function reconcile(parent, source) {
  const old = [...parent.childNodes],
    incoming = [...source.childNodes];
  for (let index = 0; index < incoming.length; index++) {
    if (old[index]) patchNode(old[index], incoming[index]);
    else parent.append(incoming[index]);
  }
  for (let i = incoming.length; i < old.length; i++) old[i].remove();
}

export function updateControls(parent, html, preserve = true) {
  if (!preserve || !parent.childNodes.length) {
    parent.innerHTML = html;
    return;
  }
  const template = document.createElement('template');
  template.innerHTML = html;
  // Resetting a pattern can remove several sliders before the open group.
  // Match sections by their heading so their state follows them when they move.
  const expanded = new Map();
  for (const group of parent.querySelectorAll('details'))
    expanded.set(group.querySelector('summary').textContent, group.open);
  for (const group of template.content.querySelectorAll('details')) {
    const open = expanded.get(group.querySelector('summary').textContent);
    if (open !== undefined) group.open = open;
  }
  reconcile(parent, template.content);
}

// Navigation and preset buttons are unchanged by most edits.
const markup = new WeakMap();
export function updateNavigation(parent, html) {
  if (markup.get(parent) === html) return;
  markup.set(parent, html);
  parent.innerHTML = html;
}

// A touch beginning on a native range can emit input before the browser
// decides to scroll. Defer that value until a tap or horizontal movement.
// Let the browser handle the entire vertical gesture, including momentum.
export function bindControlInputs(root, update, finish, rollback) {
  let press = null;
  let settled = null;
  root.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary) return;
    settled = null;
    if (e.pointerType !== 'touch' || e.target.type !== 'range') return;
    press = {
      id: e.pointerId,
      el: e.target,
      original: e.target.value,
      pending: null,
      x: e.clientX,
      y: e.clientY,
      direction: null,
      edited: false,
    };
  });
  root.addEventListener('pointermove', (e) => {
    if (press?.id !== e.pointerId || press.direction) return;
    const dx = Math.abs(e.clientX - press.x),
      dy = Math.abs(e.clientY - press.y);
    if (Math.max(dx, dy) < 6) return;
    press.direction = dx > dy ? 'edit' : 'scroll';
    if (press.direction === 'edit' && press.pending !== null) {
      press.el.value = press.pending;
      press.edited = true;
      update(press.el, false);
    }
  });
  root.addEventListener('input', (e) => {
    const el = e.target;
    if (el.type !== 'range' && el.type !== 'color') return;
    settled = null;
    if (press?.el === el) {
      if (press.direction !== 'edit') {
        press.pending = el.value;
        el.value = press.original;
        return;
      }
      press.edited = true;
    }
    update(el, false);
  });
  function end(cancelled) {
    const state = press;
    press = null;
    const { el, direction, original, pending, edited } = state;
    settled = el;
    if (cancelled || direction === 'scroll') {
      el.value = original;
      if (edited) rollback(el);
    } else if (edited) update(el, true);
    else if (pending !== null && pending !== original) {
      el.value = pending;
      update(el, true);
    }
  }
  root.addEventListener('pointerup', (e) => {
    if (press?.id === e.pointerId) end(false);
  });
  root.addEventListener('pointercancel', (e) => {
    if (press?.id === e.pointerId) end(true);
    else if (!press) finish();
  });
  window.addEventListener('blur', () => {
    if (press) end(true);
  });
  root.addEventListener('change', (e) => {
    // Chrome can send a trailing change even after a cancelled pointer.
    if (e.target !== settled && e.target !== press?.el) update(e.target, true);
  });
  root.addEventListener('focusout', (e) => {
    if (e.target.type === 'range' && e.target !== press?.el) finish();
  });
}
