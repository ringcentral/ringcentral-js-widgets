import fs from 'fs';
import yaml from 'js-yaml';
import type { OpenAPIV3 } from 'openapi-types';
import path from 'path';
import { parse } from 'ringcentral-open-api-parser';
import { pathToFileURL } from 'url';

import { generateApis } from './generateApis';
import { generateInterfaces } from './generateInterfaces';
import { generateSchemas } from './generateSchemas';

const importEsm = new Function('specifier', 'return import(specifier)') as (
  specifier: string,
) => Promise<{
  formatPaths: (
    inputPaths: string[],
    options?: { write?: boolean; cwd?: string },
  ) => Promise<unknown>;
}>;

export const generate = async (
  specFilePath: string,
  outputFolderPath: string,
) => {
  const doc: OpenAPIV3.Document = yaml.load(
    fs.readFileSync(specFilePath, 'utf8'),
  );

  const { models } = parse(doc);

  generateInterfaces(models, outputFolderPath);
  generateApis(doc.paths, outputFolderPath);
  generateSchemas(doc, outputFolderPath);

  const repoRoot = path.resolve(__dirname, '../../../');
  const { formatPaths } = await importEsm(
    pathToFileURL(path.join(repoRoot, 'scripts/oxfmt-api.mjs')).href,
  );
  await formatPaths([outputFolderPath], { write: true, cwd: repoRoot });
};
