import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { buildManifest } from './build-updater-manifest.mjs';
import { spawnSync } from 'node:child_process';

async function withReleaseAssets(run) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'simplecrm-release-test-'));
  const version = '1.2.3';
  const assets = [
    `SimpleCRM-${version}-windows-x86_64-setup.exe`,
    `SimpleCRM-${version}-windows-x86_64-setup.exe.sig`,
    `SimpleCRM-${version}-windows-x86_64.msi`,
    `SimpleCRM-${version}-windows-x86_64.msi.sig`,
    `SimpleCRM-${version}-darwin-x86_64.dmg`,
    `SimpleCRM-${version}-darwin-x86_64.app.tar.gz`,
    `SimpleCRM-${version}-darwin-x86_64.app.tar.gz.sig`,
    `SimpleCRM-${version}-darwin-aarch64.dmg`,
    `SimpleCRM-${version}-darwin-aarch64.app.tar.gz`,
    `SimpleCRM-${version}-darwin-aarch64.app.tar.gz.sig`,
  ];
  await Promise.all(assets.map((name) => writeFile(path.join(directory, name), name.endsWith('.sig') ? `signature-for-${name}\n` : 'test release payload')));
  try {
    await run(directory, version);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test('release manifest includes the signed Windows and both macOS updater assets', async () => {
  await withReleaseAssets(async (directory, version) => {
    const manifest = await buildManifest({
      tag: `v${version}`,
      repository: 'owner/daily-dost',
      artifactsDirectory: directory,
      publishedAt: '2026-12-16T00:00:00.000Z',
    });

    assert.equal(manifest.version, version);
    assert.deepEqual(Object.keys(manifest.platforms), ['windows-x86_64', 'darwin-x86_64', 'darwin-aarch64']);
    assert.equal(manifest.platforms['windows-x86_64'].signature, `signature-for-SimpleCRM-${version}-windows-x86_64-setup.exe.sig`);
    assert.equal(manifest.platforms['darwin-aarch64'].url,
      `https://github.com/owner/daily-dost/releases/download/v${version}/SimpleCRM-${version}-darwin-aarch64.app.tar.gz`);
  });
});

test('manifest generation fails closed when an updater signature is missing', async () => {
  await withReleaseAssets(async (directory, version) => {
    await rm(path.join(directory, `SimpleCRM-${version}-darwin-aarch64.app.tar.gz.sig`));
    await assert.rejects(
      buildManifest({ tag: `v${version}`, repository: 'owner/daily-dost', artifactsDirectory: directory }),
      /ENOENT/,
    );
  });
});

test('manifest CLI writes a JSON feed for a complete release', async () => {
  await withReleaseAssets(async (directory, version) => {
    const output = path.join(directory, 'latest.json');
    const script = new URL('./build-updater-manifest.mjs', import.meta.url);
    const result = spawnSync(process.execPath, [script.pathname, `v${version}`, 'owner/daily-dost', directory, output], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const manifest = JSON.parse(await readFile(output, 'utf8'));
    assert.equal(manifest.version, version);
    assert.equal(manifest.platforms['windows-x86_64'].signature, `signature-for-SimpleCRM-${version}-windows-x86_64-setup.exe.sig`);
  });
});

test('artifact staging fails when Windows signing sidecars are missing', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'simplecrm-bundle-test-'));
  const bundle = path.join(root, 'bundle');
  const output = path.join(root, 'staged');
  await mkdir(path.join(bundle, 'nsis'), { recursive: true });
  await mkdir(path.join(bundle, 'msi'), { recursive: true });
  await writeFile(path.join(bundle, 'nsis', 'SimpleCRM-setup.exe'), 'setup');
  await writeFile(path.join(bundle, 'msi', 'SimpleCRM.msi'), 'msi');
  try {
    const script = new URL('./stage-release-artifacts.mjs', import.meta.url);
    const result = spawnSync(process.execPath, [script.pathname, 'windows', 'x86_64', '1.2.3', bundle, output], { encoding: 'utf8' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /NSIS updater signature/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('artifact staging copies signed Windows installers and updater metadata', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'simplecrm-bundle-test-'));
  const bundle = path.join(root, 'bundle');
  const output = path.join(root, 'staged');
  await mkdir(path.join(bundle, 'nsis'), { recursive: true });
  await mkdir(path.join(bundle, 'msi'), { recursive: true });
  await writeFile(path.join(bundle, 'nsis', 'SimpleCRM-setup.exe'), 'setup');
  await writeFile(path.join(bundle, 'nsis', 'SimpleCRM-setup.exe.sig'), 'setup signature');
  await writeFile(path.join(bundle, 'msi', 'SimpleCRM.msi'), 'msi');
  await writeFile(path.join(bundle, 'msi', 'SimpleCRM.msi.sig'), 'msi signature');
  try {
    const script = new URL('./stage-release-artifacts.mjs', import.meta.url);
    const result = spawnSync(process.execPath, [script.pathname, 'windows', 'x86_64', '1.2.3', bundle, output], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(await readFile(path.join(output, 'SimpleCRM-1.2.3-windows-x86_64-setup.exe'), 'utf8'), 'setup');
    assert.equal(await readFile(path.join(output, 'SimpleCRM-1.2.3-windows-x86_64-setup.exe.sig'), 'utf8'), 'setup signature');
    assert.equal(await readFile(path.join(output, 'SimpleCRM-1.2.3-windows-x86_64.msi.sig'), 'utf8'), 'msi signature');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
