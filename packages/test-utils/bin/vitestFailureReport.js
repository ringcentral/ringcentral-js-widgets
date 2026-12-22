const { createHash, randomUUID } = require('crypto');
const path = require('path');
const fs = require('fs-extra');

const reportNames = ['jest-result.json', 'legacy-jest-result.json'];
const statePath = (currentDir) => path.join(currentDir, '.vitest/ci-run.json');
const hash = (content) => createHash('sha256').update(content).digest('hex');

/** Canonical CI reports require an isolated workspace for parallel runs. */
function acquireCiRunLock(currentDir) {
  const filename = path.join(currentDir, '.vitest/ci-run.lock');
  const owner = randomUUID();
  fs.ensureDirSync(path.dirname(filename));
  const write = () =>
    fs.writeJsonSync(filename, { pid: process.pid, owner }, { flag: 'wx' });
  try {
    write();
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const lock = fs.readJsonSync(filename);
    let alive = true;
    if (Number.isInteger(lock.pid) && lock.pid > 0) {
      try {
        process.kill(lock.pid, 0);
      } catch (error) {
        alive = error.code !== 'ESRCH';
      }
    }
    if (alive)
      throw new Error(
        'Another CI test run owns this package workspace. Use isolated workspaces for parallel shards.',
      );
    fs.removeSync(filename);
    write();
  }
  return () => {
    if (fs.existsSync(filename) && fs.readJsonSync(filename).owner === owner)
      fs.removeSync(filename);
  };
}

function buildIdentity(env = process.env) {
  return JSON.stringify(
    [
      'RUN_TEST_BUILD_ID',
      'BUILD_TAG',
      'JOB_NAME',
      'BUILD_NUMBER',
      'CI_PIPELINE_ID',
      'CI_JOB_ID',
      'GITHUB_RUN_ID',
      'GITHUB_RUN_ATTEMPT',
      'GIT_COMMIT',
      'CI_COMMIT_SHA',
    ]
      .filter((key) => env[key])
      .map((key) => [key, env[key]]),
  );
}

function validateReport(report, filename) {
  if (
    typeof report?.success !== 'boolean' ||
    !Array.isArray(report.testResults) ||
    report.testResults.some(
      (file) =>
        !file ||
        typeof file.name !== 'string' ||
        !file.name ||
        !['passed', 'failed'].includes(file.status),
    )
  ) {
    throw new Error(`Invalid Vitest result report: ${filename}`);
  }
  return report;
}

function readReport(filename) {
  try {
    return validateReport(fs.readJsonSync(filename), filename);
  } catch (error) {
    throw new Error(`Cannot read a valid Vitest result report: ${filename}`, {
      cause: error,
    });
  }
}

function findReport(currentDir) {
  const reports = reportNames.filter((filename) =>
    fs.existsSync(path.join(currentDir, filename)),
  );
  if (reports.length !== 1) {
    throw new Error(
      'Expected one completed CI result report (jest-result.json or legacy-jest-result.json).',
    );
  }
  return reports[0];
}

/** Invalidate old results before type checks, builds, or runner startup can fail. */
function beginCiRun({ currentDir, previousState }) {
  const state = {
    version: 1,
    identity: buildIdentity(),
    runId: previousState?.runId || randomUUID(),
    attempt: previousState ? previousState.attempt + 1 : 1,
    blobHashes: previousState?.blobHashes || [],
    status: 'running',
  };
  fs.ensureDirSync(path.dirname(statePath(currentDir)));
  fs.writeJsonSync(statePath(currentDir), state);
  if (!previousState) fs.removeSync(path.join(currentDir, '.vitest/ci-run'));
  reportNames.forEach((filename) =>
    fs.removeSync(path.join(currentDir, filename)),
  );
  for (const directory of ['html-report', 'junit-report']) {
    fs.removeSync(path.join(currentDir, directory));
  }
  return state;
}

function finishCiRun({ currentDir, state, exitCode }) {
  const reportFile = findReport(currentDir);
  const filename = path.join(currentDir, reportFile);
  const report = readReport(filename);
  fs.writeJsonSync(statePath(currentDir), {
    ...state,
    status: 'complete',
    exitCode,
    reportFile,
    reportHash: hash(fs.readFileSync(filename)),
  });
  return report;
}

function readFailures({ currentDir, ci, retryFiles = [] }) {
  let state;
  let reportFile;
  if (ci) {
    try {
      state = fs.readJsonSync(statePath(currentDir));
    } catch (error) {
      throw new Error(
        'Failure reruns require a completed CI run in this package.',
        { cause: error },
      );
    }
    if (
      state.version !== 1 ||
      state.status !== 'complete' ||
      !reportNames.includes(state.reportFile)
    ) {
      throw new Error(
        'Failure reruns require a completed CI run in this package.',
      );
    }
    if (state.identity !== buildIdentity()) {
      throw new Error(
        'The previous result belongs to a different CI build. Run the initial tests first.',
      );
    }
    reportFile = state.reportFile;
    for (const [index, expectedHash] of (state.blobHashes || []).entries()) {
      const blob = path.join(
        currentDir,
        '.vitest/ci-run',
        `attempt-${index + 1}`,
        'blob.json',
      );
      if (
        !fs.existsSync(blob) ||
        hash(fs.readFileSync(blob)) !== expectedHash
      ) {
        throw new Error(
          'The previous CI blob report is missing or modified. Run the initial tests first.',
        );
      }
    }
    const filename = path.join(currentDir, reportFile);
    if (
      !fs.existsSync(filename) ||
      hash(fs.readFileSync(filename)) !== state.reportHash
    ) {
      throw new Error(
        'The previous CI result is missing or modified. Run the initial tests first.',
      );
    }
  } else {
    reportFile = findReport(currentDir);
  }
  const report = readReport(path.join(currentDir, reportFile));
  if (retryFiles.length > 0 && (!ci || state.exitCode === 0)) {
    throw new Error(
      'Targeted retries require a failed CI run in this package.',
    );
  }
  const reportedFiles = new Set(
    report.testResults.map(({ name }) => path.resolve(currentDir, name)),
  );
  const files = [
    ...new Set(
      retryFiles.length > 0
        ? retryFiles.map((name) => path.resolve(currentDir, name))
        : report.testResults
            .filter(({ status }) => status === 'failed')
            .map(({ name }) => path.resolve(currentDir, name)),
    ),
  ];
  if (
    retryFiles.length > 0 &&
    files.some((filename) => !reportedFiles.has(filename))
  ) {
    throw new Error('Targeted retry file was not in the previous CI result.');
  }
  for (const filename of files) {
    if (!fs.existsSync(filename) || !fs.statSync(filename).isFile()) {
      throw new Error(`The failed test file no longer exists: ${filename}`);
    }
  }
  if (
    files.length === 0 &&
    (!report.success || (state && state.exitCode !== 0))
  ) {
    throw new Error(
      'The previous run failed without failed test files. Investigate startup, workers, coverage, or type checks.',
    );
  }
  return { files, state };
}

exports.beginCiRun = beginCiRun;
exports.finishCiRun = finishCiRun;
exports.readFailures = readFailures;
exports.findReport = findReport;
exports.readReport = readReport;
exports.acquireCiRunLock = acquireCiRunLock;
exports.buildIdentity = buildIdentity;
