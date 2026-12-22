'use strict';

module.exports = {
  meta: {
    name: 'ringcentral',
  },
  rules: {
    'common-export': require('./rules/common-export.js'),
    'import-scope': require('./rules/import-scope.js'),
  },
};
