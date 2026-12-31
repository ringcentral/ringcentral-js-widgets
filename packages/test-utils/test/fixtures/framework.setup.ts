if (globalThis.setupPhases.join() !== 'environment') {
  throw new Error('Framework setup ran before environment setup completed');
}
globalThis.setupPhases.push('framework');
