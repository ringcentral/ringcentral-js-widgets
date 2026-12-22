async function main() {
  const { execSync } = require('child_process');
  const changedFiles = execSync(
    'git ls-files --modified --others --exclude-standard',
  )
    .toString()
    .trim()
    .split('\n')
    .filter(
      (file) => file && /\.(js|jsx|ts|tsx|json|css|scss|md|html)$/.test(file),
    );

  if (changedFiles.length === 0) {
    console.log('No modified files to format.');
    return;
  }

  console.log(`Formatting ${changedFiles.length} files...`);
  const { formatPaths } = await import('./oxfmt-api.mjs');
  await formatPaths(changedFiles, { write: true });
  console.log('Formatting complete!');
}

main().catch((error) => {
  console.error('Error formatting files:', error.message);
  process.exit(error.exitCode || 1);
});
