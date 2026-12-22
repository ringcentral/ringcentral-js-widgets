import { autorun, Step } from '@ringcentral-integration/test-utils';
import { test as rawTest } from 'vitest';

@autorun(rawTest)
class Probe2 extends Step {
  run() {
    return null;
  }
}
