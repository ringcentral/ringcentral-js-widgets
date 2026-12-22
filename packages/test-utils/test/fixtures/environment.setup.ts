declare global {
  var setupPhases: string[];
}

globalThis.setupPhases = [];
await Promise.resolve();
globalThis.setupPhases.push('environment');
