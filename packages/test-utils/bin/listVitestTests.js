const os = require('os');
const path = require('path');
const fs = require('fs-extra');
const execa = require('execa');

/** List files without executing tests, preserving the Jenkins/Jest path format. */
async function listVitestTests({ args, currentDir, env, json }) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'vitest-test-list-'));
  const output = path.join(directory, 'tests.json');

  try {
    const result = await execa(
      'yarn',
      [
        '--silent',
        'vitest',
        'list',
        '--filesOnly',
        ...args,
        `--json=${output}`,
      ],
      { cwd: currentDir, env },
    );
    // Config diagnostics must not become test paths in Jenkins' discovery input.
    if (result.stdout) process.stderr.write(`${result.stdout}\n`);
    if (result.stderr) process.stderr.write(`${result.stderr}\n`);

    const files = fs.readJsonSync(output);
    if (
      !Array.isArray(files) ||
      files.some((file) => typeof file.file !== 'string')
    ) {
      throw new Error(
        'Vitest discovery did not produce a valid test file list.',
      );
    }
    const paths = [
      ...new Set(files.map(({ file }) => path.resolve(currentDir, file))),
    ].sort();
    if (json) {
      process.stdout.write(`${JSON.stringify(paths)}\n`);
    } else if (paths.length > 0) {
      process.stdout.write(`${paths.join('\n')}\n`);
    }
  } catch (error) {
    process.stderr.write(`${error.stderr || error.message}\n`);
    throw error;
  } finally {
    fs.removeSync(directory);
  }
}

exports.listVitestTests = listVitestTests;
