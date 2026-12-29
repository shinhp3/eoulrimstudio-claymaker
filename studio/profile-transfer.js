import { radiusAt } from './geo-curves.js?v=2.0.6';
import { corresponding, commonScale } from './profile-match.js?v=2.0.5';
import { clamp, last } from './project.js?v=2.0.6';

const near = (a, b) => Math.abs(a - b) < 1e-8;
const clean = (v) => +v.toFixed(10);
const moved = ({ at, to, gain }) => !near(at, to) || !near(gain, 1);

// A handle at fraction "at" moves to "to" and multiplies the local radius
// by "gain". Fractions are measured from the bottom of the body, above the foot.
// Store this sparse map once, instead of repeatedly sampling a resampled vase.
function interpolate(anchors, t) {
  let i = 1;
  while (i < anchors.length - 1 && anchors[i].at < t) i++;
  const a = anchors[i - 1],
    b = anchors[i];
  const u = clamp((t - a.at) / (b.at - a.at), 0, 1);
  return { to: a.to + (b.to - a.to) * u, gain: a.gain + (b.gain - a.gain) * u };
}

// Retain the new vessel's own knots and curve styles. Where its sampling
// skips the edited region, insert an anchor evaluated on its original curve.
function project(recipe, anchors) {
  const h = last(recipe).z;
  const knots = recipe.profile.map((p) => ({ base: p, ...interpolate(anchors, p.z / h) }));
  const lip = clamp(anchors.at(-1).to * h, recipe.floor + 1, 600);
  for (const [i, k] of knots.entries()) {
    k.z = clamp(k.to * h, i * 0.2, lip - (knots.length - 1 - i) * 0.2);
    if (i) k.z = Math.max(k.z, knots[i - 1].z + 0.2);
  }
  for (const a of anchors.slice(1, -1).filter(moved)) {
    if (knots.length >= 40) break;
    const z = a.to * h;
    const j = knots.findIndex((k) => k.z >= z);
    if (j <= 0 || z - knots[j - 1].z < 0.2 || knots[j].z - z < 0.2) continue;
    const base = {
      r: radiusAt(recipe.profile, a.at * h),
      z: a.at * h,
      type: 'smooth',
      curve: 0.86,
      above: 1,
      below: 1,
      lock: 'none',
    };
    knots.splice(j, 0, { base, ...a, z });
  }
  return {
    base: knots.map((k) => k.base),
    profile: knots.map(({ base, gain, z }) => ({
      ...base,
      z: clean(z),
      r: clean(clamp(base.r * gain, 2, 350)),
    })),
  };
}

function edits(model, recipe) {
  const current = model.profile;
  const prior = model.profileWarp ? project(recipe, model.profileWarp) : null;
  const reference = prior?.profile ?? recipe.profile;
  const home = prior?.base ?? recipe.profile;
  const ids = corresponding(reference, current);
  // A global resize made in Dimensions should never be mistaken for pulling
  // every point. Keep each target's native diameter, height, wall and foot.
  const sr = commonScale(reference, current, ids, 'r');
  const sz = commonScale(reference, current, ids, 'z');
  if (
    prior &&
    current.length === reference.length &&
    current.every((p, i) => near(p.r, reference[i].r * sr) && near(p.z, reference[i].z * sz))
  ) {
    return model.profileWarp.map((a) => ({ ...a }));
  }
  const h = last(recipe).z;
  const anchors = current.map((p, i) => {
    const base = home[ids[i]];
    return { at: base ? base.z / h : null, to: p.z / (sz * h), gain: base ? p.r / (base.r * sr) : 1 };
  });
  // An inserted handle lives between its neighbours even when those neighbours
  // have themselves moved. Its reference radius comes from the unedited curve.
  for (let i = 1; i < anchors.length - 1; i++) {
    const p = anchors[i];
    if (p.at !== null) continue;
    let j = i + 1;
    while (anchors[j].at === null) j++;
    const left = anchors[i - 1],
      right = anchors[j];
    p.at = left.at + ((right.at - left.at) * (p.to - left.to)) / (right.to - left.to);
    p.gain = current[i].r / (radiusAt(recipe.profile, p.at * h) * sr);
  }
  return anchors.some(moved) ? anchors : null;
}

export function transferProfile(model, source, next) {
  const anchors = edits(model, source);
  if (!anchors) return;
  next.profile = project(next, anchors).profile;
  next.profileWarp = anchors;
}
