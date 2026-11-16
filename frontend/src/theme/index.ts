import { tokens } from './tokens.generated';

const p = tokens.colors;
const component = tokens.components;

/** Alpha variants always derive from the document palette, never another HEX. */
function alpha(hex: string, opacity: number): string {
  const channels = [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16));
  return `rgba(${channels.join(', ')}, ${opacity})`;
}

// Numeric compatibility tokens remain available for camera and chart geometry.
const fontSize = {
  9: tokens.typography['size-9'].fontSize,
  10: tokens.typography['size-10'].fontSize,
  11: tokens.typography['size-11'].fontSize,
  12: tokens.typography['size-12'].fontSize,
  13: tokens.typography['size-13'].fontSize,
  14: tokens.typography['size-14'].fontSize,
  15: tokens.typography['size-15'].fontSize,
  16: tokens.typography['size-16'].fontSize,
  17: tokens.typography['size-17'].fontSize,
  18: tokens.typography['size-18'].fontSize,
  19: tokens.typography['size-19'].fontSize,
  20: tokens.typography['size-20'].fontSize,
  22: tokens.typography['size-22'].fontSize,
  24: tokens.typography['size-24'].fontSize,
  27: tokens.typography['size-27'].fontSize,
  28: tokens.typography['size-28'].fontSize,
  40: tokens.typography['size-40'].fontSize,
  64: tokens.typography['size-64'].fontSize,
} as const;
const fontWeight = {
  300: tokens.typography['weight-300'].fontWeight,
  500: tokens.typography['weight-500'].fontWeight,
  600: tokens.typography['weight-600'].fontWeight,
  700: tokens.typography['weight-700'].fontWeight,
  800: tokens.typography['weight-800'].fontWeight,
} as const;
const lineHeight = {
  16: tokens.typography['line-16'].lineHeight,
  17: tokens.typography['line-17'].lineHeight,
  18: tokens.typography['line-18'].lineHeight,
  20: tokens.typography['line-20'].lineHeight,
  21: tokens.typography['line-21'].lineHeight,
  22: tokens.typography['line-22'].lineHeight,
  23: tokens.typography['line-23'].lineHeight,
  24: tokens.typography['line-24'].lineHeight,
  26: tokens.typography['line-26'].lineHeight,
  28: tokens.typography['line-28'].lineHeight,
  48: tokens.typography['line-48'].lineHeight,
} as const;

