import { icon } from './icons.js';
import { button } from './panels.js';
import { round } from './project.js';
import { inquiry, embedded, sendToOrder } from './services.js';

const $ = (id) => document.getElementById(id);
const dlg = $('dialog');
const closeButton = button('close', '', 'close', '', 'aria-label="닫기"');
const action = (id, title) => button(id, title, '', 'dark');
const cancel = button('close', '취소', '', 'outline');
const actions = (...buttons) => '<div class="actions">' + buttons.join('') + '</div>';
const dims = (d) => [d.width, d.depth, d.height].map(round).join(' × ') + ' mm';
const fileName = (name) => name.trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_') || 'Clay Studio';
let worker, workerURL;
function stopWorker() {
  worker?.terminate();
  worker = null;
  if (workerURL) URL.revokeObjectURL(workerURL);
  workerURL = null;
}
dlg.addEventListener('close', () => {
  stopWorker();
  dlg.replaceChildren();
});
export function dialog(title, html) {
  stopWorker();
  dlg.innerHTML = '<h2 id="title">' + title + closeButton + '</h2>' + html;
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
}
export function download(name, data, mime) {
  const a = document.createElement('a');
  const blob = typeof data !== 'string';
  a.href = blob ? URL.createObjectURL(new Blob([data], { type: mime })) : data;
  a.download = fileName(name);
  document.body.appendChild(a);
  a.click();
  a.remove();
  if (blob) setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
export function menu(m) {
  dialog(
    '프로젝트',
    `
    <label>프로젝트 이름<input id="rename" type="text" maxlength="64" autocomplete="off"></label>
    ${button('json', '프로젝트 저장 (.json)', 'file', 'row')}
    ${button('load', '프로젝트 열기', 'open', 'row')}
    ${button('capture', '이미지 다운로드', 'camera', 'row')}
    ${button('quote', embedded ? '주문서에 담기' : '제작 문의', 'chat', 'row')}
    ${button('help', '사용 방법', 'help', 'row')}
    ${button('reset', '선택한 프리셋으로 초기화', 'reset', 'row')}
    <p>마지막 작업은 이 브라우저에 자동 저장됩니다. 다른 기기에서 계속하려면 프로젝트 파일을 저장하세요.</p>
    <p>EOUL,RIM STUDIO · Clay Studio 2.0</p>`
  );
  $('rename').value = m.name;
}
export function resetDialog() {
  dialog(
    '초기화할까요?',
    `<p>현재 프리셋의 기본 형태와 치수로 돌아갑니다. 실행 취소로 복구할 수 있어요.</p>${actions(cancel, action('confirm-reset', '초기화'))}`
  );
}
export function help() {
  dialog(
    'Clay Studio 사용 방법',
    `
    <h3>01　기본 형태 선택</h3><p>프리셋에서 원하는 기물을 선택하세요. 새 형태를 골라도 실행 취소로 돌아갈 수 있어요.</p>
    <h3>02　정면에서 빚기</h3><p>오른쪽 점을 움직여 반지름과 높이를 바꿉니다. 점을 선택해 수치, 곡률, 잠금을 설정하세요. 빈 곳을 누르면 선택이 풀립니다.</p>
    <h3>03　윗면에서 무늬 만들기</h3><p>꽃잎이나 다각형을 고르고 점을 안팎으로 당겨 보세요. 대칭을 끄면 한 점씩 움직일 수 있습니다. 높이별 단면에서 입구에만 무늬를 줄 수도 있어요.</p>
    <h3>04　3D로 확인하기</h3><p>한 손가락으로 회전하고 두 손가락으로 확대하거나 이동하세요. PC에서는 휠로 확대하고 Shift를 누른 채 드래그해 이동합니다. 종이컵은 지름 72 mm, 높이 73 mm입니다.</p>
    <h3>05　출력 준비</h3><p>치수 설정에서 완성 크기를 입력하세요. 내보내기에서 메시를 검사하고 STL을 저장합니다. 원형 제작에만 직접 확인한 선형 수축률을 적용하세요.</p>
    <p>모바일에서는 편집 도구를 다시 누르면 접히고 상단 손잡이를 누르면 넓어집니다. Ctrl/⌘ + Z로 실행 취소, Shift와 함께 누르면 다시 실행합니다.</p>`
  );
}
export function photo(m, d, capture, quote) {
  const src = capture();
  const title = quote ? (embedded ? '주문서에 담기' : '제작 견적 문의') : '이미지 캡처';
  const note = quote
    ? embedded
      ? '도안과 치수를 현재 주문서에 채웁니다.'
      : '계속하면 도안이 ImgBB에 업로드되고 이미지 주소와 치수가 채널톡 상담창에 입력됩니다. 메시지 전송 전 내용을 확인하세요.'
    : '1024 × 1024 PNG · 안내선과 종이컵은 제외됩니다.';
  dialog(
    title,
    `<img id="photo" alt="도자기 도안"><p>너비 × 깊이 × 높이<br>${dims(d)}</p>
    <p id="photo-note" role="status">${note}</p>
    ${actions(cancel, action('photo-action', quote ? (embedded ? '주문서에 담기' : '상담창 열기') : 'PNG 다운로드'))}`
  );
  $('photo').src = src;
  const btn = dlg.querySelector('[data-act="photo-action"]');
  btn.onclick = async () => {
    btn.disabled = true;
    try {
      if (!quote) download(m.name + '.png', src);
      else if (embedded) sendToOrder(m, d, src);
      else {
        btn.textContent = '연결 중…';
        await inquiry(m, d, src);
      }
      if (btn.isConnected) dlg.close();
    } catch (e) {
      if (!btn.isConnected) return;
      $('photo-note').textContent = e.message;
      btn.disabled = false;
      btn.textContent = '다시 시도';
    }
  };
}
export function exportDialog(m, d) {
  dialog(
    'STL 내보내기',
    `
    <label>파일 이름<input id="filename" type="text" maxlength="96"></label>
    <label>출력 해상도<select id="quality"><option value="standard">표준</option><option value="fine">정밀 · 세밀한 곡면과 꽃잎</option></select></label>
    <label>출력 방식<select id="purpose"><option value="direct">일반 출력 · 실제 치수</option><option value="master">원형 제작 · 선형 수축률 보정</option></select></label>
    <label hidden id="rate">예상 선형 수축률 (%)<input id="shrink" type="number" inputmode="decimal" min="0" max="99.99" step="any" placeholder="재료별 측정값 입력"></label>
    <p>목표 완성 치수 · 너비 × 깊이 × 높이<br>${dims(d)}</p>
    <div class="result" role="status" id="result"></div>
    <p>Binary STL · mm 기준입니다. 슬라이서에서 크기와 지지대, 최소 두께를 확인하세요. 수축률은 이 파일에 한 번만 적용됩니다.</p>
    ${actions(cancel, button('download', 'STL 다운로드', 'export', 'dark', 'disabled'))}`
  );
  const result = $('result'),
    btn = dlg.querySelector('[data-act="download"]');
  $('filename').value = m.name;
  function fail(msg) {
    result.className = 'result error';
    result.textContent = msg;
  }
  function run() {
    stopWorker();
    btn.disabled = true;
    btn.onclick = null;
    const master = $('purpose').value === 'master';
    $('rate').hidden = !master;
    const shrink = master ? $('shrink').valueAsNumber : 0;
    if (!Number.isFinite(shrink) || shrink < 0 || shrink >= 100)
      return fail('선형 수축률을 0% 이상 100% 미만으로 입력하세요.');
    result.className = 'result';
    result.textContent = '출력용 메시와 면 교차를 검사하고 있어요…';
    const inline = $('worker-source');
    if (inline)
      workerURL = URL.createObjectURL(new Blob([inline.textContent], { type: 'text/javascript' }));
    const job = (worker = inline
      ? new Worker(workerURL)
      : new Worker(new URL('./export-worker.js', import.meta.url), { type: 'module' }));
    job.onerror = () => {
      if (worker === job) {
        stopWorker();
        fail('메시 검사기를 시작하지 못했습니다. 페이지를 다시 열어 주세요.');
      }
    };
    job.onmessage = ({ data }) => {
      if (worker !== job) return;
      stopWorker();
      if (!data.ok) return fail(data.errors.join('\n'));
      const lines = [
        '예상 출력 치수  ' + dims(data.bounds),
        '검사 통과 · ' +
          data.triangles.toLocaleString('ko-KR') +
          '면 · ' +
          round(data.volume / 1000) +
          ' cm³',
      ];
      if (data.samples) lines.push('표본 최소 벽 두께 ' + round(data.minSampledWall) + ' mm');
      if (data.minSampledWall < (m.wall / (1 - shrink / 100)) * 0.95)
        lines.push('얇은 부분이 있습니다. 정밀 해상도 또는 완만한 곡면을 권장합니다.');
      if (data.removedFaces) lines.push(data.removedFaces + '개의 중복 또는 면적 없는 면을 정리했습니다.');
      result.textContent = lines.join('\n');
      btn.disabled = false;
      btn.onclick = () => {
        const base = fileName($('filename').value).replace(/\.stl$/i, '');
        download(base + (master ? '-master-' + shrink + 'pct' : '') + '.stl', data.buffer, 'model/stl');
        dlg.close();
      };
    };
    job.postMessage({ model: m, quality: $('quality').value, shrink });
  }
  for (const id of ['quality', 'purpose', 'shrink']) $(id).oninput = run;
  run();
}
