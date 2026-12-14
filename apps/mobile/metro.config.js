// Metro config. Expo detects the pnpm workspace and watches the shared package
// (packages/shared, imported as @life-optimizer/shared/*) on its own.
const { getDefaultConfig } = require("expo/metro-config");

module.exports = getDefaultConfig(__dirname);
