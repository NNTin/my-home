import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  apkProblems,
  ENVIRONMENTS,
  fingerprintOf,
  flavourTask,
  githubChecksum,
  keyFiles,
  recordingFiles,
  latestRedirect,
  loadApps,
  plan,
  releaseSet,
  secretsIn,
  shortcutProblems,
  stampedValues,
  statements,
  validAcceptedKeys,
  validApps,
} from './apps.mjs';

const apps = loadApps();
const staging = apps.staging;

const badging = (lines = []) =>
  [
    "package: name='xyz.nntin.myhome.staging' versionCode='7' versionName='0.1.0' platformBuildVersionName='16' platformBuildVersionCode='36' compileSdkVersion='36' compileSdkVersionCodename='16'",
    "sdkVersion:'35'",
    "targetSdkVersion:'36'",
    "uses-permission: name='xyz.nntin.myhome.staging.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION'",
    ...lines,
    "application-label:'my-home Staging'",
  ].join('\n');

const manifest = (
  host = 'home-staging.nntin.xyz',
  start = 'https://home-staging.nntin.xyz/',
  service = 'androidx.browser.customtabs.PostMessageService',
) =>
  [
    '      E: service (line=70)',
    `        A: http://schemas.android.com/apk/res/android:name(0x01010003)="${service}" (Raw: "${service}")`,
    '      E: meta-data (line=30)',
    '        A: http://schemas.android.com/apk/res/android:name(0x01010003)="android.support.customtabs.trusted.DEFAULT_URL" (Raw: "android.support.customtabs.trusted.DEFAULT_URL")',
    `        A: http://schemas.android.com/apk/res/android:value(0x01010024)="${start}" (Raw: "${start}")`,
    '        A: http://schemas.android.com/apk/res/android:value(0x01010024)="customtabs" (Raw: "customtabs")',
    '          E: data (line=50)',
    '            A: http://schemas.android.com/apk/res/android:scheme(0x01010027)="https" (Raw: "https")',
    `            A: http://schemas.android.com/apk/res/android:host(0x01010028)="${host}" (Raw: "${host}")`,
  ].join('\n');

const problems = (change = {}) =>
  apkProblems({
    badging: badging(),
    manifest: manifest(),
    app: staging,
    versionName: '0.1.0',
    versionCode: 7,
    ...change,
  });

describe('the two apps', () => {
  it('are two packages, two origins and two keys', () => {
    assert.equal(apps.production.applicationId, 'xyz.nntin.myhome');
    assert.equal(staging.applicationId, 'xyz.nntin.myhome.staging');
    assert.equal(apps.production.origin, 'https://home.nntin.xyz');
    assert.equal(staging.origin, 'https://home-staging.nntin.xyz');
  });

  it('refuses a shared key, a third environment and an unknown field', () => {
    const copy = () => structuredClone(apps);
    const shared = copy();
    shared.staging.certificateSha256 = shared.production.certificateSha256;
    assert.throws(() => validApps(shared), /share one certificateSha256/);
    assert.throws(() => validApps({ ...copy(), feasibility: copy().staging }), /names/);
    const secret = copy();
    secret.staging.keystorePassword = 'x';
    assert.throws(() => validApps(secret), /unknown keystorePassword/);
    const plain = copy();
    plain.staging.origin = 'http://home-staging.nntin.xyz';
    assert.throws(() => validApps(plain), /origin/);
    const scheme = copy();
    scheme.staging.intentScheme = 'https';
    assert.throws(() => validApps(scheme), /intentScheme/);
  });

  it("states each app's package and key, and nothing of the other's", () => {
    const [statement] = statements(staging);
    assert.deepEqual(statement.relation, [
      'delegate_permission/common.handle_all_urls',
      'delegate_permission/common.use_as_origin',
    ]);
    assert.deepEqual(statement.target, {
      namespace: 'android_app',
      package_name: 'xyz.nntin.myhome.staging',
      sha256_cert_fingerprints: [staging.certificateSha256],
    });
    assert.equal(JSON.stringify(statements(staging)).includes('xyz.nntin.myhome"'), false);
  });
});

