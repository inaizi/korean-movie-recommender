// tests/app_recommendations.cjs
// 从 Python 集成测试调用，在 App 目录解析已安装的 TypeScript 与真实资源。
const fs = require('node:fs');
const path = require('node:path');
const ts = require(require.resolve('typescript', { paths: [process.cwd()] }));

require.extensions['.ts'] = (module, filename) => module._compile(
  ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText, filename,
);

async function main() {
  const root = process.cwd();
  const input = JSON.parse(fs.readFileSync(0, 'utf8'));
  const requests = Array.isArray(input) ? input : input.requests;
  if (input.statsPath) {
    const statsModule = require.resolve(path.join(root, 'assets/data/stats.json'));
    require(statsModule);
    require.cache[statsModule].exports = JSON.parse(fs.readFileSync(input.statsPath, 'utf8'));
  }
  const catalog = await require(path.join(root, 'src/data/catalog.ts')).loadCatalog();
  const engine = require(path.join(root, 'src/recommender/index.ts')).createEngine(catalog);
  const results = requests.map(({ ratings, lambda }) => engine.recommend({
    ratings: new Map(ratings), blocked: new Set(),
  }, { limit: 20, mmrLambda: lambda }));
  process.stdout.write(JSON.stringify(results));
}

main().catch(error => {
  process.stderr.write(`${error.stack}\n`);
  process.exitCode = 1;
});
