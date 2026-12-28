const paths = {
  undo: 'M9 5 3 11l6 6M3 11h11c5 0 7 3 7 8',
  redo: 'm15 5 6 6-6 6m6-6H10c-5 0-7 3-7 8',
  camera: 'M3 7h4l2-3h6l2 3h4a1 1 0 0 1 1 1v11H2V8a1 1 0 0 1 1-1ZM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z',
  export: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  open: 'M3 19V5h7l2 3h9v11ZM3 19l3-8h15',
  grid: 'M3 3h18v18H3zM9 3v18m6 0V3M3 9h18M3 15h18',
  cut: 'M3 4h3v11h12V4h3v15H3zM12 2v5m0 4v3m0 4v4',
  cup: 'M5 4h14l-2 17H7L5 4Zm0 3h14',
  fit: 'M12 1.5V5m0 14v3.5M1.5 12H5m14 0h3.5M19 12a7 7 0 1 1-14 0 7 7 0 1 1 14 0Z',
  plus: 'M5 12h14M12 5v14',
  minus: 'M5 12h14',
  down: 'm6 9 6 6 6-6',
  next: 'm9 6 6 6-6 6',
  close: 'm6 6 12 12M6 18 18 6',
  more: 'M4 12h.2m7.7 0h.2m7.7 0h.2',
  help: 'M22 12A10 10 0 1 1 2 12a10 10 0 1 1 20 0ZM9 9a3 3 0 1 1 5 2.2c-2 1.4-2 1.4-2 2.8m0 3v.1',
  reset: 'M4 5v6h6M4 11a8.5 8.5 0 1 1 1 6',
  perspective: 'm12 2 9 5v10l-9 5-9-5V7Zm0 10 9-5m-9 5L3 7m9 5v10',
  front: 'M4 4h16v16H4zM4 17h16',
  top: 'M21 12A9 9 0 1 1 3 12a9 9 0 1 1 18 0ZM7 12h10m-5-5v10',
  profile: 'M6 5h12M6 19h12M7 8C7 12 4 12 4 16M17 8c0 4 3 4 3 8M10 3v4m4 10v4',
  section:
    'M12 6C9-2 2 4 6 9c-8-1-4 10 2 7-2 8 10 8 8 0 6 3 10-8 2-7 4-5-3-11-6-3Zm2 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  dimensions: 'm3 15 12-12 6 6L9 21Zm4-4 2 2m1-5 2 2m1-5 2 2',
  presets: 'M3 3h7v7H3ZM14 3h7v7h-7ZM3 14h7v7H3ZM14 14h7v7h-7Z',
  check: 'm4 12 5 5L20 6',
  save: 'M6 18a5 5 0 0 1 0-10 7 7 0 0 1 13 2 4 4 0 0 1-1 8M9 15l3 3 5-6',
  disk: 'M5 3h11l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM7 3v6h9V3M7 21v-8h10v8M13 6v.1',
  trash: 'M4 6h16M9 6V3h6v3m3 0-1 15H7L6 6m4 4v7m4-7v7',
  chat: 'M3 4h18v13H9l-6 4Z',
  palette: 'M12 3C8 9 5 12 5 15a7 7 0 0 0 14 0c0-3-3-6-7-12Z',
  edit: 'm5 15 12-12 4 4L9 19l-6 2zM14 6l4 4',
  file: 'M5 2h9l5 5v15H5ZM14 2v6h5M9 13h6m-6 4h4',
};
export function icon(id) {
  const centerDot =
    id === 'fit' ? '<circle cx="12" cy="12" r="2.65" fill="currentColor" stroke="none"/>' : '';
  return `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${id === 'more' ? 3.3 : 1.7}" stroke-linejoin="round" stroke-linecap="round"><path d="${paths[id]}"/>${centerDot}</svg>`;
}
export function hydrateIcons() {
  document.querySelectorAll('i[data-i]').forEach((i) => (i.outerHTML = icon(i.dataset.i)));
  document.querySelectorAll('button[title]').forEach((b) => b.setAttribute('aria-label', b.title));
}
