// scripts/register.cjs
const fs = require('node:fs');
const ts = require('typescript');
function compile(module, filename) {
  const source = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    fileName: filename,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
      inlineSourceMap: true,
      inlineSources: true,
    },
  });
  module._compile(source.outputText, filename);
}
require.extensions['.ts'] = compile;
require.extensions['.tsx'] = compile;
