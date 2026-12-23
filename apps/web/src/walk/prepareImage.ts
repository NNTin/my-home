import { DEFAULT_FOCAL_LENGTH_35MM, horizontalFov } from '../photos/fieldOfView';
import { storedIfPossible } from '../storage/storedIfPossible';

export const MAX_UPLOAD_EDGE = 2560;

export interface CameraHints {
  width?: number;
  height?: number;
  zoom?: number;
  source?: 'in-page' | 'camera-app';
  fovH?: number;
}

export const MAIN_CAMERA_FOCAL_RANGE = { min: 20, max: 30 } as const;
const isMainCamera = (focal: number) =>
  focal >= MAIN_CAMERA_FOCAL_RANGE.min && focal <= MAIN_CAMERA_FOCAL_RANGE.max;

export interface PreparedImage {
  blob: Blob;
  fovH: number;
}

export function focalLength35mm(file: ArrayBuffer): number | undefined {
  const view = new DataView(file);
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return undefined;
  let offset = 2;
  while (offset + 4 <= view.byteLength && view.getUint8(offset) === 0xff) {
    const marker = view.getUint8(offset + 1);
    const size = view.getUint16(offset + 2);
    if (
      marker === 0xe1 &&
      offset + 10 <= view.byteLength &&
      view.getUint32(offset + 4) === 0x45786966
    ) {
      return readFocalLength(view, offset + 10, Math.min(view.byteLength, offset + 2 + size));
    }
    if (marker === 0xda || size < 2) break;
    offset += 2 + size;
  }
  return undefined;
}

export function jpegSize(file: ArrayBuffer): { width: number; height: number } | undefined {
  const view = new DataView(file);
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return undefined;
  let orientation = 1;
  let offset = 2;
  while (offset + 4 <= view.byteLength && view.getUint8(offset) === 0xff) {
    const marker = view.getUint8(offset + 1);
    const size = view.getUint16(offset + 2);
    if (
      marker === 0xe1 &&
      offset + 10 <= view.byteLength &&
      view.getUint32(offset + 4) === 0x45786966
    ) {
      orientation = readOrientation(
        view,
        offset + 10,
        Math.min(view.byteLength, offset + 2 + size),
      );
    }
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (offset + 9 > view.byteLength) return undefined;
      const height = view.getUint16(offset + 5);
      const width = view.getUint16(offset + 7);
      if (width === 0 || height === 0) return undefined;
      const turned = orientation >= 5 && orientation <= 8;
      return turned ? { width: height, height: width } : { width, height };
    }
    if (marker === 0xda || size < 2) break;
    offset += 2 + size;
  }
  return undefined;
}

export function jpegIsPortrait(file: ArrayBuffer): boolean | undefined {
  const size = jpegSize(file);
  return size && size.height > size.width;
}

function readOrientation(view: DataView, tiff: number, end: number): number {
  if (tiff + 8 > end) return 1;
  const little = view.getUint16(tiff) === 0x4949;
  const ifd = tiff + view.getUint32(tiff + 4, little);
  if (ifd + 2 > end) return 1;
  const count = view.getUint16(ifd, little);
  for (let i = 0; i < count; i++) {
    const entry = ifd + 2 + i * 12;
    if (entry + 12 > end) return 1;
    if (view.getUint16(entry, little) === 0x0112) return view.getUint16(entry + 8, little);
  }
  return 1;
}

function readFocalLength(view: DataView, tiff: number, end: number): number | undefined {
  if (tiff + 8 > end) return undefined;
  const little = view.getUint16(tiff) === 0x4949;
  const find = (ifd: number, tag: number): number | undefined => {
    if (ifd + 2 > end) return undefined;
    const count = view.getUint16(ifd, little);
    for (let i = 0; i < count; i++) {
      const entry = ifd + 2 + i * 12;
      if (entry + 12 > end) return undefined;
      if (view.getUint16(entry, little) === tag) return entry + 8;
    }
    return undefined;
  };
  const exifPointer = find(tiff + view.getUint32(tiff + 4, little), 0x8769);
  if (exifPointer === undefined) return undefined;
  const value = find(tiff + view.getUint32(exifPointer, little), 0xa405);
  if (value === undefined) return undefined;
  const focal = view.getUint16(value, little);
  return focal > 0 ? focal : undefined;
}

const FOCAL_LENGTH_KEY = 'my-home.camera.focal-length-35mm';

export function rememberedFocalLength(): number {
  try {
    const value = Number(localStorage.getItem(FOCAL_LENGTH_KEY));
    return Number.isFinite(value) && isMainCamera(value) ? value : DEFAULT_FOCAL_LENGTH_35MM;
  } catch {
    return DEFAULT_FOCAL_LENGTH_35MM;
  }
}

function rememberFocalLength(focal: number) {
  storedIfPossible(() => localStorage.setItem(FOCAL_LENGTH_KEY, String(focal)));
}

export async function prepareImage(file: Blob, camera: CameraHints = {}): Promise<PreparedImage> {
  let focal: number | undefined;
  let header: { width: number; height: number } | undefined;
  try {
    const head = await file.slice(0, 256 * 1024).arrayBuffer();
    focal = focalLength35mm(head);
    header = jpegSize(head);
  } catch {
    focal = undefined;
  }
  if (focal !== undefined && camera.source !== undefined && isMainCamera(focal)) {
    rememberFocalLength(focal);
  }
  const fov = (width: number, height: number) =>
    camera.fovH !== undefined
      ? camera.fovH
      : focal === undefined
        ? horizontalFov(width, height, rememberedFocalLength(), camera.zoom ?? 1)
        : horizontalFov(width, height, focal);
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, MAX_UPLOAD_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('no 2d context');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const { width, height } = bitmap;
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.9),
    );
    if (!blob) throw new Error('encoding failed');
    return { blob, fovH: fov(width, height) };
  } catch {
    const size =
      header ??
      (camera.width && camera.height ? { width: camera.width, height: camera.height } : undefined);
    return { blob: file, fovH: size ? fov(size.width, size.height) : fov(3, 4) };
  }
}

export function takenAtOf(file: Blob, now = Date.now()): string {
  const modified = file instanceof File ? file.lastModified : NaN;
  return new Date(
    Number.isFinite(modified) && modified > 0 && modified <= now ? modified : now,
  ).toISOString();
}
