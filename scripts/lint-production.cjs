const path = require('node:path');
const { ESLint } = require('eslint');
const ts = require('typescript');

async function lintProduction() {
  const root = path.join(__dirname, '..');
  const { config, error } = ts.readConfigFile(
    path.join(root, 'tsconfig.build.json'),
    ts.sys.readFile
  );
  if (error)
    throw new Error(ts.flattenDiagnosticMessageText(error.messageText, '\n'));

  const { fileNames, options } = ts.parseJsonConfigFileContent(
    config,
    ts.sys,
    root
  );
  const files = ts
    .createProgram(fileNames, options)
    .getSourceFiles()
    .map(({ fileName }) =>
      path.relative(root, fileName).split(path.sep).join('/')
    )
    .filter((file) => file.startsWith('src/') && /\.[cm]?[jt]sx?$/.test(file));
  if (!files.length) throw new Error('No production source files found.');

  const linter = new ESLint({ cwd: root });
  const results = await linter.lintFiles(files);
  const formatter = await linter.loadFormatter('stylish');
  const summary = formatter.format(results);
  if (summary) process.stdout.write(summary);
  console.log(`Production ESLint checked ${results.length} files.`);
  if (results.some(({ errorCount }) => errorCount)) process.exitCode = 1;
}

lintProduction().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
