/** @vitest-environment node */
import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { vi } from 'vitest';
import webpack, { Chunk } from 'webpack';

import { getBaseWebpackConfig } from '../../src/getBaseWebpackConfig';
import type { ProjectConfig } from '../../src/getProjectConfig';

vi.mock('@ringcentral-integration/widgets/lib/getBaseWebpackConfig', () => ({
  getBaseWebpackConfig: () => ({}),
}));
vi.mock('../../src/getIDBPlugins', () => ({
  getIDBPlugins: () => [],
}));

const getConfig = () =>
  getBaseWebpackConfig({
    projectConfig: {
      mode: 'production',
      buildPath: os.tmpdir(),
      appConfig: {
        brandConfig: { code: 'rc', defaultLocale: 'en-US' },
      },
      mainEntries: {},
      projectConfig: {
        pages: [
          { main: 'main.js', index: 'index.html' },
          { main: 'external.js' },
        ],
      },
    } as ProjectConfig,
  });

describe('production chunk splitting', () => {
  it('keeps standalone entries excluded while including page entries', () => {
    const { splitChunks } = getConfig().optimization!;
    if (!splitChunks || typeof splitChunks.chunks !== 'function') {
      throw new Error('Expected a chunk filter');
    }
    expect(splitChunks.chunks(new Chunk('external'))).toBe(false);
    expect(splitChunks.chunks(new Chunk('main'))).toBe(true);
  });

  it('splits oversized unnamed dynamic imports', async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'chunk-size-'));
    try {
      await fs.writeFile(
        path.join(directory, 'main.js'),
        "import('./bootstrap.js');",
      );
      await fs.writeFile(
        path.join(directory, 'bootstrap.js'),
        "import { a } from './a.js'; import { b } from './b.js'; console.log(a, b);",
      );
      await Promise.all(
        ['a', 'b'].map((name) =>
          fs.writeFile(
            path.join(directory, `${name}.js`),
            `export const ${name} = '${name.repeat(5_000_000)}';`,
          ),
        ),
      );
      const stats = await new Promise<webpack.Stats>((resolve, reject) => {
        const compiler = webpack({
          mode: 'production',
          entry: { main: path.join(directory, 'main.js') },
          output: { path: path.join(directory, 'dist') },
          optimization: {
            ...getConfig().optimization,
            minimize: false,
            concatenateModules: false,
          },
        });
        compiler.run((error, result) => {
          compiler.close((closeError) => {
            if (error || closeError) reject(error || closeError);
            else if (!result || result.hasErrors()) {
              reject(new Error(result?.toString() ?? 'Missing build stats'));
            } else resolve(result);
          });
        });
      });
      const assets = Object.values(stats.compilation.assets);
      expect(assets.length).toBeGreaterThan(2);
      expect(assets.every((asset) => asset.size() < 9_000_000)).toBe(true);
    } finally {
      await fs.remove(directory);
    }
  });
});
