import { existsSync, readFileSync } from 'fs';
import { readdir, readFile, stat, writeFile } from 'fs/promises';
import ignoreFactory from 'ignore';
import path from 'path';
import picomatch from 'picomatch';
import { fileURLToPath } from 'url';
import { format } from 'oxfmt';

const SUPPORTED_EXTENSIONS = new Set([
  '.css',
  '.html',
  '.js',
  '.json',
  '.jsonc',
  '.jsx',
  '.less',
  '.md',
  '.mdx',
  '.scss',
  '.ts',
  '.tsx',
  '.vue',
  '.yaml',
  '.yml',
]);

const SKIP_DIRECTORIES = new Set([
  '.git',
  '.nx',
  'node_modules',
  'coverage',
  'dist',
  'build',
  'release',
  'html-report',
  'localization',
  'testData',
]);

const toPosix = (filePath) => filePath.split(path.sep).join('/');

export const loadOxfmtConfig = (cwd) => {
  const configPath = path.join(cwd, '.oxfmtrc.json');
  const raw = existsSync(configPath)
    ? JSON.parse(readFileSync(configPath, 'utf8'))
    : {};
  const config = { ...raw };
  const ignorePatterns = Array.isArray(config.ignorePatterns)
    ? config.ignorePatterns
    : [];
  delete config.$schema;
  delete config.ignorePatterns;
  const gitignorePath = path.join(cwd, '.gitignore');
  const gitignore = ignoreFactory();
  if (existsSync(gitignorePath)) {
    gitignore.add(readFileSync(gitignorePath, 'utf8'));
  }

  return {
    config,
    isIgnored: (relativePath) =>
      gitignore.ignores(relativePath) ||
      picomatch(ignorePatterns, { dot: true })(relativePath),
  };
};

const collectFiles = async (target, isIgnored, cwd, files) => {
  const relativePath = toPosix(path.relative(cwd, target));
  if (relativePath && isIgnored(relativePath)) {
    return;
  }

  const info = await stat(target);
  if (info.isFile()) {
    if (SUPPORTED_EXTENSIONS.has(path.extname(target))) {
      files.push(target);
    }
    return;
  }

  if (!info.isDirectory() || SKIP_DIRECTORIES.has(path.basename(target))) {
    return;
  }

  const entries = await readdir(target);
  for (const entry of entries) {
    if (SKIP_DIRECTORIES.has(entry)) {
      continue;
    }
    await collectFiles(path.join(target, entry), isIgnored, cwd, files);
  }
};

export const formatPaths = async (
  inputPaths,
  { write = true, cwd = process.cwd() } = {},
) => {
  const { config, isIgnored } = loadOxfmtConfig(cwd);
  const files = [];
  const targets = inputPaths.length > 0 ? inputPaths : ['.'];

  for (const input of targets) {
    await collectFiles(path.resolve(cwd, input), isIgnored, cwd, files);
  }

  let errorCount = 0;
  let written = 0;

  for (const filePath of files) {
    const source = await readFile(filePath, 'utf8');
    const result = await format(filePath, source, config);
    const errors = result.errors ?? [];

    if (errors.length > 0) {
      errorCount += 1;
      console.error(filePath);
      for (const error of errors) {
        if (error.message) {
          console.error(`  ${error.message}`);
        }
      }
      continue;
    }

    if (write && result.code !== source) {
      await writeFile(filePath, result.code);
      written += 1;
    }
  }

  if (errorCount > 0) {
    const error = new Error(
      `Error occurred when checking code style in the above files.`,
    );
    error.exitCode = 2;
    throw error;
  }

  return { files: files.length, written };
};

const parseArgs = (argv) => {
  let write = true;
  const paths = [];

  for (const arg of argv) {
    if (arg === '--write') {
      write = true;
      continue;
    }
    if (arg === '--check') {
      write = false;
      continue;
    }
    if (arg.startsWith('-')) {
      continue;
    }
    paths.push(arg);
  }

  return { paths, write };
};

const isMain =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const { paths, write } = parseArgs(process.argv.slice(2));
  formatPaths(paths, { write }).catch((error) => {
    console.error(error.message);
    process.exit(error.exitCode || 1);
  });
}
