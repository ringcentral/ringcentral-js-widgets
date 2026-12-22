#!/usr/bin/env node
const path = require('path');
const fs = require('fs-extra');
const execa = require('execa');
const {
  exitWithChildResult,
  getChildExitCode,
} = require('./exitWithChildResult');
const { runWithPreviewServer } = require('./vitestPreviewServer');
const { listVitestTests } = require('./listVitestTests');
const { writeTscFailToReport } = require('./writeTscFailToReport');
const {
  beginCiRun,
  finishCiRun,
  readFailures,
  acquireCiRunLock,
} = require('./vitestFailureReport');
const {
  createCiArtifactRun,
  completeCiArtifacts,
} = require('./vitestCiArtifacts');

const isTestScopeArg = (arg) =>
  arg === '--test-scope' || arg.startsWith('--test-scope=');
const launcherArgs = process.argv.slice(2);
const scopeArgs = launcherArgs.filter(isTestScopeArg);
const testScope = scopeArgs[0]?.slice('--test-scope='.length);
const args = launcherArgs.filter((arg) => !isTestScopeArg(arg));
const __CI__ = args.includes('--ci');
const onlyFailures = args.includes('--only-failures');
const retryFileArgs = args.filter((arg) => arg.startsWith('--retry-file='));
const retryFile = retryFileArgs[0]?.slice('--retry-file='.length);
const listTests = args.includes('--listTests');
const currentDir = process.cwd();
const rootDir = path.resolve(__dirname, '../../../');
const isPreviewMode =
  process.env.L10N_CAPTURE === '1' ||
  process.env.PREVIEW === 'true' ||
  process.env.DEBUG?.split(',').includes('preview');
const {
  testPaths = ['.'],
  testMaxWorkers,
  scripts,
  name,
} = fs.readJsonSync('package.json');

const VITEST_CONFIG_FILES = [
  'vitest.config.ts',
  'vitest.config.mts',
  'vitest.config.js',
  'vitest.config.mjs',
  'vitest.config.cjs',
];
const isVitest = VITEST_CONFIG_FILES.some((configFile) =>
  fs.existsSync(path.resolve(currentDir, configFile)),
);

if (
  scopeArgs.length > 1 ||
  (scopeArgs.length && !['ut', 'it'].includes(testScope))
) {
  console.error(
    'Specify one test scope with --test-scope=ut or --test-scope=it.',
  );
  process.exit(1);
}
if (testScope && !isVitest) {
  console.error('--test-scope requires a workspace Vitest configuration.');
  process.exit(1);
}

const projectPaths = isVitest
  ? // vitest positional filters: drop root-only paths and entries that are
    // not existing directories (e.g. legacy jest project config files)
    testPaths.filter(
      (testPath) =>
        testPath !== '.' &&
        testPath !== './' &&
        fs.existsSync(path.resolve(currentDir, testPath)) &&
        fs.statSync(path.resolve(currentDir, testPath)).isDirectory(),
    )
  : testPaths
      .map((testPath) =>
        path.relative(rootDir, path.resolve(currentDir, testPath)),
      )
      .join(' ');
const vitestPositionalFilters = isVitest ? projectPaths.filter(Boolean) : [];

// * the coverage will be generated only inside the current run script dir.
// * so must switch to root for get correct coverage data.
if (!isVitest) {
  process.chdir(rootDir);
}

const outputResult = __CI__
  ? `--json --outputFile=${currentDir}/jest-result.json`
  : '';
const passWithNoTests =
  __CI__ && args.some((arg) => arg.startsWith('--shard'))
    ? '--passWithNoTests'
    : '';

const stripMaxWorkersArgs = (argv) => {
  const result = [];

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === '--maxWorkers') {
      index += 1;
      continue;
    }

    if (arg.startsWith('--maxWorkers=')) {
      continue;
    }

    result.push(arg);
  }

  return result;
};

const rawArgv = isVitest
  ? []
  : (args.includes('--projects')
      ? args
      : args.concat(['--projects', projectPaths])
    ).concat([outputResult, passWithNoTests]);
