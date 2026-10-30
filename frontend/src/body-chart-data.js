// 통증 부위 그림(pain body chart) 데이터
// - 좌표계: viewBox 0 0 240 300, 가운데 x = 120 (목·어깨·몸통 범위만 보이도록 상반신으로 자름)
// - 앞면은 사람의 오른쪽이 화면 왼쪽, 뒷면은 사람의 왼쪽이 화면 왼쪽에 보인다.

export const VIEW_W = 240
export const VIEW_H = 300

// 화면 왼쪽에 그린 도형을 좌우 반전한다 (path는 절대좌표 M/L/Q/C/Z만 사용)
function mirrorPath(d) {
  let i = 0
  return d.replace(/-?\d+(\.\d+)?/g, (m) =>
    i++ % 2 === 0 ? String(+(VIEW_W - parseFloat(m)).toFixed(1)) : m
  )
}

function mirror(shape) {
  const p = { ...shape.props }
  if (shape.type === 'rect') p.x = VIEW_W - p.x - p.width
  if (shape.type === 'ellipse' || shape.type === 'circle') p.cx = VIEW_W - p.cx
  if (shape.type === 'path') p.d = mirrorPath(p.d)
  return { ...shape, props: p }
}

const withMirror = (shapes) => [...shapes, ...shapes.map(mirror)]

// ---------- 몸 실루엣 (앞뒤 공통) ----------
const ARM = [
  { type: 'path', props: { d: 'M64,102 Q48,104 46,120 L42,186 Q44,196 54,196 Q63,196 64,186 L70,128 Q72,110 64,102 Z' } },
  { type: 'path', props: { d: 'M42,186 L38,262 Q40,270 48,270 Q56,270 57,262 L64,186 Z' } },
  { type: 'ellipse', props: { cx: 47, cy: 280, rx: 9, ry: 13 } },
]

export const SILHOUETTE = [
  { type: 'rect', props: { x: 107, y: 64, width: 26, height: 36, rx: 8 } }, // 목
  ...withMirror(ARM),
  { type: 'path', props: { d: 'M78,98 Q120,90 162,98 Q172,104 170,124 L164,200 Q160,232 164,264 L76,264 Q80,232 76,200 L70,124 Q68,104 78,98 Z' } }, // 몸통
  { type: 'circle', props: { cx: 120, cy: 40, r: 26 } }, // 머리
]

// 방향을 알려 주는 장식선 (누를 수 없음)
export const DECOR = {
  front: withMirror([{ type: 'path', props: { d: 'M86,104 Q100,108 114,102' } }]), // 쇄골
  back: [
    { type: 'path', props: { d: 'M120,100 L120,262' } }, // 척추
    ...withMirror([{ type: 'path', props: { d: 'M84,124 Q100,118 103,132 L99,160 Q88,166 82,150 Z' } }]), // 날개뼈
  ],
}

// ---------- 누를 수 있는 통증 부위 ----------
// group: 강도 슬라이더를 묶는 큰 부위 (neck=목, shoulder=어깨, back=등)
// 화면 왼쪽에 그린 도형 하나로 좌우 한 쌍을 만든다.
function pair(view, base, shape, leftLabel, rightLabel, group, screenLeftIs) {
  const other = screenLeftIs === 'R' ? 'L' : 'R'
  const label = (side) => (side === 'R' ? rightLabel : leftLabel)
  return [
    { id: `${base}_${screenLeftIs}`, label: label(screenLeftIs), group, view, shape },
    { id: `${base}_${other}`, label: label(other), group, view, shape: mirror(shape) },
  ]
}

// 위팔은 앞뒤 그림에 같은 id로 들어가서, 한쪽에서 누르면 양쪽 그림이 함께 칠해진다
const UPPER_ARM = { type: 'path', props: { d: 'M68,132 L64,180 Q60,186 54,186 Q47,186 46,178 L49,134 Q58,128 68,132 Z' } }

export const REGIONS = [
  // 앞면: 화면 왼쪽 = 사람의 오른쪽
  { id: 'neck_front', label: '목 앞', group: 'neck', view: 'front',
    shape: { type: 'rect', props: { x: 108, y: 72, width: 24, height: 22, rx: 7 } } },
  ...pair('front', 'shoulder_front', { type: 'ellipse', props: { cx: 84, cy: 116, rx: 12, ry: 12 } },
    '왼쪽 어깨 앞', '오른쪽 어깨 앞', 'shoulder', 'R'),
  ...pair('front', 'shoulder_side', { type: 'ellipse', props: { cx: 60, cy: 114, rx: 10, ry: 15 } },
    '왼쪽 어깨 옆', '오른쪽 어깨 옆', 'shoulder', 'R'),
  ...pair('front', 'upper_arm', UPPER_ARM, '왼쪽 위팔', '오른쪽 위팔', 'shoulder', 'R'),

  // 뒷면: 화면 왼쪽 = 사람의 왼쪽
  { id: 'neck_back', label: '목 뒤', group: 'neck', view: 'back',
    shape: { type: 'rect', props: { x: 108, y: 72, width: 24, height: 22, rx: 7 } } },
  ...pair('back', 'trapezius', { type: 'path', props: { d: 'M111,90 Q100,96 86,99 Q77,101 74,107 Q88,112 100,114 Q108,105 112,97 Z' } },
    '왼쪽 승모근', '오른쪽 승모근', 'neck', 'L'),
  ...pair('back', 'shoulder_back', { type: 'ellipse', props: { cx: 68, cy: 120, rx: 11, ry: 12 } },
    '왼쪽 어깨 뒤', '오른쪽 어깨 뒤', 'shoulder', 'L'),
  ...pair('back', 'upper_arm', UPPER_ARM, '왼쪽 위팔', '오른쪽 위팔', 'shoulder', 'L'),
  { id: 'interscapular', label: '날개뼈 사이', group: 'back', view: 'back',
    shape: { type: 'rect', props: { x: 106, y: 120, width: 28, height: 44, rx: 8 } } },
  { id: 'mid_back', label: '등 가운데', group: 'back', view: 'back',
    shape: { type: 'rect', props: { x: 94, y: 172, width: 52, height: 36, rx: 8 } } },
  { id: 'low_back', label: '허리', group: 'back', view: 'back',
    shape: { type: 'rect', props: { x: 92, y: 214, width: 56, height: 42, rx: 10 } } },
]

export const GROUP_LABELS = { neck: '목', shoulder: '어깨', back: '등' }

// 앞면 그림에서는 사람의 오른쪽이 화면 왼쪽에 있다는 안내 문구
export const SIDE_LABELS = {
  front: { left: '오른쪽', right: '왼쪽' },
  back: { left: '왼쪽', right: '오른쪽' },
}

// 고른 부위 id 목록 → 강도 슬라이더를 보여 줄 큰 부위 목록 (목 → 어깨 → 등 순서)
export function selectedGroups(selectedIds) {
  const groups = new Set(REGIONS.filter((r) => selectedIds.includes(r.id)).map((r) => r.group))
  return ['neck', 'shoulder', 'back'].filter((g) => groups.has(g))
}

export function regionLabel(id) {
  return REGIONS.find((r) => r.id === id)?.label ?? id
}
