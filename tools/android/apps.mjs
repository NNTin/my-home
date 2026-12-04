import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const ENVIRONMENTS = ['production', 'staging'];
export const ALLOWED_PERMISSIONS = ['android.permission.CAMERA', 'android.permission.VIBRATE'];
export const MIN_SDK = 35;
export const CAMERA_HOST = 'capture';
export const CHANNEL_SERVICE = 'androidx.browser.customtabs.PostMessageService';

const FINGERPRINT = /^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/;
const APPLICATION_ID = /^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9]*)+$/;
const TAG = /^android-(production|staging)-v(\d+\.\d+\.\d+)$/;

export const validApps = (apps) => {
  const names = Object.keys(apps).sort();
  if (names.join() !== ENVIRONMENTS.join())
    throw new Error(`apps.json names ${names.join(', ')}, not ${ENVIRONMENTS.join(', ')}`);
  for (const name of names) {
    const { applicationId, origin, intentScheme, certificateSha256, ...rest } = apps[name];
    if (Object.keys(rest).length > 0)
      throw new Error(`${name}: unknown ${Object.keys(rest).join(', ')}`);
    if (!APPLICATION_ID.test(applicationId ?? '')) throw new Error(`${name}: applicationId`);
    if (new URL(origin).origin !== origin || !origin.startsWith('https://'))
      throw new Error(`${name}: origin`);
    if (!/^myhome(?:-[a-z]+)?$/.test(intentScheme ?? '')) throw new Error(`${name}: intentScheme`);
    if (!FINGERPRINT.test(certificateSha256 ?? '')) throw new Error(`${name}: certificateSha256`);
  }
  for (const key of ['applicationId', 'origin', 'intentScheme', 'certificateSha256'])
    if (new Set(names.map((name) => apps[name][key])).size !== names.length)
      throw new Error(`two environments share one ${key}`);
  return apps;
};

export const loadApps = () =>
  validApps(
    JSON.parse(
      readFileSync(fileURLToPath(new URL('../../apps/android/apps.json', import.meta.url)), 'utf8'),
    ),
  );

export const statements = (app) => [
  {
    relation: [
      'delegate_permission/common.handle_all_urls',
      'delegate_permission/common.use_as_origin',
    ],
    target: {
      namespace: 'android_app',
      package_name: app.applicationId,
      sha256_cert_fingerprints: [app.certificateSha256],
    },
  },
];

export const flavourTask = (environment) =>
  `${environment[0].toUpperCase()}${environment.slice(1)}Release`;

export const plan = ({ refType, refName, runNumber }) => {
  if (refType !== 'tag')
    return {
      release: false,
      environments: ENVIRONMENTS,
      versionName: '0.0.0-ci',
      versionCode: 1,
    };
  const match = TAG.exec(refName);
  if (match === null)
    throw new Error(
      `"${refName}" is no release tag: android-<environment>-v<major>.<minor>.<patch>`,
    );
  const versionCode = Number(runNumber);
  if (!Number.isSafeInteger(versionCode) || versionCode < 1 || versionCode > 2_100_000_000)
    throw new Error(`"${runNumber}" is no version code`);
  return { release: true, environments: [match[1]], versionName: match[2], versionCode };
};

const attribute = (text, name) =>
  [...text.matchAll(new RegExp(`android:${name}\\(0x[0-9a-f]+\\)="([^"]*)"`, 'g'))].map(
    (match) => match[1],
  );

