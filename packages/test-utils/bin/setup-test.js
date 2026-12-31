#!/usr/bin/env node
const path = require('path');
const fs = require('fs-extra');
const execa = require('execa');
const { pathToFileURL } = require('url');

const { name } = fs.readJsonSync(path.resolve(__dirname, '../package.json'));
const templatePath = path.resolve(__dirname, '../template');
const currentDir = process.cwd();
const projectPath = path.resolve(currentDir, process.argv.slice(2)[0]);
process.chdir(projectPath);
const packagePath = path.resolve(process.cwd(), 'package.json');
if (!fs.existsSync(packagePath)) {
  execa.commandSync(`npm init -y`, {
    stdio: 'inherit',
  });
}
const data = fs.readJsonSync(packagePath);
data.devDependencies = data.devDependencies ?? {};
data.devDependencies[name] = '*';
data.scripts = data.scripts ?? {};
if (
  !data.scripts.test ||
  data.scripts.test === 'echo "Error: no test specified" && exit 1'
) {
  data.scripts.test = 'yarn run-test';
}
fs.writeJSONSync(packagePath, data);

(async () => {
  const { formatPaths } = await import(
    pathToFileURL(path.resolve(__dirname, '../../../scripts/oxfmt-api.mjs'))
      .href
  );
  await formatPaths([packagePath], { write: true });
  fs.copySync(templatePath, projectPath);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