describe('the plan of a run', () => {
  it('releases one app from its tag', () => {
    assert.deepEqual(plan({ refType: 'tag', refName: 'android-staging-v0.1.0', runNumber: '7' }), {
      release: true,
      environments: ['staging'],
      versionName: '0.1.0',
      versionCode: 7,
    });
    assert.deepEqual(
      plan({ refType: 'tag', refName: 'android-production-v1.2.3', runNumber: '12' }).environments,
      ['production'],
    );
  });

  it('builds both apps and releases none without a tag', () => {
    const planned = plan({ refType: 'branch', refName: 'main', runNumber: '3' });
    assert.equal(planned.release, false);
    assert.deepEqual(planned.environments, ['production', 'staging']);
  });

  it('refuses another tag and a run number that is no version code', () => {
    for (const refName of [
      'android-v1.0.0',
      'android-staging-v1.0',
      'android-feasibility-v1.0.0',
      'android-staging-v1.0.0-rc1',
      'v1.0.0',
    ])
      assert.throws(() => plan({ refType: 'tag', refName, runNumber: '1' }), /no release tag/);
    assert.throws(
      () => plan({ refType: 'tag', refName: 'android-staging-v1.0.0', runNumber: '' }),
      /no version code/,
    );
  });

  it('names the Gradle variant of an environment', () => {
    assert.equal(flavourTask('staging'), 'StagingRelease');
  });
});

describe('the check of a built APK', () => {
  it('passes the staging app', () => assert.deepEqual(problems(), []));

  it('passes the camera and vibration, and no other permission', () => {
    assert.deepEqual(
      problems({ badging: badging(["uses-permission: name='android.permission.CAMERA'"]) }),
      [],
    );
    for (const permission of [
      'android.permission.INTERNET',
      'android.permission.ACCESS_NETWORK_STATE',
      'android.permission.RECORD_AUDIO',
      'android.permission.ACCESS_FINE_LOCATION',
    ])
      assert.deepEqual(problems({ badging: badging([`uses-permission: name='${permission}'`]) }), [
        `the permission ${permission} is not allowed`,
      ]);
  });

  it("reports the other app's package, a wrong version and an older Android", () => {
    assert.deepEqual(problems({ app: apps.production }).slice(0, 1), [
      'the package is xyz.nntin.myhome.staging, not xyz.nntin.myhome',
    ]);
    assert.deepEqual(problems({ versionCode: 8 }), ['the version code is 7, not 8']);
    assert.deepEqual(problems({ versionName: '0.2.0' }), ['the version name is 0.1.0, not 0.2.0']);
    assert.deepEqual(problems({ badging: badging().replace("'35'", "'34'") }), [
      'the minimum SDK is 34, not 35',
    ]);
  });

  it('reports another host or start address', () => {
    assert.deepEqual(problems({ manifest: manifest('home.nntin.xyz') }), [
      'the manifest verifies no host',
      'the manifest names the host home.nntin.xyz, not home-staging.nntin.xyz',
    ]);
    assert.deepEqual(problems({ manifest: manifest(undefined, 'https://example.org/') }), [
      'the manifest does not start at https://home-staging.nntin.xyz/',
      'the manifest names the address https://example.org/',
    ]);
    assert.deepEqual(
      problems({
        manifest: `${manifest()}\n${manifest('capture').replace('"https"', '"myhome-staging"').replace('(Raw: "https")', '')}`,
      }),
      [],
    );
    assert.deepEqual(problems({ manifest: manifest().replace('="https"', '="http"') }), [
      'the manifest names the scheme http',
    ]);
    assert.deepEqual(problems({ manifest: '' }), [
      'the manifest declares no androidx.browser.customtabs.PostMessageService: the browser hands the page its channel through it',
      'the manifest verifies no host',
      'the manifest does not start at https://home-staging.nntin.xyz/',
    ]);
  });

  it('refuses an APK without the service the browser hands the channel through', () => {
    assert.deepEqual(
      problems({ manifest: manifest(undefined, undefined, 'xyz.nntin.myhome.OtherService') }),
      [
        'the manifest declares no androidx.browser.customtabs.PostMessageService: the browser hands the page its channel through it',
      ],
    );
  });

  it('finds a credential in the bytes of an APK', () => {
    assert.deepEqual(secretsIn('classes.dex xyz.nntin.myhome https://home.nntin.xyz'), []);
    const entropy = 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5';
    const token = `${'ghp_'}${entropy}${githubChecksum(entropy)}`;
    assert.equal(token.length, 40);
    assert.deepEqual(secretsIn(`a ${token} b`), ['a GitHub token']);
    assert.deepEqual(secretsIn(`\u0000${token.slice(0, 20)}${token}\u00ff`), ['a GitHub token']);
    assert.deepEqual(secretsIn(`a ${'ghp_'}${'a1'.repeat(18)} b`), []);
    assert.equal(githubChecksum('123456789'), '3jZRME');
    assert.deepEqual(secretsIn(`-----BEGIN ${'PRIVATE'} KEY-----`), ['a private key']);
  });
});