export const apkProblems = ({ badging, manifest, app, versionName, versionCode }) => {
  const problems = [];
  const pack = /^package: name='([^']*)' versionCode='([^']*)' versionName='([^']*)'/m.exec(
    badging,
  );
  if (pack === null) return ['the badging names no package'];
  if (pack[1] !== app.applicationId)
    problems.push(`the package is ${pack[1]}, not ${app.applicationId}`);
  if (pack[2] !== String(versionCode))
    problems.push(`the version code is ${pack[2]}, not ${versionCode}`);
  if (pack[3] !== versionName) problems.push(`the version name is ${pack[3]}, not ${versionName}`);
  const minSdk = /^(?:min)?[sS]dkVersion:'(\d+)'/m.exec(badging)?.[1];
  if (Number(minSdk) !== MIN_SDK) problems.push(`the minimum SDK is ${minSdk}, not ${MIN_SDK}`);
  const allowed = new Set([
    ...ALLOWED_PERMISSIONS,
    `${app.applicationId}.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`,
  ]);
  for (const match of badging.matchAll(/^uses-permission(?:-sdk-\d+)?: name='([^']*)'/gm))
    if (!allowed.has(match[1])) problems.push(`the permission ${match[1]} is not allowed`);
  if (!attribute(manifest, 'name').includes(CHANNEL_SERVICE))
    problems.push(
      `the manifest declares no ${CHANNEL_SERVICE}: the browser hands the page its channel through it`,
    );
  const host = new URL(app.origin).host;
  const hosts = attribute(manifest, 'host');
  if (!hosts.includes(host)) problems.push('the manifest verifies no host');
  for (const found of hosts)
    if (found !== host && found !== CAMERA_HOST)
      problems.push(`the manifest names the host ${found}, not ${host}`);
  for (const scheme of attribute(manifest, 'scheme'))
    if (scheme !== 'https' && scheme !== app.intentScheme)
      problems.push(`the manifest names the scheme ${scheme}`);
  const urls = attribute(manifest, 'value').filter((value) =>
    /^[a-z][a-z0-9+.-]*:\/\//i.test(value),
  );
  if (!urls.includes(`${app.origin}/`))
    problems.push(`the manifest does not start at ${app.origin}/`);
  for (const url of urls)
    if (url !== `${app.origin}/`) problems.push(`the manifest names the address ${url}`);
  return problems;
};

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

export const githubChecksum = (entropy) => {
  let crc = 0xffffffff;
  for (let i = 0; i < entropy.length; i++)
    crc = CRC_TABLE[(crc ^ entropy.charCodeAt(i)) & 0xff] ^ (crc >>> 8);
  let rest = (crc ^ 0xffffffff) >>> 0;
  let out = '';
  while (rest > 0) {
    out = BASE62[rest % 62] + out;
    rest = Math.floor(rest / 62);
  }
  return out.padStart(6, '0');
};

const githubToken = (content) =>
  [...content.matchAll(/gh[pousr]_(?=([A-Za-z0-9]{30})([A-Za-z0-9]{6}))/g)].some(
    (match) => githubChecksum(match[1]) === match[2],
  ) || /github_pat_[A-Za-z0-9]{22}_[A-Za-z0-9]{59}/.test(content);

