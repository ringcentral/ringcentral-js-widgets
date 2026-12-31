const { createHash } = require('crypto');
const path = require('path');
const fs = require('fs-extra');
const execa = require('execa');
const { parse, stringify } = require('flatted');
const { findReport, readReport } = require('./vitestFailureReport');

const historyDirectory = (currentDir) =>
  path.join(currentDir, '.vitest/ci-run');
const attemptDirectory = (currentDir, attempt) =>
  path.join(historyDirectory(currentDir), `attempt-${attempt}`);
const checksum = (filename) =>
  createHash('sha256').update(fs.readFileSync(filename)).digest('hex');

function contains(directory, filename) {
  const relative = path.relative(directory, filename);
  return (
    relative === '' ||
    (!path.isAbsolute(relative) &&
      relative !== '..' &&
      !relative.startsWith(`..${path.sep}`))
  );
}

/** Keep coverage output separate from attempt state and the package's source. */
function isolateCoverageArgs({ currentDir, args, attempt }) {
  const filtered = [];
  let directory = 'coverage';
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--coverage.reportsDirectory') {
      directory = args[++index];
      if (!directory || directory.startsWith('--'))
        throw new Error('--coverage.reportsDirectory requires a value.');
    } else if (arg.startsWith('--coverage.reportsDirectory=')) {
      directory = arg.slice('--coverage.reportsDirectory='.length);
      if (!directory)
        throw new Error('--coverage.reportsDirectory requires a value.');
    } else {
      filtered.push(arg);
    }
  }
  const finalDirectory = path.resolve(currentDir, directory);
  const history = historyDirectory(currentDir);
  if (
    contains(finalDirectory, currentDir) ||
    contains(finalDirectory, history) ||
    contains(history, finalDirectory)
  ) {
    throw new Error(
      'Coverage output must not contain the package or CI attempt state.',
    );
  }
  return {
    args: [
      ...filtered,
      `--coverage.reportsDirectory=${path.join(attemptDirectory(currentDir, attempt), 'coverage')}`,
      '--coverage.reportOnFailure',
    ],
    finalDirectory,
  };
}

/** Keep the last execution of each project/file while retaining all coverage. */
function selectLatestBlobFiles(blobs) {
  const owners = new Map();
  const key = (file) => JSON.stringify([file.projectName || '', file.filepath]);
  blobs.forEach((blob, index) =>
    blob[1].forEach((file) => owners.set(key(file), index)),
  );
  return blobs.map((blob, index) => {
    const selected = [...blob];
    selected[1] = blob[1].filter((file) => owners.get(key(file)) === index);
    return selected;
  });
}

function createCiArtifactRun({ currentDir, state, args, env }) {
  const directory = attemptDirectory(currentDir, state.attempt);
  fs.ensureDirSync(directory);
  const coverage = isolateCoverageArgs({
    currentDir,
    args,
    attempt: state.attempt,
  });
  return {
    directory,
    finalCoverageDirectory: coverage.finalDirectory,
    args: coverage.args,
    env: {
      ...env,
      RUN_TEST_REPORT_DIR: directory,
      RUN_TEST_BLOB_FILE: path.join(directory, 'blob.json'),
    },
  };
}

function publishAttempt({
  currentDir,
  directory,
  reportFile,
  coverageDirectory,
}) {
  fs.copySync(
    path.join(directory, reportFile),
    path.join(currentDir, reportFile),
  );
  for (const reportDirectory of ['html-report', 'junit-report']) {
    const source = path.join(directory, reportDirectory);
    if (!fs.existsSync(source))
      throw new Error(`Missing CI artifact directory: ${source}`);
    fs.copySync(source, path.join(currentDir, reportDirectory));
  }
  const source = path.join(directory, 'coverage');
  if (fs.existsSync(source)) {
    fs.emptyDirSync(coverageDirectory);
    fs.copySync(source, coverageDirectory);
    return coverageDirectory;
  }
  return null;
}

function completeCiArtifacts({ currentDir, state, run, runnerArgs, exitCode }) {
  const reportFile = findReport(run.directory);
  readReport(path.join(run.directory, reportFile));
  const hashes = [...state.blobHashes];
  const blobs = [];
  for (let attempt = 1; attempt <= state.attempt; attempt += 1) {
    const filename = path.join(
      attemptDirectory(currentDir, attempt),
      'blob.json',
    );
    if (!fs.existsSync(filename))
      throw new Error(
        `Missing CI blob report: ${filename}. Use the shared CI reporters.`,
      );
    const actualHash = checksum(filename);
    if (attempt < state.attempt && hashes[attempt - 1] !== actualHash)
      throw new Error(`The previous CI blob report is modified: ${filename}`);
    hashes[attempt - 1] = actualHash;
    const blob = parse(fs.readFileSync(filename, 'utf8'));
    if (
      blob[0] !== require('vitest/package.json').version ||
      !Array.isArray(blob[1]) ||
      !Array.isArray(blob[2]) ||
      !blob[5]
    ) {
      throw new Error(
        `Invalid or incompatible Vitest blob report: ${filename}`,
      );
    }
    blobs.push(blob);
  }

  let coverageDirectory;
  if (state.attempt === 1) {
    coverageDirectory = publishAttempt({
      currentDir,
      directory: run.directory,
      reportFile,
      coverageDirectory: run.finalCoverageDirectory,
    });
  } else {
    const directory = path.join(historyDirectory(currentDir), 'merged-blobs');
    fs.emptyDirSync(directory);
    selectLatestBlobFiles(blobs).forEach((blob, index) =>
      fs.writeFileSync(
        path.join(directory, `${index + 1}.json`),
        stringify(blob),
      ),
    );
    // Replay reports only: no test, setup, type-check, or IDB build runs here.
    const { RUN_TEST_REPORT_DIR, RUN_TEST_BLOB_FILE, ...env } = run.env;
    const result = execa.sync(
      'yarn',
      [
        ...runnerArgs,
        '--coverage.reportOnFailure',
        `--merge-reports=${directory}`,
      ],
      {
        cwd: currentDir,
        env,
        extendEnv: false,
        stdio: 'inherit',
        reject: false,
      },
    );
    const mergeExitCode = Number.isInteger(result.exitCode)
      ? result.exitCode
      : 1;
    exitCode = exitCode || mergeExitCode;
    coverageDirectory = blobs.some((blob) => blob[3])
      ? run.finalCoverageDirectory
      : null;
  }
  const finalReportFile = findReport(currentDir);
  const finalReport = readReport(path.join(currentDir, finalReportFile));
  if (!finalReport.success && exitCode === 0) exitCode = 1;
  return {
    state: { ...state, blobHashes: hashes, coverageDirectory },
    exitCode,
  };
}

exports.createCiArtifactRun = createCiArtifactRun;
exports.completeCiArtifacts = completeCiArtifacts;
exports.isolateCoverageArgs = isolateCoverageArgs;
exports.selectLatestBlobFiles = selectLatestBlobFiles;
