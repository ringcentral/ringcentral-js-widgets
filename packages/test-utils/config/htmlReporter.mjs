import HTMLReporter from '@vitest/ui/reporter';
import JestHtmlReporter from 'jest-html-reporters';
import { copyFile, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

function toJestHtmlResults(report) {
  const testResults = report.testResults.map((file) => {
    const tests = file.assertionResults.map((test) => ({
      ...test,
      status: test.status === 'skipped' ? 'pending' : test.status,
    }));
    const count = (status) => tests.filter((test) => test.status === status).length;
    return {
      numFailingTests: count('failed'),
      numPassingTests: count('passed'),
      numPendingTests: count('pending'),
      numTodoTests: count('todo'),
      perfStats: {
        start: file.startTime,
        end: file.endTime,
        runtime: file.endTime - file.startTime,
        slow: false,
      },
      testFilePath: file.name,
      failureMessage: file.message || tests.flatMap((test) => test.failureMessages).join('\n'),
      skipped: tests.length > 0 && tests.every((test) => ['pending', 'todo'].includes(test.status)),
      testResults: tests,
    };
  });
  return {
    ...report,
    numTotalTestSuites: testResults.length,
    numFailedTestSuites: report.testResults.filter((file) => file.status === 'failed').length,
    numPendingTestSuites: testResults.filter((file) => file.skipped).length,
    numPassedTestSuites: testResults.filter((file) => !file.skipped && !file.failureMessage && !file.numFailingTests).length,
    testResults,
  };
}

/** Keep native Vitest HTML and the existing Jenkins shard-report contract. */
export default class HtmlReporter extends HTMLReporter {
  constructor({ filename = 'jest-report.html', jsonReportFile, ...options } = {}) {
    super(options);
    this.filename = filename;
    this.jsonReportFile = jsonReportFile;
  }

  async onInit(ctx) {
    await super.onInit(ctx);
    if (!this.jsonReportFile) return;
    // The JSON reporter and native HTML finish before close. Read the final
    // results here so parallel reporter hooks cannot publish an old attempt.
    ctx.onClose(async () => {
      const reportFile = path.resolve(ctx.config.root, this.jsonReportFile);
      const report = JSON.parse(await readFile(reportFile, 'utf8'));
      report.numRuntimeErrorTestSuites = report.testResults.filter(
        (file) => file.status === 'failed' && file.message,
      ).length;
      await writeFile(reportFile, JSON.stringify(report));
      const legacy = new JestHtmlReporter(
        { rootDir: ctx.config.root, nonFlagArgs: [] },
        { publicPath: this.reporterDir, filename: this.filename, openReport: false },
      );
      await legacy.onRunComplete(new Set(), toJestHtmlResults(report));
    });
  }

  async onTestRunEnd(...args) {
    await super.onTestRunEnd(...args);
    await copyFile(
      path.join(this.reporterDir, 'index.html'),
      path.join(this.reporterDir, this.filename),
    );
  }
}
