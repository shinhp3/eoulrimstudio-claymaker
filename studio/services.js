// All coordinates stay in mm until the legacy order form boundary.
import { presets, categories } from './presets.js';
import { round } from './project.js?v=2.0.6';

export const embedded =
  window.parent !== window && new URLSearchParams(location.search).get('embed') === '1';
export function sendToOrder(model, d, screenshot) {
  const group = presets.find((p) => p.id === model.preset).category;
  const roundShape =
    model.section.kind === 'circle' &&
    !model.section.slices &&
    Math.abs(d.width - d.depth) < 0.05 &&
    model.section.points.every((p) => p.radius === 1);
  const shape = roundShape ? ['plate', 'cup', 'bowl', 'etc'][categories.indexOf(group)] : 'etc';
  window.parent.postMessage(
    {
      type: 'studio-complete',
      screenshot,
      shape,
      widthCm: d.width / 10,
      depthCm: d.depth / 10,
      heightCm: d.height / 10,
    },
    location.origin
  );
}
let sdk;
function channel() {
  return (sdk ||= new Promise((resolve, reject) => {
    const key = window.OrderConfig?.CHANNEL_TALK_PLUGIN_KEY;
    if (!key) return reject(Error('채널톡 설정을 확인해 주세요.'));
    const ch = (window.ChannelIO ||= Object.assign(
      function (...args) {
        ch.q.push(args);
      },
      { q: [] }
    ));
    const tag = document.createElement('script');
    const fail = () => reject(Error('채널톡에 연결할 수 없습니다. 네트워크 설정을 확인하세요.'));
    const timer = setTimeout(fail, 15000);
    tag.src = 'https://cdn.channel.io/plugin/ch-plugin-web.js';
    tag.onerror = fail;
    tag.onload = () =>
      window.ChannelIO('boot', { pluginKey: key }, (err) => {
        clearTimeout(timer);
        if (err) fail();
        else resolve();
      });
    document.head.appendChild(tag);
  }).catch((e) => {
    sdk = null;
    throw e;
  }));
}
export async function inquiry(model, d, screenshot, signal) {
  if (!navigator.onLine) throw Error('인터넷에 연결한 후 다시 시도하세요.');
  await channel();
  if (signal.aborted) return;
  const blob = await (await fetch(screenshot, { signal })).blob();
  const file = new File([blob], 'clay-design.png', { type: blob.type });
  const url = await window.OrderImageUpload.uploadFile(file, 'studio_quote_' + Date.now(), signal).catch(
    () => {
      throw Error('도안 이미지를 업로드하지 못했습니다. 다시 시도해 주세요.');
    }
  );
  if (signal.aborted) return;
  if (!url) throw Error('도안 업로드 주소를 확인하지 못했습니다.');
  const message = [
    '안녕하세요, ' + model.name + ' 제작 견적 문의드립니다.',
    '도안 이미지: ' + url,
    '너비 × 깊이 × 높이: ' + [d.width, d.depth, d.height].map(round).join(' × ') + ' mm',
    '벽 두께 ' + model.wall + ' mm · 바닥 두께 ' + model.floor + ' mm',
    '굽 높이 ' + model.footH + ' mm',
  ].join('\n');
  window.ChannelIO('openChat', undefined, message);
}
