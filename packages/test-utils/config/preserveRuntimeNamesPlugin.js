const { transformSync, types: t } = require('@babel/core');

function preserveName(target, name) {
  return t.callExpression(
    t.memberExpression(t.identifier('Object'), t.identifier('defineProperty')),
    [
      target,
      t.stringLiteral('name'),
      t.valueToNode({ value: name, configurable: true }),
    ],
  );
}

/** Preserve Babel's runtime names before Vite replaces NODE_ENV in tests. */
function createPreserveRuntimeNamesPlugin() {
  return {
    name: 'test-utils:preserve-runtime-names',
    enforce: 'pre',
    apply(config, { command }) {
      return (
        command === 'serve' &&
        Boolean(config.test) &&
        process.env.VITEST === 'true'
      );
    },
    transform(code, id) {
      if (
        id.startsWith('\0') ||
        !/\.[cm]?[jt]sx?(?:\?|$)/.test(id) ||
        !code.includes('process.env.NODE_ENV')
      ) {
        return null;
      }
      // Vite's define pass renames inner bindings such as `var A = function A`.
      // Inline the name assignment so hoisted vi.mock/vi.hoisted callbacks do
      // not depend on esbuild's module-level __name helper initialization.
      const result = transformSync(code, {
        filename: id,
        babelrc: false,
        configFile: false,
        sourceMaps: true,
        plugins: [
          () => ({
            visitor: {
              'FunctionExpression|ClassExpression': {
                exit(expressionPath) {
                  const expression = expressionPath.node;
                  if (!expression.id) return;
                  expressionPath.replaceWith(
                    preserveName(expression, expression.id.name),
                  );
                  expressionPath.skip();
                },
              },
              'FunctionDeclaration|ClassDeclaration': {
                exit(declarationPath) {
                  const name = declarationPath.node.id?.name;
                  if (!name) return;
                  declarationPath.insertAfter(
                    t.expressionStatement(
                      preserveName(t.identifier(name), name),
                    ),
                  );
                },
              },
            },
          }),
        ],
      });
      return result && { code: result.code, map: result.map };
    },
  };
}

exports.createPreserveRuntimeNamesPlugin = createPreserveRuntimeNamesPlugin;
