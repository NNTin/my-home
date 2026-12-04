import { androidApkPath } from '@my-home/shared';
import { useEffect, useState } from 'react';
import { SkButton } from '../hud/SkButton';
import {
  readAndroidRelease,
  readInstalledApp,
  type InstalledApp,
  type ReleaseRead,
} from '../native/release';
import { chunkLoaded } from '../published/states';
import { inScope } from '../scope/scope';
import { SuggestionCategories, useCategories } from '../vision/SuggestionCategories';

chunkLoaded('android-app');

export const megabytes = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

export function androidAppLines(
  release: Exclude<ReleaseRead, 'unavailable'>,
  installed: InstalledApp | undefined,
): { status: string; download: { label: string; href: string } | undefined } {
  const have = installed && `Installed: ${installed.versionName} (${installed.versionCode})`;
  if (release === 'unreadable') {
    return { status: have ?? 'Android app: its version could not be read', download: undefined };
  }
  const offer = (label: string) => ({ label, href: androidApkPath(release) });
  const name = release.environment === 'staging' ? 'my-home Staging' : 'my-home';
  const offered = `${name} ${release.versionName}, ${megabytes(release.apk.size)}`;
  if (!installed)
    return { status: `Android app: ${offered}`, download: offer('Download Android APK') };
  return installed.versionCode < release.versionCode
    ? { status: `${have}. Newer: ${offered}`, download: offer('Download the update') }
    : { status: `${have}, the newest`, download: undefined };
}

export function AndroidApp() {
  const [release, setRelease] = useState<ReleaseRead>();
  const [installed, setInstalled] = useState<InstalledApp>();
  const [asked, setAsked] = useState(0);
  const [categories, setCategories] = useCategories();
  useEffect(
    () =>
      inScope(async (scope) => {
        const [read, app] = await Promise.all([
          readAndroidRelease(scope.signal),
          readInstalledApp(scope),
        ]);
        if (scope.ended) return;
        setRelease(read);
        setInstalled(app);
      }),
    [asked],
  );
  if (release === undefined || release === 'unavailable') return null;
  const lines = androidAppLines(release, installed);
  return (
    <div className="tools-android" role="group" aria-label="Android app">
      <p className="tools-status" role="status">
        {lines.status}
      </p>
      {lines.download && (
        <SkButton
          size="compact"
          variant="secondary"
          href={lines.download.href}
          navigation="document"
        >
          {lines.download.label}
        </SkButton>
      )}
      {release === 'unreadable' && (
        <SkButton size="compact" variant="secondary" onClick={() => setAsked((n) => n + 1)}>
          Read again
        </SkButton>
      )}
      {installed && <SuggestionCategories choice={categories} onChange={setCategories} />}
    </div>
  );
}
