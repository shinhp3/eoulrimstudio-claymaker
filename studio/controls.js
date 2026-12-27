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
  const keepOpen = node.tagName === 'DETAILS';
  for (const { name } of [...node.attributes]) {
    if (keepOpen && name === 'open') continue;
    if (!next.hasAttribute(name)) node.removeAttribute(name);
  }
  for (const { name, value } of next.attributes) {
    if (keepOpen && name === 'open') continue;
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
  reconcile(parent, template.content);
}

// Navigation and preset buttons are unchanged by most edits.
const markup = new WeakMap();
export function updateNavigation(parent, html) {
  if (markup.get(parent) === html) return;
  markup.set(parent, html);
  parent.innerHTML = html;
}
