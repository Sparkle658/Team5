/** Display direction only; does not determine clinical recovery or measurement significance. */
export function trendChange(metric: string, from: number | null | undefined, to: number | null | undefined) {
  if (from == null || to == null || !Number.isFinite(from) || !Number.isFinite(to)) return null;
  const delta = Number((to - from).toFixed(metric === 'pain' ? 0 : 1));
  const direction = metric === 'pain' ? -1
    : ['arm_elevation_deg', 'external_rotation_deg', 'arm_trunk_angle_deg'].includes(metric) ? 1 : 0;
  const tone = delta === 0 || direction === 0 ? 'neutral' : delta * direction > 0 ? 'positive' : 'negative';
  return { delta, tone } as const;
}