describe('the recording check', () => {
  it('finds a locate recording by its name, or a ZIP that holds one', () => {
    const contents = {
      'docs/a.zip': 'PK recording.json frames.ndjson.gz video.webm',
      'tools/other.zip': 'PK something else',
    };
    assert.deepEqual(
      recordingFiles(
        [
          'apps/web/src/a.ts',
          'my-home-locate-20261205-101500.zip',
          'tmp/My-Home-Locate-x.ZIP',
          'docs/a.zip',
          'tools/other.zip',
        ],
        (file) => contents[file] ?? '',
      ),
      ['my-home-locate-20261205-101500.zip', 'tmp/My-Home-Locate-x.ZIP', 'docs/a.zip'],
    );
  });
});

describe('the signing checks', () => {
  it('finds a keystore or a signing property file in the tree', () => {
    assert.deepEqual(
      keyFiles([
        'apps/android/app/build.gradle.kts',
        'apps/android/gradle.properties',
        'apps/android/gradle/wrapper/gradle-wrapper.properties',
        'apps/android/release.keystore',
        'apps/android/app/upload.jks',
        'keys/staging.p12',
        'apps/android/keystore.properties',
        'apps/android/app/signing.properties',
      ]),
      [
        'apps/android/release.keystore',
        'apps/android/app/upload.jks',
        'keys/staging.p12',
        'apps/android/keystore.properties',
        'apps/android/app/signing.properties',
      ],
    );
  });

  it("reads a certificate's fingerprint as the apps file writes it", () => {
    const hex = staging.certificateSha256.replaceAll(':', '').toLowerCase();
    assert.equal(
      fingerprintOf(
        `Signer #1 certificate DN: CN=x\nSigner #1 certificate SHA-256 digest: ${hex}\n`,
      ),
      staging.certificateSha256,
    );
    assert.equal(fingerprintOf('DOES NOT VERIFY'), undefined);
  });
});

describe('the stamp of the distribution chart', () => {
  const values = "environment: ''\nimage:\n  repository: ghcr.io/x/y\n  digest: ''\n";
  const digest = `sha256:${'ab'.repeat(32)}`;

  it('sets the environment and the image digest', () => {
    assert.equal(
      stampedValues(values, { environment: 'staging', digest }),
      `environment: "staging"\nimage:\n  repository: ghcr.io/x/y\n  digest: "${digest}"\n`,
    );
  });

  it('refuses a tag for a digest, an unknown environment and stamped values', () => {
    assert.throws(() => stampedValues(values, { environment: 'staging', digest: 'latest' }));
    assert.throws(() => stampedValues(values, { environment: 'preview', digest }));
    const stamped = stampedValues(values, { environment: 'staging', digest });
    assert.throws(() => stampedValues(stamped, { environment: 'staging', digest }), /no empty/);
  });
});

describe('the releases a distribution image holds', () => {
  const release = (versionCode, change = {}) => ({
    environment: 'staging',
    applicationId: staging.applicationId,
    versionCode,
    versionName: `0.0.${versionCode}`,
    apk: { path: `my-home-staging-0.0.${versionCode}.apk`, size: 10 },
    apkSha256: 'a'.repeat(64),
    certificateSha256: staging.certificateSha256,
    ...change,
  });
  const codes = (set) => set.map((kept) => kept.versionCode);

  it('are the new one and the two before it, newest first', () => {
    assert.deepEqual(codes(releaseSet(release(1), [])), [1]);
    assert.deepEqual(
      codes(releaseSet(release(5), [release(2), release(4), release(3)])),
      [5, 4, 3],
    );
  });

  it('never hold a version code that is not above every published one', () => {
    assert.throws(() => releaseSet(release(3), [release(3)]), /not above/);
    assert.throws(() => releaseSet(release(2), [release(4)]), /not above/);
  });

  it("never hold another environment's app, another key's, or a file that is no APK of ours", () => {
    assert.throws(
      () => releaseSet(release(2), [release(1, { environment: 'production' })]),
      /production release in the staging set/,
    );
    assert.throws(
      () =>
        releaseSet(release(2), [
          release(1, { certificateSha256: apps.production.certificateSha256 }),
        ]),
      /another key/,
    );
    assert.throws(
      () => releaseSet(release(2, { apk: { path: '../../etc/passwd', size: 1 } }), []),
      /no APK file/,
    );
    assert.throws(
      () =>
        releaseSet(release(2), [
          release(1, { apk: { path: 'my-home-staging-0.0.2.apk', size: 1 } }),
        ]),
      /same APK file/,
    );
  });

  it('never let a cache keep what names the current file: the redirect of latest.apk and release.json', () => {
    const conf = readFileSync(
      new URL('../../apps/android/distribution/nginx.conf', import.meta.url),
      'utf8',
    );
    const location = (path) => conf.slice(conf.indexOf(`location = ${path} {`)).split('\n  }')[0];
    for (const path of ['/downloads/android/latest.apk', '/downloads/android/release.json']) {
      assert.match(location(path), /add_header Cache-Control "no-store" always;/, path);
      assert.doesNotMatch(location(path), /no-cache|max-age|immutable/, path);
    }
    assert.match(
      conf.slice(conf.indexOf('location ~ ')).split('\n  }')[0],
      /add_header Cache-Control "private, max-age=31536000, immutable" always;/,
    );
  });

  it('send latest.apk to the exact current file, on the same origin', () => {
    assert.equal(
      latestRedirect(release(5)),
      'return 302 /downloads/android/my-home-staging-0.0.5.apk;\n',
    );
  });
});

