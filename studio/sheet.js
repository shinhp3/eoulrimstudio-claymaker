// Only the handle captures pointers. The inspector keeps native scrolling,
// inertia, range inputs and its own scroll position throughout a resize.
export function bindSheet(sheet, viewport, close) {
  const grip = sheet.querySelector('.grip');
  const inspector = sheet.querySelector('#inspector');
  const stage = document.getElementById('stage');
  let drag = null;
  let frame = 0;
  let suppressClick = false;

  function measure() {
    const height = sheet.getBoundingClientRect().height;
    const available = height + stage.getBoundingClientRect().height;
    const picking = sheet.classList.contains('picking');
    const reserved = Math.min(240, Math.max(185, available * 0.34));
    const content = height + inspector.scrollHeight - inspector.clientHeight;
    const max = Math.max(92, Math.min(available - reserved, picking ? content : 640));
    return {
      height,
      max,
      min: 84,
      picking,
      normal: Math.min(window.innerHeight * 0.32, 280),
      prop: picking ? '--preset-height' : '--sheet-height',
    };
  }

  function setHeight(state, h) {
    sheet.style.setProperty(state.prop, Math.round(Math.min(state.max, h)) + 'px');
  }
  function paint() {
    frame = 0;
    if (drag?.moved) setHeight(drag, Math.max(44, drag.next));
  }
  function cancel() {
    if (!drag) return;
    cancelAnimationFrame(frame);
    frame = 0;
    if (drag.moved) {
      sheet.style.setProperty(drag.prop, drag.prior);
      viewport.setResizing(false);
    }
    drag = null;
  }
  function toggle() {
    const s = measure();
    if (s.picking) return close();
    if (s.height > s.normal + 12) sheet.style.removeProperty(s.prop);
    else setHeight(s, s.max);
  }
  function resetSize() {
    cancel();
    sheet.style.removeProperty('--sheet-height');
    sheet.style.removeProperty('--preset-height');
  }

  grip.addEventListener('pointerdown', (e) => {
    if (drag || !e.isPrimary || e.button !== 0) return;
    const s = measure();
    suppressClick = false;
    drag = { ...s, id: e.pointerId, y: e.clientY, prior: sheet.style.getPropertyValue(s.prop) };
    try {
      grip.setPointerCapture(e.pointerId);
    } catch (error) {
      if (error.name !== 'NotFoundError') throw error;
    }
  });
  grip.addEventListener('pointermove', (e) => {
    if (drag?.id !== e.pointerId) return;
    const dy = drag.y - e.clientY;
    if (!drag.moved) {
      if (Math.abs(dy) < 4) return;
      drag.moved = true;
      suppressClick = true;
      viewport.setResizing(true);
    }
    drag.next = drag.height + dy;
    if (!frame) frame = requestAnimationFrame(paint);
  });
  grip.addEventListener('pointerup', (e) => {
    if (drag?.id !== e.pointerId) return;
    const state = drag;
    drag = null;
    if (!state.moved) return;
    cancelAnimationFrame(frame);
    frame = 0;
    if (state.next < state.min) {
      sheet.style.setProperty(state.prop, state.prior);
      close();
    } else setHeight(state, state.next);
    viewport.setResizing(false);
  });
  for (const name of ['pointercancel', 'lostpointercapture']) {
    grip.addEventListener(name, (e) => {
      if (drag?.id === e.pointerId) cancel();
    });
  }
  window.addEventListener('blur', cancel);
  grip.addEventListener(
    'touchmove',
    (e) => {
      if (drag?.moved && e.cancelable) e.preventDefault();
    },
    { passive: false }
  );
  grip.addEventListener('click', (e) => {
    if (suppressClick && e.detail) e.stopPropagation();
    suppressClick = false;
  });
  grip.addEventListener('keydown', (e) => {
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const s = measure();
    const target = { ArrowUp: s.height + 32, ArrowDown: s.height - 32, Home: s.min, End: s.max };
    setHeight(s, Math.max(s.min, target[e.key]));
  });
  return { toggle, resetSize };
}
