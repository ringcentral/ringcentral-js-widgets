'use strict';

const lodashMethodPattern = /^lodash(?:-es\/|[./])(?!fp)(\w+)$/;
const fullLodashPattern = /^lodash(?:-es)?\/?$/;

const getRequiredModule = (node) => {
  if (
    node?.type !== 'CallExpression' ||
    node.callee?.type !== 'Identifier' ||
    node.callee.name !== 'require' ||
    node.arguments?.length !== 1
  ) {
    return undefined;
  }

  const [argument] = node.arguments;
  return argument.type === 'Literal' || argument.type === 'StringLiteral'
    ? argument.value
    : undefined;
};

const shouldReport = (moduleName) =>
  typeof moduleName === 'string' &&
  (fullLodashPattern.test(moduleName) ||
    (lodashMethodPattern.test(moduleName) && moduleName.includes('.')));

module.exports = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      method: 'Import individual methods from the Lodash module.',
    },
  },

  create(context) {
    return {
      ImportDeclaration(node) {
        if (shouldReport(node.source.value)) {
          context.report({ node, messageId: 'method' });
        }
      },
      VariableDeclarator(node) {
        if (shouldReport(getRequiredModule(node.init))) {
          context.report({ node, messageId: 'method' });
        }
      },
    };
  },
};
