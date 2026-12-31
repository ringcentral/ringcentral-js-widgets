/**
 * Vitest replacement for `isomorphic-ws` in test setups.
 *
 * The `@ringcentral/sdk` WebSocket subscription must connect through
 * mock-socket (the same module instance the WebSocketMock server uses), so
 * resolve it explicitly from the hoisted node_modules instead of relying on
 * the mocked `isomorphic-ws` module.
 */
const { WebSocket } = require('mock-socket');

module.exports = WebSocket;
