// Puts a rider on an SVG path, both wheels on the line.
// Works in the path's own coordinates, so it stays exact at any scale.

export function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2
}

/**
 * @param {SVGPathElement} path route the rider follows
 * @param {number} progress 0..1; at 0 the rear wheel is at the start, at 1 the front wheel is at the end
 * @param {number} wheelbase distance between the points where the wheels touch the ground
 * @returns {{ x: number, y: number, angle: number, reached: number }}
 *   x, y: rear wheel; angle in degrees; reached: part of the path (0..1) behind the front wheel
 */
export function rideAlong(path, progress, wheelbase) {
  const length = path.getTotalLength()
  const rearAt = Math.min(1, Math.max(0, progress)) * (length - wheelbase)
  const rear = path.getPointAtLength(rearAt)
  const front = path.getPointAtLength(rearAt + wheelbase)
  return {
    x: rear.x,
    y: rear.y,
    angle: (Math.atan2(front.y - rear.y, front.x - rear.x) * 180) / Math.PI,
    reached: (rearAt + wheelbase) / length,
  }
}
