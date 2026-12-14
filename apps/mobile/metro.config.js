// Metro config: the app imports the web app's shared types and constants from
// ../../src/shared (one source of truth for API shapes), so Metro must watch
// that folder and resolve its imports (zod) from this app's node_modules.
const { getDefaultConfig } = require("expo/metro-config");
const path = require("path");

const projectRoot = __dirname;
const repoRoot = path.resolve(projectRoot, "../..");

const config = getDefaultConfig(projectRoot);
config.watchFolders = [path.join(repoRoot, "src/shared")];
config.resolver.nodeModulesPaths = [path.join(projectRoot, "node_modules")];

module.exports = config;
