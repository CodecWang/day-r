// Calibrated for DayR's RN50 INT8 vectors, not probability thresholds.
// See docs/architecture/benchmarks/2026-12-19-semantic-relevance.md.
export function semanticMatches(ranked: { photoId: string; score: number }[]) {
  const peak = ranked[0]?.score;
  if (peak === undefined) return { matches: [], broader: [] };
  // Don't force a result when even the nearest photo has weak evidence.
  // Cap the relative cutoff so one exceptionally good photo cannot hide the rest.
  const cutoff = peak < 0.51 ? Infinity : Math.max(0.49, Math.min(0.52, peak - 0.06));
  const loose = Math.max(0.47, Math.min(0.49, peak - 0.09));
  const matches: string[] = [];
  const broader: string[] = [];
  for (const { photoId, score } of ranked) {
    if (score < loose) break;
    broader.push(photoId);
    if (score >= cutoff) matches.push(photoId);
  }
  return { matches, broader };
}
