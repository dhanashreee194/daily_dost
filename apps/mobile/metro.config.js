// Mobile is intentionally NOT an npm workspace (RN + hoisting is fragile). It consumes the shared
// packages directly from source via a custom resolver.
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const root = path.resolve(__dirname, '../..');
const config = getDefaultConfig(__dirname);
const pkgs = {
  '@simplecrm/shared': path.join(root, 'packages/shared/src/index.ts'),
  '@simplecrm/sync': path.join(root, 'packages/sync/src/index.ts'),
};
config.watchFolders = [path.join(root, 'packages')];
config.resolver.nodeModulesPaths = [path.join(__dirname, 'node_modules')];
config.resolver.resolveRequest = (ctx, name, platform) =>
  pkgs[name] ? { type: 'sourceFile', filePath: pkgs[name] } : ctx.resolveRequest(ctx, name, platform);
module.exports = config;
