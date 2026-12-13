export function formatExposureTime(seconds: number) {
  const denominator = Math.round(1 / seconds);
  if (seconds < 1 && Math.abs(denominator * seconds - 1) < 0.000001) return `1/${denominator} s`;
  return `${Number(seconds.toPrecision(6))} s`;
}
