import { existsSync, readFileSync } from 'node:fs';
import { hostPageFiles, viewerFiles } from '../paths';

export const VIEWER_URI = 'ui://my-home/viewer/v1.html';
export const VIEWER_MIME_TYPE = 'text/html;profile=mcp-app';
export const UI_EXTENSION = 'io.modelcontextprotocol/ui';

const ANY_VERSION = /^ui:\/\/my-home\/viewer\/v\d+\.html$/;

export const isViewerUri = (uri: string) => ANY_VERSION.test(uri);

export const VIEWER_RESOURCE = {
  uri: VIEWER_URI,
  name: 'viewer',
  title: 'my-home viewer',
  description: 'The interactive 3D viewer of the apartment that show_home opens.',
  mimeType: VIEWER_MIME_TYPE,
} as const;

export const PICTURE_URI = 'ui://my-home/picture/v1.html';
export const PICTURES_VIEW = 'pictures';

const ANY_PICTURE_VERSION = /^ui:\/\/my-home\/picture\/v\d+\.html$/;

export const isPictureUri = (uri: string) => ANY_PICTURE_VERSION.test(uri);

export const PICTURE_RESOURCE = {
  uri: PICTURE_URI,
  name: 'picture',
  title: 'my-home picture',
  description: 'Shows the pictures a capture tool answered, to the person in the conversation.',
  mimeType: VIEWER_MIME_TYPE,
} as const;

export function pictureHtml(viewer: string): string {
  const marked = viewer.replace(/<html\b/i, () => `<html data-view="${PICTURES_VIEW}"`);
  if (marked === viewer) throw new Error('The viewer has no <html> element to mark');
  return marked;
}

export const PICTURE_UI = { resourceUri: PICTURE_URI } as const;

export const VIEWER_UI = { csp: {}, prefersBorder: true } as const;

export function readViewer(files: readonly string[] = viewerFiles): string | undefined {
  const file = files.find((candidate) => existsSync(candidate));
  return file === undefined ? undefined : readFileSync(file, 'utf8');
}

export const readHostPage = (files: readonly string[] = hostPageFiles) => readViewer(files);
