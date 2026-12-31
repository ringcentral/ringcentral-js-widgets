import {
  formTests,
  SLIDER_CUSTOMIZE,
  TEXTAREA_CUSTOMIZE,
} from '@rjsf/snapshot-tests';
import { vi } from 'vitest';

import { Form } from './Form';

// The material-ui Slider is trying to call `findDOMNode()` within a useEffect() hook. Since the hook deals with
// null nodes, we just mock it to always return null.
vi.mock('react-dom', async () => ({
  ...(await vi.importActual<typeof import('react-dom')>('react-dom')),
  findDOMNode: vi.fn(() => null),
}));

formTests(Form, {
  [SLIDER_CUSTOMIZE]: {
    createNodeMock: (element) => {
      // the `Slider` code expects a ref for a span.root to exist, so use the feature of
      // react-test-renderer to create one
      // See: https://reactjs.org/docs/test-renderer.html#ideas
      if (element.type === 'span' && element.props.id === 'root') {
        // Pretend to be an event listening component inside of an event listening document
        // `nodeType` keeps react-dom's findDOMNode (called by the Slider's
        // focus-visible logic) returning the fake node directly
        return {
          nodeType: 1,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          ownerDocument: {
            nodeType: 9,
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
          },
        };
      }
      return null;
    },
  },
  [TEXTAREA_CUSTOMIZE]: {
    createNodeMock: (element) => {
      return document.createElement('textarea');
    },
  },
});
