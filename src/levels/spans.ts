/** The solid pieces of the run [from, to] once an opening of ±halfGap is cut around each gap center. */
export function spans(
  from: number,
  to: number,
  gaps: number[],
  halfGap: number,
): [number, number][] {
  const pieces: [number, number][] = [];
  let start = from;
  for (const gap of [...gaps].sort((a, b) => a - b)) {
    if (gap - halfGap > start) pieces.push([start, gap - halfGap]);
    start = Math.max(start, gap + halfGap);
  }
  if (to > start) pieces.push([start, to]);
  return pieces;
}
