'use strict';

module.exports = {
  meta: {
    type: 'suggestion',
    schema: [],
    messages: {
      missingCommonDecorator:
        'Exported classes step must have `@common` decorator when you export crius test case, otherwise, the be extended class still exec when you import in other place.',
    },
  },

  create(context) {
    return {
      ClassDeclaration(node) {
        const isExported =
          node.parent?.type === 'ExportNamedDeclaration' ||
          node.parent?.type === 'ExportDefaultDeclaration';

        if (!isExported) {
          return;
        }

        const hasCommonDecorator = node.decorators?.some((decorator) => {
          const { expression } = decorator;
          if (expression.type === 'CallExpression') {
            return (
              expression.callee.type === 'Identifier' &&
              expression.callee.name === 'common'
            );
          }
          return (
            expression.type === 'Identifier' && expression.name === 'common'
          );
        });

        if (!hasCommonDecorator) {
          context.report({ node, messageId: 'missingCommonDecorator' });
        }
      },
    };
  },
};
