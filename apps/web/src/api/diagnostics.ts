import {
  DIAGNOSTICS_CONTENT_TYPE,
  DiagnosticsRun,
  diagnosticsPath,
} from '@my-home/shared/diagnostics';
import { request } from './request';

export const diagnosticsApi = {
  send: (homeId: string, run: Uint8Array<ArrayBuffer>): Promise<DiagnosticsRun> =>
    request('POST', diagnosticsPath(homeId), DiagnosticsRun, {
      blob: new Blob([run], { type: DIAGNOSTICS_CONTENT_TYPE }),
      headers: { 'content-type': DIAGNOSTICS_CONTENT_TYPE },
    }),
};
