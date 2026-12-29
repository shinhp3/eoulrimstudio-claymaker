import { icon } from './icons.js?v=2.0.3';
import { button, label, colorName } from './panels.js?v=2.0.6';
import { presets } from './presets.js';
import { round } from './project.js?v=2.0.6';
import { inquiry, embedded, sendToOrder } from './services.js?v=2.0.6';
import { Viewport } from './viewport.js?v=2.0.6';

const $ = (id) => document.getElementById(id);
const dlg = $('dialog');
const closeButton = button('close', '', 'close', '', 'aria-label="닫기"');
const action = (id, title) => button(id, title, '', 'dark');
const cancel = button('close', '취소', '', 'outline');
const actions = (...buttons) => '<div class="actions">' + buttons.join('') + '</div>';
const dims = (d) => [d.width, d.depth, d.height].map(round).join(' × ') + ' mm';
const fileName = (name) => name.trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_') || 'Clay Studio';
let worker, workerURL;
let inspection;
let activeInquiry;
function stopInquiry() {
  activeInquiry?.abort();
  activeInquiry = null;
}
window.addEventListener('pagehide', stopInquiry);
dlg.addEventListener('cancel', stopInquiry);
dlg.addEventListener('click', (e) => {
  if (e.target.closest('[data-act="close"]')) stopInquiry();
});
function closeInspection() {
  if (!inspection) return;
  const renderer = inspection.stage.renderer;
  inspection.dispose();
  renderer.forceContextLoss();
  inspection = null;
}
function stopWorker() {
  worker?.terminate();
  worker = null;
  if (workerURL) URL.revokeObjectURL(workerURL);
  workerURL = null;
}
dlg.addEventListener('close', () => {
  if (dlg.open) return;
  stopInquiry();
  closeInspection();
  stopWorker();
  dlg.replaceChildren();
});
export function dialog(title, html) {
  stopInquiry();
  closeInspection();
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
export function changeDialog(rows, preset) {
  const recipe = presets.find((p) => p.id === preset).name;
  const body = rows.length
    ? `<p>${recipe} 기본값과 비교한 결과입니다. 항목을 누르면 해당 설정으로 이동합니다.</p>
       <div class="diff-head"><span>항목</span><span>기본값</span><span>현재</span></div>`
    : `<p>${recipe} 기본값에서 변경된 항목이 없습니다.</p>`;
  dialog('수정 내역 · ' + rows.length + '개', body + '<div id="diff-list"></div>');
  const list = $('diff-list');
  for (const tool of ['profile', 'section', 'dimensions']) {
    if (!rows.some((row) => row.tool === tool)) continue;
    const heading = document.createElement('h3');
    heading.textContent = label[tool];
    list.append(heading);
    rows.forEach((row, i) => {
      if (row.tool !== tool) return;
      const link = document.createElement('button');
      link.dataset.act = 'inspect-change:' + i;
      const display = (text) => (row.key === 'color' ? (colorName(text) ?? text) : text);
      for (const text of [row.label, display(row.old), display(row.now)]) {
        const span = document.createElement('span');
        span.textContent = text;
        link.append(span);
      }
      link.insertAdjacentHTML('beforeend', icon('next'));
      list.append(link);
    });
  }
}
export function resetDialog() {
  dialog(
    '모델을 초기화할까요?',
    `<p>형태, 무늬, 치수와 색상을 프리셋 기본값으로 되돌립니다. 현재 편집 화면과 프로젝트 이름은 그대로 유지됩니다. 실행 취소로 복구할 수 있어요.</p>${actions(cancel, action('confirm-reset', '모델 초기화'))}`
  );
}
export function help() {
  dialog(
    'Clay Studio 사용 방법',
    `
    <h3>01　기본 형태 선택</h3><p>프리셋을 바꾸면 윗면 무늬와 정면에서 점을 당긴 정도가 새 기물의 비율에 맞춰 이어집니다. 새 기물의 기본 모양으로 시작하려면 모델 초기화를 누르세요.</p>
    <h3>02　정면에서 빚기</h3><p>오른쪽 점을 움직여 기물의 폭과 높이를 바꿉니다. 단면 보기를 켜면 점이 중심을 지나는 단면의 바깥선을 따라가고, 끄면 앞에서 본 윤곽을 따라갑니다. 점을 선택하면 가로 위치와 높이를 입력할 수 있습니다.</p>
    <h3>03　윗면에서 무늬 만들기</h3><p>원형에서 제어점 수를 4개로 맞춰 보세요. 점을 옆으로 끌면 각도도 바뀝니다. 대칭 편집을 켜면 맞은편 점이 함께 움직이고, 끄면 한 점씩 움직입니다. 다각형은 변 개수를 3~16개로 조절할 수 있습니다.</p>
    <p>높이별 단면을 펼치고 편집 높이를 고르세요. 3D 미리보기의 주황색 선 주변만 변형됩니다. 점 이동 범위가 ‘보통’이면 50%에서 끌었을 때 30~70% 사이가 부드럽게 바뀝니다. 전체 높이에 적용하려면 ‘전체’를 선택하세요. ‘이 높이 초기화’로 해당 높이의 편집만 지울 수 있습니다.</p>
    <h3>04　3D로 확인하기</h3><p>정면과 윗면의 왼쪽 위에 작은 3D 미리보기가 보입니다. 기물을 끌면 미리보기만 회전하고 가볍게 누르면 원래 각도로 돌아옵니다. 제목을 눌러 접거나 펼치세요.</p>
    <p>큰 3D 화면에서는 한 손가락으로 회전하고 두 손가락으로 확대하거나 이동하세요. PC에서는 휠로 확대하고 Shift를 누른 채 드래그해 이동합니다. 종이컵은 지름 72 mm, 높이 73 mm입니다.</p>
    <h3>05　출력 준비</h3><p>치수 설정에서 완성 크기를 입력하세요. 내보내기에서 메시를 검사하고 STL을 저장합니다. 원형 제작에만 직접 확인한 선형 수축률을 적용하세요.</p>
    <h3>06　화면 맞춤과 모델 초기화</h3><p>오른쪽 아래 조준점을 누르면 현재 화면의 위치와 배율이 돌아옵니다. 3D에서는 좌우·상하 각도를 0°로 맞추고, 윗면에서는 현재 높이의 무늬 기준축을 수평으로 맞춰 봅니다. 무늬와 출력 치수는 유지됩니다.</p>
    <p>모델 초기화를 누르면 현재 편집 화면에서 모델만 프리셋 기본값으로 돌아갑니다. 상단 실행 취소로 복구할 수 있습니다.</p>
    <h3>07　수정 내역과 저장</h3><p>채운 점은 기본값과 달라진 설정, 빈 점은 함께 바뀐 값입니다. 수정 내역에서 기본값과 현재 값을 비교하고 항목을 눌러 이동하세요. 상단 저장 또는 Ctrl/⌘ + S로 편집 가능한 파일을 받습니다.</p>
    <p>휴대폰에서는 중앙 손잡이를 위아래로 끌어 편집창 높이를 정하고, 설정 목록 안에서 스크롤하세요. 같은 도구를 다시 누르면 창이 접힙니다.</p>`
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
        const controller = new AbortController();
        activeInquiry = controller;
        await inquiry(m, d, src, controller.signal);
        if (controller.signal.aborted) return;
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
    <details id="support" hidden><summary>돌출부 확인하기 ${icon('down')}</summary>
      <div id="inspection"></div>
      <p>바닥에서 띄워진 면 중 수직선에서 45° 넘게 기울어 아래를 향한 부분을 주황색으로 표시합니다. 끌어서 돌려 보세요. 실제 지지대 설정은 소재와 프린터에 따라 달라집니다.</p>
    </details>
    <p class="printNote">Binary STL · 단위는 mm입니다. 슬라이서에서 크기와 지지대를 확인하세요. 보정한 파일은 다시 확대하지 마세요.</p>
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
    closeInspection();
    const support = $('support');
    support.hidden = true;
    support.open = false;
    support.ontoggle = null;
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
    try {
      if (inline)
        workerURL = URL.createObjectURL(new Blob([inline.textContent], { type: 'text/javascript' }));
      worker = inline
        ? new Worker(workerURL)
        : new Worker(new URL('./export-worker.js?v=2.0.6', import.meta.url), { type: 'module' });
    } catch {
      stopWorker();
      return fail(
        '이 브라우저에서는 메시 검사를 실행할 수 없습니다. 최신 Chrome 또는 Safari에서 열어 주세요.'
      );
    }
    const job = worker;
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
        '메시 검사 통과 · ' +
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
      if (data.overhang) {
        support.hidden = false;
        const z = data.overhang;
        const range = round(z.from) === round(z.to) ? round(z.from) : round(z.from) + '~' + round(z.to);
        support.querySelector('summary').firstChild.textContent = '지지대 검토 · 높이 ' + range + ' mm';
        support.ontoggle = () => {
          if (!support.open || inspection || !support.isConnected) return;
          const host = $('inspection');
          try {
            inspection = new Viewport(host, {
              error: (msg) => {
                host.textContent = msg;
              },
            });
            inspection.rig.pose.pitch = -0.89;
            inspection.update(m, data.inspection, {
              view: 'perspective',
              inspection: true,
              grid: false,
              compare: false,
            });
            dlg.scrollTop = dlg.scrollHeight;
          } catch {
            host.textContent = '3D 미리보기를 열지 못했습니다. 슬라이서에서 아래쪽 돌출부를 확인하세요.';
          }
        };
      }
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
