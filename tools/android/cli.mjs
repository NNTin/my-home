import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  apkProblems,
  fingerprintOf,
  flavourTask,
  keyFiles,
  recordingFiles,
  latestRedirect,
  loadApps,
  MIN_SDK,
  plan,
  releaseSet,
  secretsIn,
  stampedValues,
  validAcceptedKeys,
  statements,
} from './apps.mjs';

const run = (command, args) =>
  execFileSync(command, args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });

const appOf = (environment) => {
  const app = loadApps()[environment];
  if (app === undefined) throw new Error(`"${environment}" is no environment`);
  return app;
};

const commands = {
  statements: ([environment]) => `${JSON.stringify(statements(appOf(environment)), null, 2)}\n`,
  plan: () => {
    const planned = plan({
      refType: process.env.GITHUB_REF_TYPE,
      refName: process.env.GITHUB_REF_NAME,
      runNumber: process.env.GITHUB_RUN_NUMBER,
    });
    return [
      `release=${planned.release}`,
      `environments=${JSON.stringify(planned.environments)}`,
      `environment=${planned.release ? planned.environments[0] : ''}`,
      `version-name=${planned.versionName}`,
      `version-code=${planned.versionCode}`,
      `tasks=${planned.environments.map((name) => `:app:assemble${flavourTask(name)}`).join(' ')}`,
      '',
    ].join('\n');
  },
  'check-apk': ([environment, apk, aapt2, versionName, versionCode]) => {
    const app = appOf(environment);
    const problems = [
      ...apkProblems({
        badging: run(aapt2, ['dump', 'badging', apk]),
        manifest: run(aapt2, ['dump', 'xmltree', '--file', 'AndroidManifest.xml', apk]),
        app,
        versionName,
        versionCode,
      }),
      ...secretsIn(
        execFileSync('unzip', ['-p', apk], { maxBuffer: 1024 * 1024 * 1024 }).toString('latin1'),
      ).map((name) => `the APK holds ${name}`),
    ];
    if (problems.length > 0) throw new Error(`${apk}:\n  ${problems.join('\n  ')}`);
    return `${apk}: ${app.applicationId} ${versionName} (${versionCode}), nothing but ${app.origin}\n`;
  },
  'check-certificate': ([apk, apksigner, environment, throwaway]) => {
    const found = fingerprintOf(run(apksigner, ['verify', '--print-certs', apk]));
    const expected = throwaway ?? appOf(environment).certificateSha256;
    if (found !== expected) throw new Error(`${apk} is signed by ${found}, not by ${expected}`);
    return `${apk}: signed by ${throwaway ? 'the throwaway key' : `${environment}'s key`}\n`;
  },
  'check-tree': () => {
    const tracked = run('git', ['ls-files', '-z']).split('\0').filter(Boolean);
    const found = keyFiles(tracked);
    if (found.length > 0)
      throw new Error(`a signing key never goes into git:\n  ${found.join('\n  ')}`);
    const recordings = recordingFiles(tracked, (file) => readFileSync(file, 'latin1'));
    if (recordings.length > 0)
      throw new Error(
        `a locate recording of the home never goes into git (docs/design/locate-recording.md):\n  ${recordings.join('\n  ')}`,
      );
    validAcceptedKeys(
      JSON.parse(
        readFileSync(new URL('../../apps/android/accepted-keys.json', import.meta.url), 'utf8'),
      ),
    );
    return 'android: no keystore, signing property file or locate recording in the tree; the accepted context keys are public keys.\n';
  },
  'stamp-chart': ([values, environment, digest]) => {
    writeFileSync(values, stampedValues(readFileSync(values, 'utf8'), { environment, digest }));
    return `${values}: ${environment} ${digest}\n`;
  },
  'release-json': ([environment, apk, versionName, versionCode, commit]) => {
    const app = appOf(environment);
    const bytes = readFileSync(apk);
    return `${JSON.stringify(
      {
        environment,
        applicationId: app.applicationId,
        versionCode: Number(versionCode),
        versionName,
        apk: { path: `my-home-${environment}-${versionName}.apk`, size: bytes.length },
        apkSha256: run('sha256sum', [apk]).split(' ')[0],
        certificateSha256: app.certificateSha256,
        minSdk: MIN_SDK,
        bridgeProtocol: { min: 1, max: 1 },
        commit,
      },
      null,
      2,
    )}\n`;
  },
};

const sha256Of = (file) => run('sha256sum', [file]).split(' ')[0];

const writeSet = (out, kept, fileOf) => {
  const downloads = path.join(out, 'downloads', 'android');
  mkdirSync(downloads, { recursive: true });
  for (const release of kept) {
    const from = fileOf(release);
    if (sha256Of(from) !== release.apkSha256)
      throw new Error(`${release.apk.path} is not the file its release names`);
    copyFileSync(from, path.join(downloads, release.apk.path));
  }
  writeFileSync(path.join(downloads, 'release.json'), `${JSON.stringify(kept[0], null, 2)}\n`);
  writeFileSync(path.join(downloads, 'releases.json'), `${JSON.stringify(kept, null, 2)}\n`);
  writeFileSync(path.join(out, 'latest.conf'), latestRedirect(kept[0]));
  return kept
    .map((release) => `${release.apk.path} ${release.versionName} (${release.versionCode})\n`)
    .join('');
};

commands['release-set'] = ([current, previous, out]) => {
  const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
  const released = read(path.join(current, 'release.json'));
  const listed = path.join(previous, 'releases.json');
  const before = existsSync(listed) ? read(listed) : [];
  const kept = releaseSet(released, before);
  return writeSet(out, kept, (release) =>
    path.join(release === released ? current : previous, release.apk.path),
  );
};

commands['rehearsal-set'] = ([environment, out]) => {
  const app = appOf(environment);
  const work = path.join(out, '..', `rehearsal-${environment}`);
  mkdirSync(work, { recursive: true });
  const make = (versionName, versionCode) => {
    const file = path.join(work, `my-home-${environment}-${versionName}.apk`);
    writeFileSync(file, `not an app: a file to serve, ${environment} ${versionName}\n`.repeat(64));
    return {
      environment,
      applicationId: app.applicationId,
      versionCode,
      versionName,
      apk: { path: path.basename(file), size: readFileSync(file).length },
      apkSha256: sha256Of(file),
      certificateSha256: app.certificateSha256,
      minSdk: MIN_SDK,
      bridgeProtocol: { min: 1, max: 1 },
      commit: '0'.repeat(40),
    };
  };
  const kept = releaseSet(make('0.0.4', 4), [make('0.0.3', 3), make('0.0.1', 1), make('0.0.2', 2)]);
  return writeSet(out, kept, (release) => path.join(work, release.apk.path));
};

const [name, ...args] = process.argv.slice(2);
try {
  if (!Object.hasOwn(commands, name))
    throw new Error(`usage: cli.mjs ${Object.keys(commands).join(' | ')}`);
  process.stdout.write(commands[name](args));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