const SECRETS = [
  ['a GitHub token', githubToken],
  ['a private key', (content) => /-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(content)],
  [
    'a JSON web token',
    (content) => /eyJ[A-Za-z0-9_-]{16,}\.eyJ[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/.test(content),
  ],
];

export const secretsIn = (content) =>
  SECRETS.filter(([, found]) => found(content)).map(([name]) => name);

export const KEY_FILE =
  /\.(?:jks|keystore|p12|pfx)$|(?:^|\/)(?:keystore|signing|key|release)\.properties$/i;

export const keyFiles = (files) => files.filter((file) => KEY_FILE.test(file));

export const RECORDING_FILE = /(^|\/)my-home-locate-[^/]*\.zip$/i;

export const recordingFiles = (files, read) =>
  files.filter((file) => {
    if (RECORDING_FILE.test(file)) return true;
    if (!/\.zip$/i.test(file)) return false;
    const bytes = read(file);
    return bytes.includes('recording.json') && bytes.includes('frames.ndjson.gz');
  });

export const fingerprintOf = (printedCerts) =>
  /certificate SHA-256 digest: ([0-9a-f]{64})/i
    .exec(printedCerts)?.[1]
    .toUpperCase()
    .match(/../g)
    .join(':');

export const stampedValues = (values, { environment, digest }) => {
  if (!ENVIRONMENTS.includes(environment)) throw new Error(`"${environment}" is no environment`);
  if (!/^sha256:[0-9a-f]{64}$/.test(digest)) throw new Error(`"${digest}" is no image digest`);
  const lines = values.split('\n');
  const set = (key, value) => {
    const at = lines.findIndex((line) => new RegExp(`^\\s*${key}: (?:""|'')$`).test(line));
    if (at < 0) throw new Error(`the values have no empty ${key}`);
    lines[at] = lines[at].replace(/(?:""|'')$/, JSON.stringify(value));
  };
  set('environment', environment);
  set('digest', digest);
  return lines.join('\n');
};

export const KEPT_RELEASES = 3;
const APK_PATH = /^my-home-(production|staging)-\d+\.\d+\.\d+\.apk$/;

export const releaseSet = (current, previous) => {
  for (const release of [current, ...previous]) {
    if (!APK_PATH.test(release?.apk?.path ?? '')) throw new Error('a release names no APK file');
    if (release.environment !== current.environment)
      throw new Error(`a ${release.environment} release in the ${current.environment} set`);
    if (
      release.applicationId !== current.applicationId ||
      release.certificateSha256 !== current.certificateSha256
    )
      throw new Error(`${release.apk.path} is another app or is signed by another key`);
  }
  const older = previous
    .filter((release) => release.versionCode < current.versionCode)
    .sort((a, b) => b.versionCode - a.versionCode);
  if (older.length !== previous.length)
    throw new Error(`version code ${current.versionCode} is not above every published one`);
  const kept = [current, ...older].slice(0, KEPT_RELEASES);
  if (new Set(kept.map((release) => release.apk.path)).size !== kept.length)
    throw new Error('two releases name the same APK file');
  return kept;
};

export const latestRedirect = (release) => `return 302 /downloads/android/${release.apk.path};\n`;

const ED25519_SPKI = /^MCowBQYDK2VwAyEA[A-Za-z0-9+/]{43}=$/;

export const validAcceptedKeys = (keys) => {
  const names = Object.keys(keys).sort();
  if (names.join() !== ENVIRONMENTS.join())
    throw new Error(`accepted-keys.json names ${names.join(', ')}, not ${ENVIRONMENTS.join(', ')}`);
  const seen = new Set();
  for (const name of names)
    for (const [keyId, key] of Object.entries(keys[name])) {
      if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(keyId))
        throw new Error(`${name}: "${keyId}" is no key id`);
      if (!ED25519_SPKI.test(key))
        throw new Error(`${name}: ${keyId} is no Ed25519 public key (SPKI, base64)`);
      if (seen.has(key)) throw new Error(`${name}: ${keyId} is a key of the other environment too`);
      seen.add(key);
    }
  return keys;
};

export const MEASURE_ADDRESS = '/?android=measure';

export const shortcutProblems = (xml, app) => {
  const attribute = (name) =>
    [...xml.matchAll(new RegExp(`android:${name}="([^"]*)"`, 'g'))].map((match) => match[1]);
  const problems = [];
  for (const data of attribute('data'))
    if (data !== `${app.origin}${MEASURE_ADDRESS}`)
      problems.push(`a shortcut opens ${data}, not ${app.origin}${MEASURE_ADDRESS}`);
  for (const target of attribute('targetPackage'))
    if (target !== app.applicationId)
      problems.push(`a shortcut starts ${target}, not ${app.applicationId}`);
  if (attribute('data').length !== 1)
    problems.push('the shortcuts do not hold the one shortcut to the measurement page');
  if (attribute('targetPackage').length !== attribute('targetClass').length)
    problems.push('a shortcut does not name the application it starts');
  return problems;
};