const argv = (__CI__ && testMaxWorkers ? stripMaxWorkersArgs(rawArgv) : rawArgv)
  .filter(Boolean)
  .join(' ');

const getJestEnv = (extraEnv = {}) => {
  const debugValues = new Set(
    `${process.env.DEBUG || ''},${extraEnv.DEBUG || ''}`
      .split(',')
      .filter(Boolean),
  );
  if (isPreviewMode) {
    debugValues.add('preview');
  }
  const DEBUG = Array.from(debugValues).join(',');
  return {
    ...process.env,
    ...extraEnv,
    ...(isVitest && isPreviewMode ? { PREVIEW: 'true' } : {}),
    ...(DEBUG ? { DEBUG } : {}),
  };
};

// Yarn workspace runs from the package even when a caller supplies repo-relative files.
const normalizeWorkspaceFileFilter = (arg, workspacePrefix) => {
  if (!arg.startsWith(workspacePrefix)) return arg;

  const workspacePath = arg.slice(workspacePrefix.length);
  return fs
    .statSync(path.resolve(currentDir, workspacePath), {
      throwIfNoEntry: false,
    })
    ?.isFile()
    ? workspacePath
    : arg;
};

const runVitest = async () => {
  if (testScope && !__CI__ && (onlyFailures || retryFileArgs.length)) {
    throw new Error(
      'Scoped failure reruns require --ci and a completed CI run.',
    );
  }
  const workspaceRelativePath = path.relative(rootDir, currentDir);
  const workspacePrefix = `${workspaceRelativePath.split(path.sep).join('/')}/`;
  const hasWorkspacePrefix =
    workspaceRelativePath !== '' &&
    !workspaceRelativePath.startsWith(`..${path.sep}`) &&
    workspaceRelativePath !== '..' &&
    !path.isAbsolute(workspaceRelativePath);
  const firstOptionIndex = args.findIndex((arg) => arg.startsWith('-'));
  const vitestArgs = [];
  const exactFileFilters = [];
  let watch = false;
  let serial = false;
  let pool = 'threads';
  let ignoredMemoryLimit;

  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '--pool') pool = args[index + 1];
    if (args[index].startsWith('--pool='))
      pool = args[index].slice('--pool='.length);
  }

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg.startsWith('--retry-file=')) continue;
    if (/^--workerIdleMemoryLimit(=|$)/.test(arg)) {
      const value = arg.includes('=')
        ? arg.slice('--workerIdleMemoryLimit='.length)
        : args[++index];
      if (!value || value.startsWith('-')) {
        throw new Error('--workerIdleMemoryLimit requires a value.');
      }
      if (pool === 'vmThreads' || pool === 'vmForks') {
        vitestArgs.push(`--vmMemoryLimit=${value}`);
      } else {
        ignoredMemoryLimit = value;
      }
      continue;
    }
    if (
      arg === '--ci' ||
      arg === '--only-failures' ||
      arg === '--listTests' ||
      arg === '--'
    ) {
      continue;
    }
    if (arg === '--runInBand') {
      serial = true;
      continue;
    }
    if (arg === '--watch' || arg === '--watchAll') {
      watch = true;
      continue;
    }
    if (arg === '--updateSnapshot') {
      vitestArgs.push('--update');
      continue;
    }
    if (arg === '--runTestsByPath') {
      const firstPathIndex = index + 1;
      while (args[index + 1] && !args[index + 1].startsWith('-')) {
        const file = args[++index];
        const workspaceFile = hasWorkspacePrefix
          ? normalizeWorkspaceFileFilter(file, workspacePrefix)
          : file;
        const absoluteFile = path.resolve(currentDir, workspaceFile);
        const relativeFile = path.relative(currentDir, absoluteFile);
        if (
          relativeFile === '..' ||
          relativeFile.startsWith(`..${path.sep}`) ||
          path.isAbsolute(relativeFile) ||
          !fs.statSync(absoluteFile, { throwIfNoEntry: false })?.isFile()
        ) {
          throw new Error(
            `--runTestsByPath requires an existing workspace file: ${file}`,
          );
        }
        exactFileFilters.push(absoluteFile);
      }
      if (index < firstPathIndex) {
        throw new Error(
          '--runTestsByPath requires at least one workspace file.',
        );
      }
      continue;
    }
    if (
      /^--(testMatch|testPathPatterns?|projects|runTestsByPath)(=|$)/.test(arg)
    ) {
      throw new Error(
        `${arg} is a Jest selector. Use Vitest file filters, --project, or --config.`,
      );
    }
    if (arg === '--json') {
      if (!listTests) vitestArgs.push('--reporter=default', '--reporter=json');
      continue;
    }
    const filter =
      hasWorkspacePrefix &&
      (firstOptionIndex === -1 || index < firstOptionIndex)
        ? normalizeWorkspaceFileFilter(arg, workspacePrefix)
        : arg;
    vitestArgs.push(
      filter
        .replace(/^--coverageDirectory(?==|$)/, '--coverage.reportsDirectory')
        .replace(/^--collectCoverageFrom(?==|$)/, '--coverage.include'),
    );
  }

  if (testScope === 'ut') {
    vitestArgs.push('--exclude=test/**');
  } else if (testScope === 'it') {
    // Exclude other root directories, including siblings that start with "test",
    // and root-level test files. Vitest adds these to existing config excludes.
    vitestArgs.push(
      '--exclude=!(test)/**',
      '--exclude=test?*/**',
      '--exclude=*.*',
    );
  }

  if (ignoredMemoryLimit) {
    console.warn(
      `[run-test] --workerIdleMemoryLimit=${ignoredMemoryLimit} is not applied without an explicit VM pool. ` +
        'Keep CI concurrency within the package testMaxWorkers and agent memory budget; ' +
        'use --vmMemoryLimit with a separately verified VM pool for worker recycling.',
    );
  }

  const positionalFilters = exactFileFilters.length
    ? exactFileFilters
    : vitestPositionalFilters;
  if (exactFileFilters.length && (onlyFailures || retryFileArgs.length > 0)) {
    throw new Error('--runTestsByPath cannot be combined with failure reruns.');
  }

  if (listTests) {
    if (watch || onlyFailures || retryFileArgs.length > 0) {
      throw new Error(
        '--listTests cannot be combined with watch or failure reruns.',
      );
    }
    await listVitestTests({
      args: [...vitestArgs, ...positionalFilters],
      currentDir,
      env: getJestEnv({ EXEC_ROOT_DIR: currentDir }),
      json: args.includes('--json'),
    });
    return;
  }

  let filters = positionalFilters;
  let previousState;
  if (retryFileArgs.length > 0) {
    if (
      retryFileArgs.length !== 1 ||
      !retryFile ||
      !__CI__ ||
      onlyFailures ||
      watch
    ) {
      throw new Error('--retry-file requires one file in a CI rerun.');
    }
  }
  if (onlyFailures || retryFile) {
    const failures = readFailures({
      currentDir,
      ci: __CI__,
      retryFiles: retryFile ? [retryFile] : [],
    });
    filters = failures.files;
    previousState = failures.state;
    if (filters.length === 0) {
      console.log('No failed Vitest files to rerun.');
      return;
    }
  }

  const workerArgs = [];
  if (serial) {
    workerArgs.push('--no-file-parallelism', '--maxWorkers=1');
  } else if (__CI__) {
    workerArgs.push(`--maxWorkers=${testMaxWorkers || 4}`);
  }
  const allowEmptyScope =
    testScope &&
    !vitestArgs.some((arg) => /^--(?:no-)?passWithNoTests(?:=|$)/.test(arg));
  const runnerArgs = [
    'vitest',
    ...(watch ? ['--watch'] : ['run']),
    ...(workerArgs.length > 0 ? stripMaxWorkersArgs(vitestArgs) : vitestArgs),
    ...workerArgs,
    ...filters,
    ...(passWithNoTests || allowEmptyScope ? ['--passWithNoTests'] : []),
  ];
  const execute = (commandArgs, env) => {
    const run = (options = {}) =>
      execa('yarn', commandArgs, {
        cwd: currentDir,
        stdio: 'inherit',
        reject: false,
        env,
        ...options,
      });
    return isPreviewMode
      ? runWithPreviewServer({ cwd: currentDir, env, run })
      : run();
  };

  if (__CI__) {
    const release = acquireCiRunLock(currentDir);
    try {
      if (watch)
        throw new Error('CI tests must run once; remove the watch option.');
      const state = beginCiRun({ currentDir, previousState });
      // in CI will also check tsc if there have tsc-check script
      // Skip type checks when rerunning a previously reported file.
      if (
        !onlyFailures &&
        !retryFile &&
        process.env.SKIP_TSC_CHECK !== 'true' &&
        scripts?.['tsc-check']
      ) {
        try {
          // eslint-disable-next-line no-console
          console.log('🧪 tsc-check starting...');
          execa.commandSync('yarn tsc-check', {
            cwd: currentDir,
          });
        } catch (error) {
          writeTscFailToReport({
            name,
            currentDir,
            error,
          });

          throw error;
        }
      }

      const run = createCiArtifactRun({
        currentDir,
        state,
        args: runnerArgs,
        env: {
          ...getJestEnv({
            // when be ci, also use debug mode to should debug log
            DEBUG: 'log',
            DEBUG_HIDE_DATE: 'true',
          }),
          VITEST_CI: '1',
          CI: 'true',
        },
      });
      const result = await execute(run.args, run.env);
      const completed = completeCiArtifacts({
        currentDir,
        state,
        run,
        runnerArgs,
        exitCode: Number.isInteger(result.exitCode) ? result.exitCode : 1,
      });
      finishCiRun({ currentDir, ...completed });
      process.exitCode = completed.exitCode;
    } finally {
      release();
    }
  } else {
    const result = await execute(runnerArgs, {
      ...getJestEnv({
        EXEC_ROOT_DIR: currentDir,
      }),
      ...(process.env.VITEST_CI ? { VITEST_CI: process.env.VITEST_CI } : {}),
    });
    process.exitCode = Number.isInteger(result.exitCode) ? result.exitCode : 1;
  }
};

