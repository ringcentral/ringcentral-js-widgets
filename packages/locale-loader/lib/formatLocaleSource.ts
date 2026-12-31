import { readFileSync } from 'fs';
import path from 'path';

type OxfmtFormat = (
  fileName: string,
  sourceText: string,
  options?: Record<string, unknown>,
) => Promise<{ code: string; errors?: Array<{ message?: string }> }>;

const oxfmtConfigPath = path.resolve(__dirname, '../oxfmt.config.json');
const oxfmtConfig = JSON.parse(readFileSync(oxfmtConfigPath, 'utf8')) as Record<
  string,
  unknown
>;
delete oxfmtConfig.$schema;

let formatWithOxfmt: OxfmtFormat | undefined;

// Vitest loads this through Vite; the Node runtime also supports oxfmt's ESM
// entry when the Babel CLI transform emits require() instead of import().
const defaultImportOxfmt = (specifier: string) =>
  import(/* @vite-ignore */ specifier) as Promise<{ format: OxfmtFormat }>;

let importOxfmt = defaultImportOxfmt;

/**
 * Swap the importer to exercise formatter load failures and reset its cache.
 */
export const setOxfmtImporterForTests = (
  importer?: (specifier: string) => Promise<{ format: OxfmtFormat }>,
) => {
  formatWithOxfmt = undefined;
  importOxfmt = importer ?? defaultImportOxfmt;
};

const loadOxfmtFormat = async (): Promise<OxfmtFormat> => {
  if (formatWithOxfmt) {
    return formatWithOxfmt;
  }

  const oxfmtModule = await importOxfmt('oxfmt');
  formatWithOxfmt = oxfmtModule.format;
  return formatWithOxfmt;
};

/** Locale sources may include TypeScript syntax even when the file is `.js`. */
export const toStdinFilePath = (fileName: string): string => {
  if (/\.(?:[cm]?tsx?)$/i.test(fileName)) {
    return fileName;
  }
  if (/\.jsx$/i.test(fileName)) {
    return fileName.replace(/\.jsx$/i, '.tsx');
  }
  if (/\.js$/i.test(fileName)) {
    return fileName.replace(/\.js$/i, '.ts');
  }
  return `${fileName}.ts`;
};

/** Format locale source with the in-process oxfmt API (no CLI or worker spawn). */
export default async function formatLocaleSource(
  fileName: string,
  source: string,
): Promise<string> {
  const format = await loadOxfmtFormat();
  const result = await format(toStdinFilePath(fileName), source, oxfmtConfig);
  const errors = result.errors ?? [];

  if (errors.length > 0) {
    throw new Error(
      `Failed to format ${fileName}: ${errors
        .map((error) => error.message)
        .filter((message): message is string => Boolean(message))
        .join('\n')}`,
    );
  }

  return result.code || source;
}
