import { copyFile, mkdir, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const [platform, architecture, version, bundleDirectory, outputDirectory] = process.argv.slice(2);

if (!['windows', 'darwin'].includes(platform)) throw new Error('Expected platform: windows or darwin');
if (!['x86_64', 'aarch64'].includes(architecture)) throw new Error('Expected architecture: x86_64 or aarch64');
if (platform === 'windows' && architecture !== 'x86_64') throw new Error('Only Windows x86_64 is configured');
if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) throw new Error('Invalid release version');
if (!bundleDirectory || !outputDirectory) throw new Error('Bundle and output directories are required');

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (entry) => {
    const entryPath = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(entryPath) : [entryPath];
  }));
  return nested.flat();
}

async function findRequired(files, predicate, description) {
  const matches = files.filter((file) => predicate(path.basename(file)));
  if (matches.length !== 1) throw new Error(`Expected exactly one ${description}; found ${matches.length}`);
  const file = matches[0];
  if ((await stat(file)).size === 0) throw new Error(`${description} is empty`);
  return file;
}

async function stage(source, filename) {
  const destination = path.join(outputDirectory, filename);
  await copyFile(source, destination);
}

await mkdir(outputDirectory, { recursive: true });
const files = await walk(bundleDirectory);
const prefix = `SimpleCRM-${version}-${platform}-${architecture}`;

if (platform === 'windows') {
  const setup = await findRequired(files, (name) => name.endsWith('-setup.exe'), 'NSIS setup executable');
  const setupSignature = await findRequired(files, (name) => name.endsWith('-setup.exe.sig'), 'NSIS updater signature');
  const msi = await findRequired(files, (name) => name.endsWith('.msi'), 'MSI installer');
  const msiSignature = await findRequired(files, (name) => name.endsWith('.msi.sig'), 'MSI updater signature');
  await stage(setup, `${prefix}-setup.exe`);
  await stage(setupSignature, `${prefix}-setup.exe.sig`);
  await stage(msi, `${prefix}.msi`);
  await stage(msiSignature, `${prefix}.msi.sig`);
} else {
  const appArchive = await findRequired(files, (name) => name.endsWith('.app.tar.gz'), 'macOS updater archive');
  const appSignature = await findRequired(files, (name) => name.endsWith('.app.tar.gz.sig'), 'macOS updater signature');
  const diskImage = await findRequired(files, (name) => name.endsWith('.dmg'), 'macOS disk image');
  await stage(appArchive, `${prefix}.app.tar.gz`);
  await stage(appSignature, `${prefix}.app.tar.gz.sig`);
  await stage(diskImage, `${prefix}.dmg`);
}
