// src/components/posterTransition.ts

import { z } from 'zod';

const coordinateSchema = z.union([z.string().trim().min(1), z.number()]).transform(Number).pipe(z.number().finite());
const originSchema = z.object({
  x: coordinateSchema, y: coordinateSchema,
  width: coordinateSchema.pipe(z.number().positive()), height: coordinateSchema.pipe(z.number().positive()),
});

export type DetailOrigin = Readonly<z.infer<typeof originSchema>>;
export type MovieOpenAction = (movieId: number, origin?: DetailOrigin | null) => void;
export interface FrameOffset { readonly x: number; readonly y: number }
interface MeasurablePoster {
  measureInWindow: (callback: (x: number, y: number, width: number, height: number) => void) => void;
}

export function parseDetailOrigin(params: Record<string, string | string[] | undefined>): DetailOrigin | null {
  const parsed = originSchema.safeParse({
    x: params.posterX, y: params.posterY, width: params.posterWidth, height: params.posterHeight,
  });
  return parsed.success ? parsed.data : null;
}

export function measuredPosterOrigin(x: number, y: number, width: number, height: number): DetailOrigin | null {
  const parsed = originSchema.safeParse({ x, y, width, height });
  return parsed.success ? parsed.data : null;
}

export function posterRouteParams(movieId: number, origin?: DetailOrigin | null) {
  return origin ? {
    id: movieId, posterX: origin.x, posterY: origin.y, posterWidth: origin.width, posterHeight: origin.height,
  } : { id: movieId };
}

export function openMeasuredPoster(
  poster: MeasurablePoster | null, movieId: number, onOpen: MovieOpenAction, reducedMotion: boolean,
): void {
  if (!poster || reducedMotion) { onOpen(movieId, null); return; }
  try {
    poster.measureInWindow((x, y, width, height) => onOpen(movieId, measuredPosterOrigin(x, y, width, height)));
  } catch {
    onOpen(movieId, null);
  }
}

/** 先测量目标容器的 window 偏移，避免把 window 坐标误当作容器坐标闪现。 */
export function posterArrivalFrame(
  origin: DetailOrigin | null, offset: FrameOffset | null, target: DetailOrigin,
  progress: number, reducedMotion: boolean,
) {
  'worklet';
  const animate = origin !== null && !reducedMotion;
  const visible = !animate || offset !== null;
  const value = animate ? Math.max(0, Math.min(1, progress)) : 1;
  const startX = origin && offset ? origin.x - offset.x : target.x;
  const startY = origin && offset ? origin.y - offset.y : target.y;
  const startWidth = origin?.width ?? target.width;
  const startHeight = origin?.height ?? target.height;
  return {
    left: startX + (target.x - startX) * value,
    top: startY + (target.y - startY) * value,
    width: startWidth + (target.width - startWidth) * value,
    height: startHeight + (target.height - startHeight) * value,
    opacity: visible ? 1 : 0,
  };
}
