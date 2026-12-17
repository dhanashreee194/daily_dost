import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

export async function buildManifest({ tag, repository, artifactsDirectory, publishedAt = new Date().toISOString() }) {
  if (!/^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(tag)) {
    throw new Error('Release tag must be a stable vMAJOR.MINOR.PATCH tag');
  }
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) {
    throw new Error('Repository must use owner/repository format');
  }
  if (!artifactsDirectory) throw new Error('Artifacts directory is required');

  const version = tag.slice(1);
  const targets = [
    { key: 'windows-x86_64', bundle: `${version}-windows-x86_64-setup.exe` },
    { key: 'darwin-x86_64', bundle: `${version}-darwin-x86_64.app.tar.gz` },
    { key: 'darwin-aarch64', bundle: `${version}-darwin-aarch64.app.tar.gz` },
  ];
  const platforms = {};

  for (const target of targets) {
    const filename = `SimpleCRM-${target.bundle}`;
    const bundlePath = path.join(artifactsDirectory, filename);
    const signaturePath = `${bundlePath}.sig`;
    const signature = (await readFile(signaturePath, 'utf8')).trim();
    if (!signature) throw new Error(`Updater signature is empty for ${target.key}`);
    platforms[target.key] = {
      signature,
      url: `https://github.com/${repository}/releases/download/${tag}/${encodeURIComponent(filename)}`,
    };
  }

  // Also require the installer payloads and signatures before a release can be published.
  for (const filename of [
    `SimpleCRM-${version}-windows-x86_64-setup.exe.sig`,
    `SimpleCRM-${version}-windows-x86_64.msi`,
    `SimpleCRM-${version}-windows-x86_64.msi.sig`,
    `SimpleCRM-${version}-darwin-x86_64.dmg`,
    `SimpleCRM-${version}-darwin-aarch64.dmg`,
  ]) {
    const content = await readFile(path.join(artifactsDirectory, filename));
    if (content.byteLength === 0) throw new Error(`Release asset is empty: ${filename}`);
  }

  return {
    version,
    notes: `SimpleCRM ${tag}`,
    pub_date: publishedAt,
    platforms,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [tag, repository, artifactsDirectory, outputFile] = process.argv.slice(2);
  if (!outputFile) throw new Error('Output file path is required');
  const manifest = await buildManifest({ tag, repository, artifactsDirectory });
  await writeFile(outputFile, `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600 });
}
