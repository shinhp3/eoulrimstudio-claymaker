// Radii and elevations are physical measurements in mm, independent of preview tessellation.
// [radius, elevation, optional knot style, optional smoothing] from the base to the lip.
export const categories = ['접시', '컵 및 잔', '그릇', '화병 및 병'];
const shape = (id, group, name, wall, floor, profile, section = {}, footH = 0, footD = 0) => ({
  id,
  category: categories[group],
  name,
  wall,
  floor,
  profile,
  section,
  footH,
  footD,
});

export const presets = [
  shape('plate', 0, '평접시', 3, 4, [
    [62, 0],
    [70, 1.5],
    [80, 5],
    [93, 10],
    [100, 13],
    [103, 16],
  ]),
  shape('deep-plate', 0, '깊은 접시', 3.4, 5, [
    [48, 0],
    [59, 2],
    [74, 10],
    [87, 24],
    [96, 32],
    [101, 34],
  ]),
  shape('rim-plate', 0, '림 접시', 3, 4, [
    [53, 0],
    [65, 3],
    [76, 13],
    [81, 17, 'corner'],
    [97, 19],
    [108, 22],
  ]),
  shape(
    'curve-plate',
    0,
    '곡면 접시',
    3,
    4.5,
    [
      [38, 0],
      [56, 2],
      [73, 7],
      [90, 16],
      [98, 23],
      [101, 28],
    ],
    { kind: 'ellipse', aspect: 0.82 }
  ),

  shape('cup', 1, '원통형', 3, 5, [
    [34, 0],
    [37, 2.5],
    [38, 7],
    [38, 40],
    [38, 86],
    [38, 95],
  ]),
  shape('taper-cup', 1, '테이퍼형', 2.8, 5, [
    [27, 0],
    [30, 4],
    [33, 29],
    [37, 62],
    [42, 100],
  ]),
  shape('curve-cup', 1, '곡선형', 3, 5, [
    [26, 0],
    [32, 4],
    [40, 20],
    [42, 36],
    [37, 72],
    [38, 82],
  ]),
  shape(
    'foot-cup',
    1,
    '굽이 있는 잔',
    3,
    5,
    [
      [24, 0],
      [31, 3],
      [40, 15],
      [44, 36],
      [45, 56],
    ],
    {},
    9,
    38
  ),

  shape(
    'rice',
    2,
    '밥그릇',
    3.5,
    5,
    [
      [30, 0],
      [42, 5],
      [53, 17],
      [60, 34],
      [63, 55],
    ],
    {},
    5,
    48
  ),
  shape(
    'soup',
    2,
    '국그릇',
    3.6,
    5.5,
    [
      [37, 0],
      [51, 4],
      [65, 16],
      [76, 36],
      [80, 56],
    ],
    {},
    4,
    60
  ),
  shape(
    'noodles',
    2,
    '면기',
    4,
    6,
    [
      [42, 0],
      [50, 4],
      [71, 27],
      [86, 51],
      [108, 74],
    ],
    {},
    6,
    68
  ),
  shape('deep-bowl', 2, '깊은 볼', 4, 6, [
    [33, 0],
    [49, 5],
    [65, 19],
    [77, 43],
    [82, 70],
    [82, 87],
  ]),

  shape('cylinder', 3, '원통형', 3.5, 6, [
    [33, 0],
    [37, 4],
    [37, 65],
    [37, 140],
    [37, 174],
  ]),
  shape('moon', 3, '항아리형', 4, 6, [
    [36, 0],
    [37, 5, 'corner'],
    [60, 25],
    [74, 52],
    [78, 78],
    [74, 104],
    [61, 127],
    [33, 150],
    [32, 158],
    [34, 162],
  ]),
  shape('neck', 3, '좁은 목 형태', 3.5, 6, [
    [32, 0],
    [42, 7],
    [53, 34],
    [55, 60],
    [45, 104],
    [21, 146],
    [17, 162],
    [17, 193],
    [20, 198],
  ]),
  shape('vase', 3, '곡선형', 3.5, 6, [
    [38, 0],
    [41, 6],
    [57, 35],
    [63, 63],
    [58, 90],
    [34, 132],
    [30, 150],
    [36, 174],
    [42, 180],
  ]),
];

export function radialPoints(n) {
  return Array.from({ length: n }, (_, i) => ({ angle: (360 * i) / n, radius: 1 }));
}

export function createModel(id = 'moon') {
  const p = presets.find((x) => x.id === id);
  if (!p) throw new Error('알 수 없는 프리셋입니다.');
  const section = {
    kind: 'circle',
    count: 6,
    bulge: 0.12,
    dip: 0.08,
    aspect: 1,
    round: 0.4,
    sharp: 0.25,
    rotation: 0,
    twist: 0,
    scaleY: 1,
    mode: 'all',
    from: 0,
    to: 1,
    symmetry: true,
    ...p.section,
  };
  section.points = radialPoints(2 * section.count);
  return {
    version: 2,
    preset: p.id,
    name:
      p.name +
      (p.category === categories[3]
        ? ' 화병'
        : p.category === categories[1] && !p.name.endsWith('잔')
          ? ' 컵'
          : ''),
    color: '#f4eee3',
    wall: p.wall,
    floor: p.floor,
    footH: p.footH,
    footD: p.footD || Math.floor(p.profile[0][0] * 1.45),
    profile: p.profile.map(([r, z, type = 'smooth', curve = 0.86]) => ({
      r,
      z,
      type,
      curve,
      lock: 'none',
      below: 1,
      above: 1,
    })),
    section,
  };
}
