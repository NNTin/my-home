import { UsageError } from '../../my-home-environments/src/exit';

export class Refused extends Error {}

const PEOPLE_OR_PLACE =
  /\b(address|street|city|town|location|located|coordinates?|gps|neighbou?rs?|neighbou?rhood|person|persons|people|faces?|child|children)\b/i;

export function refuseText(name: string, text: string): void {
  if (text.length > 300 || text.includes('\n') || text.includes('---') || text.includes('{{')) {
    throw new UsageError(`${name} must be one line of at most 300 characters`);
  }
  if (PEOPLE_OR_PLACE.test(text)) {
    throw new Refused(
      `refused: ${name} asks about people or the location; a generated image never shows or describes either`,
    );
  }
}

export const PHOTO_ID = /^[0-9a-f-]{8,64}$/;
export const AI_ID = /^ai-[0-9a-f-]{36}$/;
export const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export const KINDS = [
  'cleanup',
  'geometry',
  'perspectives',
  'texture',
  'artwork',
  'restyle',
] as const;
export const MINUTE = /^[0-9]{1,4}$/;
export type Kind = (typeof KINDS)[number];

export const VIEWS = /^(front|right|left|back|top)(,(front|right|left|back|top)){0,3}$/;
export const CROP = /^[1-9][0-9]*x[1-9][0-9]*\+[0-9]+\+[0-9]+$/;
export const METRES = /^[0-9]+(\.[0-9]+)?$/;
export const SIZE = /^[0-9]+(\.[0-9]+)?x[0-9]+(\.[0-9]+)?$/;
