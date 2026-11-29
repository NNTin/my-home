import type { HomeSettingsApi } from '../api';
import { attempt, savedOrThrow } from '../save';
import type { DeclinationSource } from './WalkHud';

export async function saveHomeDeclination(
  api: Pick<HomeSettingsApi, 'get' | 'put'>,
  homeId: string,
  degrees: number,
  source: DeclinationSource,
): Promise<number> {
  const note =
    source === 'measured'
      ? 'Measured on site, entered in the app'
      : 'From a declination chart or model, entered in the app';
  const { version } = await api.get(homeId);
  const saved = savedOrThrow(
    await attempt(() =>
      api.put(homeId, {
        version,
        magneticDeclination: { value: degrees, source, note },
      }),
    ),
  );
  return saved.magneticDeclination?.value ?? degrees;
}
