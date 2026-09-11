// src/components/posterColor.ts

import { z } from 'zod';

const BASE83 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#$%*+,-.:;=?@[]^_{|}~';
const MAX_COMPONENTS = 9;
const HEADER_LENGTH = 4;
const COMPONENT_LENGTH = 2;
const DC_START = 2;
const DC_END = 6;
const MAX_RGB = 0xffffff;
const HEX_COLOR_LENGTH = 6;

const blurhashSchema = z.string().min(DC_END)
  .max(HEADER_LENGTH + COMPONENT_LENGTH * MAX_COMPONENTS ** 2)
  .refine(value => {
    if ([...value].some(character => !BASE83.includes(character))) return false;
    const size = BASE83.indexOf(value[0]);
    if (size >= MAX_COMPONENTS ** 2) return false;
    const count = (size % MAX_COMPONENTS + 1) * (Math.floor(size / MAX_COMPONENTS) + 1);
    return value.length === HEADER_LENGTH + COMPONENT_LENGTH * count;
  });

/** BlurHash DC 是编码后的平均 sRGB 色；不是 dominant-color 聚类。 */
export function blurhashAverageColor(value: unknown, fallback: string): string {
  const parsed = blurhashSchema.safeParse(value);
  if (!parsed.success) return fallback;
  const color = [...parsed.data.slice(DC_START, DC_END)]
    .reduce((sum, character) => sum * BASE83.length + BASE83.indexOf(character), 0);
  return color <= MAX_RGB ? `#${color.toString(16).padStart(HEX_COLOR_LENGTH, '0')}` : fallback;
}