export const theme = {
  surface: {
    page: p.background,
    card: component.card.backgroundColor,
    muted: p.background,
    dark: component['card-dark'].backgroundColor,
    nav: alpha(p.surface, 0.97),
    modalBackdrop: alpha(p.navy, 0.4),
    darkSubtle: alpha(p.surface, 0.08),
    darkMuted: alpha(p.surface, 0.1),
  },
  text: {
    primary: p['on-surface'],
    secondary: p['on-surface-muted'],
    onDark: p.surface,
    onDarkMuted: p.divider,
    onDarkAccent: p['on-dark-accent'],
  },
  action: {
    primary: component['button-primary'].backgroundColor,
    onPrimary: component['button-primary'].color,
    pressed: component['button-primary-pressed'].backgroundColor,
    soft: component['button-secondary'].backgroundColor,
    onSoft: component['button-secondary'].color,
    onDark: p['on-dark-accent'],
  },
  border: {
    divider: p.divider,
    control: p['control-outline'],
    selected: p.primary,
    onDark: alpha(p.surface, 0.1),
  },
  metric: {
    brand: { bg: component['metric-brand'].backgroundColor, fg: component['metric-brand'].color },
    neutral: { bg: component['metric-neutral'].backgroundColor, fg: component['metric-neutral'].color },
    // Existing single-color pain summary; severity badges use painTone instead.
    pain: { bg: component['pain-moderate'].backgroundColor, fg: component['pain-moderate'].color },
  },
  data: {
    pain: {
      low: component['pain-low'],
      moderate: component['pain-moderate'],
      high: component['pain-high'],
      location: p['data-pain-location'],
      value: p['data-pain-value'],
      control: p['data-pain-control'],
      missing: { backgroundColor: p.background, color: p['on-surface-muted'] },
    },
    trend: {
      arm: p['data-trend-arm'],
      armText: p['data-trend-arm-text'],
      trunk: p['data-trend-trunk'],
      trunkText: p['data-trend-trunk-text'],
      pain: p['data-trend-pain'],
      painText: p['data-trend-pain-text'],
      // The inactive Router history used one teal series for every metric.
      legacy: p['data-trend-arm-text'],
    },
    change: {
      positive: p['data-change-positive'],
      negative: p['data-change-negative'],
      neutral: p['data-change-neutral'],
      onDark: p['data-change-on-dark'],
      surface: alpha(p['data-change-highlight'], 0.2),
    },
  },
  // 기존 비교·권고 단계의 카드 색상. 통증·추이·오류 토큰과 독립적으로 유지한다.
  coreResult: {
    blue: component['core-result-blue'],
    yellow: component['core-result-yellow'],
    red: component['core-result-red'],
    unrated: component['core-result-unrated'],
  },
  feedback: {
    error: component['feedback-error'],
    errorOnDark: p['feedback-error-on-dark'],
    warning: component['feedback-warning'],
  },
  camera: {
    background: component.camera.backgroundColor,
    text: component.camera.color,
    muted: p.divider,
    accent: p['on-dark-accent'],
    guide: p['on-dark-accent'],
    guideStrong: alpha(p['on-dark-accent'], 0.9),
    guideSoft: alpha(p['on-dark-accent'], 0.8),
    guideReference: p.surface,
    glow: p['on-dark-accent'],
    selection: p['primary-pressed'],
    outline: p['control-outline'],
    caption: alpha(p.navy, 0.6),
    badge: alpha(p.navy, 0.7),
  },
  body: {
    fill: p.background,
    outline: p['control-outline'],
    detail: p.divider,
    region: p['control-outline'],
  },
  elevation: {
    small: { shadowColor: p.navy, shadowOpacity: 0.03, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
    soft: { shadowColor: p.navy, shadowOpacity: 0.03, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 1 },
    primary: { shadowColor: p.primary, shadowOpacity: 0, shadowRadius: 0, shadowOffset: { width: 0, height: 0 }, elevation: 0 },
    segment: { shadowColor: p.navy, shadowOpacity: 0.03, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
    dark: { shadowColor: p.navy, shadowOpacity: 0, shadowRadius: 0, shadowOffset: { width: 0, height: 0 }, elevation: 0 },
  },
  ui: {
    screenPadding: tokens.spacing[20],
    sectionGap: tokens.spacing[24],
    cardPadding: component.card.padding,
    cardRadius: component.card.borderRadius,
    controlRadius: component.input.borderRadius,
    controlHeight: component['button-primary'].height,
    rowHeight: tokens.spacing[56],
    navHeight: tokens.spacing[64],
    titleSize: fontSize[24],
    sectionTitleSize: fontSize[18],
    bodySize: fontSize[16],
    captionSize: fontSize[14],
    resultSize: fontSize[40],
    iconSize: fontSize[22],
  },
  fontSize,
  fontWeight,
  lineHeight,
  tracking: {
    tight: tokens.typography['tracking-tight'].letterSpacing,
    normal: tokens.typography['tracking-1'].letterSpacing,
    wide: tokens.typography['tracking-1-5'].letterSpacing,
    brand: tokens.typography['tracking-2'].letterSpacing,
  },
  space: tokens.spacing,
  radius: tokens.rounded,
} as const;

/** Existing display bands, not diagnostic thresholds. Missing is never low pain. */
export function painTone(score: number | null | undefined): { backgroundColor: string; color: string } {
  if (score == null || !Number.isFinite(score) || score < 0 || score > 10) return theme.data.pain.missing;
  if (score <= 3) return theme.data.pain.low;
  if (score <= 5) return theme.data.pain.moderate;
  return theme.data.pain.high;
}
