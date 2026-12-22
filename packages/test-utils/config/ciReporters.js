const path = require('path');

const isCI = () =>
  process.argv.includes('--ci') || process.env.VITEST_CI === '1';

function getReporters(reporterPrefix = '') {
  const outputRoot = process.env.RUN_TEST_REPORT_DIR || '.';
  const reporters = [
    'default',
    // parity with jest-html-reporters: per-package html report
    [
      path.resolve(__dirname, 'htmlReporter.mjs'),
      {
        outputDir: path.join(outputRoot, 'html-report'),
        singleFile: true,
        filename: `${reporterPrefix}jest-report.html`,
        jsonReportFile: isCI()
          ? path.join(outputRoot, `${reporterPrefix}jest-result.json`)
          : undefined,
      },
    ],
  ];

  // 'jest-junit'-like junit xml for CI status statistics only
  if (isCI()) {
    reporters.push([
      'junit',
      {
        suiteName: 'vitest tests',
        outputFile: path.join(
          outputRoot,
          'junit-report',
          `${reporterPrefix}junit.xml`,
        ),
        classnameTemplate: ({ filename }) =>
          filename.match(/RCI-\d+/)?.[0] || filename,
      },
    ]);
    // json result file, parity with jest `--json --outputFile=jest-result.json`
    reporters.push([
      'json',
      {
        outputFile: path.join(outputRoot, `${reporterPrefix}jest-result.json`),
      },
    ]);
  }

  if (isCI() && process.env.RUN_TEST_BLOB_FILE) {
    reporters.push(['blob', { outputFile: process.env.RUN_TEST_BLOB_FILE }]);
  }
  return reporters;
}

/** Preserve standalone local defaults while emitting the shared CI artifacts. */
function getCIReporters(reporterPrefix = '') {
  return isCI() ? getReporters(reporterPrefix) : undefined;
}

exports.getReporters = getReporters;
exports.getCIReporters = getCIReporters;
