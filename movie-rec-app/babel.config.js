// babel.config.js

module.exports = function configureBabel(api) {
  api.cache(true);
  const path = require('node:path');
  const expoPreset = require.resolve('babel-preset-expo', {
    paths: [path.dirname(require.resolve('expo/package.json'))],
  });
  return { presets: [expoPreset] };
};