describe('the context keys an app accepts', () => {
  const key = `MCowBQYDK2VwAyEA${'A'.repeat(43)}=`;

  it('are Ed25519 public keys by id, per environment, and may be none', () => {
    assert.deepEqual(validAcceptedKeys({ production: {}, staging: {} }), {
      production: {},
      staging: {},
    });
    validAcceptedKeys({ production: {}, staging: { 'staging-1': key } });
  });

  it('are never a private key, another kind of key, or shared between environments', () => {
    const pkcs8 = `MC4CAQAwBQYDK2VwBCIEI${'A'.repeat(42)}=`;
    assert.throws(
      () => validAcceptedKeys({ production: {}, staging: { k: pkcs8 } }),
      /no Ed25519 public key/,
    );
    assert.throws(
      () => validAcceptedKeys({ production: {}, staging: { k: 'AAAA' } }),
      /no Ed25519 public key/,
    );
    assert.throws(
      () => validAcceptedKeys({ production: {}, staging: { 'Bad Id': key } }),
      /no key id/,
    );
    assert.throws(
      () => validAcceptedKeys({ production: { p: key }, staging: { s: key } }),
      /other environment/,
    );
    assert.throws(() => validAcceptedKeys({ staging: {} }), /names/);
  });
});

describe('the launcher shortcut to the measurement page', () => {
  const shortcuts = (environment) =>
    readFileSync(
      new URL(`../../apps/android/app/src/${environment}/res/xml/shortcuts.xml`, import.meta.url),
      'utf8',
    );

  it('opens the measurement page of its own app, in each environment', () => {
    for (const environment of ENVIRONMENTS)
      assert.deepEqual(shortcutProblems(shortcuts(environment), apps[environment]), []);
  });

  it('is refused when it names the other app or another address', () => {
    assert.deepEqual(shortcutProblems(shortcuts('staging'), apps.production), [
      'a shortcut opens https://home-staging.nntin.xyz/?android=measure, not https://home.nntin.xyz/?android=measure',
      'a shortcut starts xyz.nntin.myhome.staging, not xyz.nntin.myhome',
      'a shortcut starts xyz.nntin.myhome.staging, not xyz.nntin.myhome',
    ]);
    assert.deepEqual(shortcutProblems('<shortcuts />', apps.staging), [
      'the shortcuts do not hold the one shortcut to the measurement page',
    ]);
    assert.deepEqual(
      shortcutProblems(
        shortcuts('staging').replace('android:targetPackage="xyz.nntin.myhome.staging" />', '/>'),
        apps.staging,
      ),
      ['a shortcut does not name the application it starts'],
    );
  });
});

describe('the factory surface the APK carries', () => {
  const web = new URL('../../apps/web/camera-surface/', import.meta.url);
  const factory = new URL(
    '../../apps/android/app/src/main/assets/factory-surface/',
    import.meta.url,
  );
  const read = (base, name) => readFileSync(new URL(name, base), 'utf8');

  it('runs the same script and layout as the surface the web builds', () => {
    for (const name of ['surface.js', 'surface.css'])
      assert.equal(
        read(factory, name),
        read(web, name),
        `${name} differs: copy it from apps/web/camera-surface`,
      );
  });

  it('has every element the script reaches for, and loads only its own files', () => {
    const page = read(factory, 'index.html');
    const script = read(factory, 'surface.js');
    for (const [, id] of script.matchAll(/el\('([a-z-]+)'\)/g))
      assert.match(page, new RegExp(`id="${id}"`), `the factory page has no #${id}`);
    const loaded = [...page.matchAll(/(?:src|href)="([^"]+)"/g)].map((match) => match[1]);
    assert.deepEqual(loaded.sort(), ['factory.css', 'surface.css', 'surface.js']);
    assert.doesNotMatch(page, /sakuga|https?:/);
  });
});
