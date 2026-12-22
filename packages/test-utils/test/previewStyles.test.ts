import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, it } from 'vitest';

import { getPreviewStyleConfig } from '../config/getBaseVitestConfig';

const packageDirectory = dirname(dirname(fileURLToPath(import.meta.url)));
const root = join(packageDirectory, '../..');
const directories: string[] = [];

it.each(['workspace', 'project'])(
  'uses the %s Sass cache with package overrides taking precedence',
  (mode) => {
    const workspaceRoot = realpathSync(
      mkdtempSync(join(tmpdir(), 'vitest-preview-sass-cache-')),
    );
    directories.push(workspaceRoot);
    const projectRoot = join(workspaceRoot, 'app');
    const cache = 'node_modules/.cache/jest-preview';
    for (const rootDirectory of [workspaceRoot, projectRoot])
      mkdirSync(join(rootDirectory, cache), { recursive: true });
    writeFileSync(
      join(workspaceRoot, cache, 'cache-sass-load-paths.config'),
      JSON.stringify([join(workspaceRoot, 'workspace-theme')]),
    );
    if (mode === 'project')
      writeFileSync(
        join(projectRoot, cache, 'cache-sass-load-paths.config'),
        JSON.stringify([join(projectRoot, 'project-theme')]),
      );
    const { scss, sass } = getPreviewStyleConfig({
      projectRoot,
      workspaceRoot,
    }).preprocessorOptions;
    const theme =
      mode === 'project'
        ? join(projectRoot, 'project-theme')
        : join(workspaceRoot, 'workspace-theme');
    expect(scss.loadPaths).toContain(theme);
    expect(sass.loadPaths).toContain(theme);
    if (mode === 'project')
      expect(scss.loadPaths).not.toContain(
        join(workspaceRoot, 'workspace-theme'),
      );
  },
);

afterEach(() => {
  directories.splice(0).forEach((directory) => {
    rmSync(directory, { recursive: true, force: true });
  });
});