if (isVitest) {
  runVitest().catch((error) => {
    console.error(error.message);
    process.exitCode = getChildExitCode(error);
  });
} else {
  if (isPreviewMode) {
    exitWithChildResult(
      execa.command(`yarn jest-preview`, {
        stdio: 'inherit',
      }),
    );
  }
  const workerArgv = __CI__ ? ` --maxWorkers=${testMaxWorkers || 4}` : '';
  const command = `yarn jest ${workerArgv} ${argv}`;

  // in ci use sync run for get error
  if (__CI__) {
    // in CI will also check tsc if there have tsc-check script
    // also when --only-failures, not run tsc-check anymore
    if (
      !onlyFailures &&
      process.env.SKIP_TSC_CHECK !== 'true' &&
      scripts?.['tsc-check']
    ) {
      try {
        // eslint-disable-next-line no-console
        console.log('🧪 tsc-check starting...');
        execa.commandSync('yarn tsc-check', {
          cwd: currentDir,
        });
      } catch (error) {
        // write error to html-report jest-report.html for we can view error at CI

        writeTscFailToReport({
          name,
          currentDir,
          error,
        });

        throw error;
      }
    }

    execa.commandSync(command, {
      stdio: 'inherit',
      env: getJestEnv({
        // when be ci, also use debug mode to should debug log
        DEBUG: 'log',
        DEBUG_HIDE_DATE: 'true',
      }),
    });
  } else {
    exitWithChildResult(
      execa.command(command, {
        stdio: 'inherit',
        env: getJestEnv({
          EXEC_ROOT_DIR: currentDir,
        }),
      }),
    );
  }
}
