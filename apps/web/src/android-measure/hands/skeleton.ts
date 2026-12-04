import { BONES } from './mesh';
import { INDEX_TIP, THUMB_TIP } from './pinch';
import type { ImagePoint } from './stats';

export const BONE_COLOUR = 'rgba(255, 255, 255, 0.95)';
export const PINCH_COLOUR = 'rgb(80, 255, 140)';

export function drawSkeleton(
  context: CanvasRenderingContext2D,
  hand: readonly ImagePoint[] | null,
  closed: boolean,
) {
  const { width, height } = context.canvas;
  context.clearRect(0, 0, width, height);
  if (!hand || hand.length < 21) return;
  const at = (index: number) => ({ x: hand[index]!.x * width, y: hand[index]!.y * height });
  const thick = Math.max(4, Math.round(width / 110));
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.strokeStyle = BONE_COLOUR;
  context.lineWidth = thick;
  context.beginPath();
  for (const [from, to] of BONES) {
    const a = at(from);
    const b = at(to);
    context.moveTo(a.x, a.y);
    context.lineTo(b.x, b.y);
  }
  context.stroke();
  context.fillStyle = BONE_COLOUR;
  for (let index = 0; index < hand.length; index++) {
    const point = at(index);
    context.beginPath();
    context.arc(point.x, point.y, thick * 0.9, 0, Math.PI * 2);
    context.fill();
  }
  if (!closed) return;
  const thumb = at(THUMB_TIP);
  const index = at(INDEX_TIP);
  context.strokeStyle = PINCH_COLOUR;
  context.lineWidth = thick * 2;
  context.beginPath();
  context.moveTo(thumb.x, thumb.y);
  context.lineTo(index.x, index.y);
  context.stroke();
}