function createFixture(preview: boolean) {
  const directory = realpathSync(
    mkdtempSync(join(tmpdir(), 'vitest-preview-styles-')),
  );
  directories.push(directory);
  const project = join(directory, 'project');
  const modules = join(project, 'node_modules');
  const dependency = join(modules, 'preview-style-package');
  const tokens = join(directory, 'sass-tokens');
  const cache = join(modules, '.cache/jest-preview');
  for (const folder of [dependency, tokens, cache])
    mkdirSync(folder, { recursive: true });
  for (const name of readdirSync(join(root, 'node_modules'))) {
    if (!name.startsWith('.'))
      symlinkSync(join(root, 'node_modules', name), join(modules, name));
  }
  writeFileSync(join(project, 'package.json'), '{"private":true}');
  writeFileSync(
    join(cache, 'cache-sass-load-paths.config'),
    JSON.stringify([tokens]),
  );
  writeFileSync(join(tokens, '_palette.scss'), '$preview-color: rgb(1, 2, 3);');
  writeFileSync(
    join(dependency, 'package.json'),
    '{"name":"preview-style-package","type":"module","main":"index.js"}',
  );
  writeFileSync(
    join(dependency, 'index.js'),
    "import './theme.css'; export const owner = 'dependency-css';",
  );
  writeFileSync(
    join(dependency, 'theme.css'),
    '@font-face { font-family: preview; src: url("./preview.woff2"); } ' +
      '.dependency-preview { border-top-width: 7px; }',
  );
  writeFileSync(join(dependency, 'preview.woff2'), 'preview font bytes');
  writeFileSync(join(dependency, '_spacing.scss'), '$preview-spacing: 17px;');
  writeFileSync(
    join(directory, 'shared.css'),
    '.workspace-preview { padding-left: 9px; background-image: url("./external icon.png"); }',
  );
  writeFileSync(
    join(project, 'component.module.scss'),
    '@use "palette" as *; @use "~preview-style-package/spacing" as *; ' +
      '.label { color: $preview-color; margin-left: $preview-spacing; }',
  );
  writeFileSync(
    join(project, 'ordinary.scss'),
    '.ordinary-preview { width: 11px; background-image: url("./icon.png"); }',
  );
  writeFileSync(join(project, 'local.css'), '.local-preview { height: 13px; }');
  const image = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jkvkAAAAASUVORK5CYII=',
    'base64',
  );
  writeFileSync(join(project, 'icon.png'), image);
  writeFileSync(join(directory, 'external icon.png'), image);
  writeFileSync(
    join(project, 'vitest.config.mjs'),
    `import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { getBaseVitestConfig } = require(${JSON.stringify(join(packageDirectory, 'config/getBaseVitestConfig.js'))});
const config = getBaseVitestConfig();
export default {
  ...config,
  resolve: {
    ...config.resolve,
    noExternal: [...config.resolve.noExternal, 'preview-style-package'],
  },
  test: {
    ...config.test,
    include: ['preview.test.ts'],
    setupFiles: [],
    reporters: ['json'],
    outputFile: 'result.json',
    maxWorkers: 1,
    fsModuleCachePath: ${JSON.stringify(join(project, 'module-cache'))},
  },
};`,
  );
  writeFileSync(
    join(project, 'preview.test.ts'),
    String.raw`import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import preview from 'jest-preview';
import '../shared.css';
import { owner } from 'preview-style-package';
import styles from './component.module.scss';
import plainStyles from './ordinary.scss';
import plainCss from './local.css';
import image from './icon.png';

it('preserves stylesheet rendering and exports for the selected mode', () => {
  const css = [...document.querySelectorAll('style')].map((style) => style.textContent).join('\n');
  expect(image).toBe('test-file-stub');
  expect(owner).toBe('dependency-css');
  if (${preview}) {
    expect(styles.label).not.toBe('label');
    expect(css).toContain('.' + styles.label);
    expect(css).toContain('rgb(1, 2, 3)');
    expect(css).toContain('margin-left: 17px');
    const element = document.createElement('div');
    element.className = styles.label;
    document.body.appendChild(element);
    expect(getComputedStyle(element).color).toBe('rgb(1, 2, 3)');
    expect(getComputedStyle(element).marginLeft).toBe('17px');
    expect(css).toContain('.dependency-preview');
    expect(css).toContain('.workspace-preview');
    expect(css).toContain('.ordinary-preview');
    expect(css).toContain('data:image/png;base64,');
    expect(css).toContain('data:font/woff2;base64,');
    expect(css).not.toContain('/@fs/');
    expect(css).toContain('.local-preview');
    expect(plainStyles).toEqual({});
    expect(plainCss).toEqual({});
    preview.debug();
    const captured = readFileSync('node_modules/.cache/jest-preview/index.html', 'utf8');
    expect(captured).toContain('data:image/png;base64,' + readFileSync('../external icon.png').toString('base64'));
    expect(captured).toContain('data:font/woff2;base64,' + readFileSync('node_modules/preview-style-package/preview.woff2').toString('base64'));
    expect(captured).not.toContain('/@fs/');
  } else {
    expect(styles.label).toBe('label');
    expect(plainStyles.ordinary).toBe('ordinary');
    expect(plainCss.local).toBe('local');
    expect(css).toBe('');
  }
});`,
  );
  return project;
}

it.each(['L10N_CAPTURE', 'PREVIEW', 'normal'])(
  'runs the native shared stylesheet configuration in %s mode',
  (mode) => {
    const project = createFixture(mode !== 'normal');
    const result = spawnSync(
      process.execPath,
      [join(root, 'node_modules/vitest/vitest.mjs'), 'run'],
      {
        cwd: project,
        encoding: 'utf8',
        timeout: 60000,
        env: {
          ...process.env,
          L10N_CAPTURE: mode === 'L10N_CAPTURE' ? '1' : '',
          PREVIEW: mode === 'PREVIEW' ? 'true' : '',
        },
      },
    );
    const reportFile = join(project, 'result.json');
    if (result.status !== 0)
      throw new Error(
        result.error?.message ||
          `${result.stdout}\n${result.stderr}\n${existsSync(reportFile) ? readFileSync(reportFile, 'utf8') : ''}`,
      );
    const report = JSON.parse(readFileSync(reportFile, 'utf8'));
    expect(report.success).toBe(true);
    expect(report.numPassedTests).toBe(1);
  },
  90000,
);
