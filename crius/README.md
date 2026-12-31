---
type: module-readme
title: Crius
description: Declarative behavior-driven test composition and its test runner integration.
owner: NEEDS_OWNER
status: proposed
tags: [crius, testing, vitest]
---

# crius

A testing tool for behavior-driven development, inspired by [Cucumber](https://github.com/cucumber/cucumber) and [React](https://github.com/facebook/react).

## Motivation

A typical BDD development process begins with Epics, these Epics are then broken down into User Stories to describe the various features of the application. From User Stories, AC (Acceptance Criteria) will be listed to clearly define the behaviors and specifications of the feature. Because AC precisely defined the behaviors and test conditions for all the features of the application, they are perfect for writing into automated tests.

The emergence of Cucumber in 2008 popularized the use of BDD in software development, which had a lot of influence over other BDD tools the came after Cucumber. The core value of Cucumber is the DSL that provided a way to express behaviors and application features similar to natural languages, including the popular clauses of Given, When, and Then. However, the actual test code is often kept in “steps” files and are language agnostic. The implementation of the test driver relies heavily on string pattern matching to link the feature definitions implicitly to the steps, often leading to performance issues difficulties in managing the steps. As the complexity of the application grows, it is often increasingly difficult to define unique step names due to many steps sharing similar words.

From our years of BDD practice, we had found several shortcomings of Cucumber that we need to address:

- String Pattern Matching
- Implicit link between features and steps
- Lacks simple ways to re-use scenarios or steps

**These shortcomings eventually led to the advent of Crius.**

- [Features](#features)
- [Install](#install)
- [Usage](#usage)
- [Tutorial](#tutorial)
- [Examples](#examples)
- [APIs](#apis)
- [FAQ](#faq)
- [Concept](#concept)
- [Support](#support)
- [License](#license)

## Features

- **Declarative and Expressive DSL** - By combining DSL characteristics of Cucumber and React
- **Re-usable Step Definitions** - Provide better Step and Scenario composition
- **Step Lifecycle** - Provide lifecycle hooks to have more control over tests
- **Plugin Support** - Allow more custom features to be easily added
- **Test Runner Agnostic** - Compatible with Vitest, Jest, Mocha, and Jasmine
- **Use JavaScript Literals for Examples** - Easily define complex object in examples
- **Lightweight** - Core source code is less than 17k

> Compared to Cucumber, Crius offers the following benefits:

- No string pattern matching — An explicit relationship between feature definition and test steps exist via direct reference
- Syntax highlighting in IDE and Diff tools — Since the feature definitions are written in TSX or JSX
- Extensible through lifecycle hooks and plugins — So you can customize the test solution to fit the project needs
- Support static type checking (if using typescript) — Helps you avoid typos and/or type errors with IDE support

## Installation

```bash
npm install --seve-dev crius-test
```

And the following packages are also required:

```bash
npm install --save-dev babel-preset-crius @babel/core @babel/runtime @babel/preset-env @babel/plugin-proposal-decorators
```

## Usage

Set a config for babel with `babel.config.js`.

```js
module.exports = {
  presets: [['@babel/preset-env'], ['babel-preset-crius']],
  plugins: [['@babel/plugin-proposal-decorators', { legacy: true }]],
};
```

In this monorepo, each Crius workspace uses the shared [Vitest configuration](scripts/vitest/config.mjs). A workspace configuration such as [crius-test/vitest.config.ts](packages/crius-test/vitest.config.ts) is:

```ts
import { defineCriusVitestConfig } from '../../scripts/vitest/config.mjs';

export default defineCriusVitestConfig();
```

The shared configuration applies Babel before Vitest loads the tests so Crius JSX and legacy decorators retain their behavior. A `babel.config.js` alone does not configure Vitest's transform pipeline. For a project outside this monorepo, configure an equivalent Vite Babel transform that keeps ESM output.

For Vitest, a test file such as `index.test.jsx` can register scenarios with the native `it` function:

```js
import { autorun, title, Scenario, Given, When, Then, Step } from 'crius-test';
import { it } from 'vitest';

@autorun(it)
@title('Test user add todo item')
class TestTodoList extends Step {
  run() {
    return (
      <Scenario desc="user login website" action={Login}>
        <Given desc="user navigate to list page" action={Navigate} />
        <When
          desc='user type "read book" in input field and click "add" button'
          action={AddTodo}
        />
        <Then
          desc='user should see "read book" todo item in todo list'
          action={CheckTodo}
        />
      </Scenario>
    );
  }
}

const Login = () => console.log('Login');
const Navigate = () => console.log('Navigate');
const AddTodo = () => console.log('AddTodo');
const CheckTodo = () => console.log('CheckTodo');
```

Run a Crius workspace through the shared launcher:

```sh
yarn workspace crius-test run-test test/decorators.test.ts
```

See the [migration runbook](../docs/TEST/VITEST_MIGRATION.md) for the repository's runner boundary. The excluded Jest projects keep their existing runner configuration.

If you use mocha v6, you can install `@babel/register`, you can set the following command:

```bash
mocha --require @babel/register
```

If you use jasmine, you can add the following config in `jasmine.json`:

```json
{
  "helpers": [
    "../node_modules/@babel/register/lib/node.js"
    // ...
  ]
}
```

## APIs

- `@autorun` - class decorator

It passes the test registration function, such as Vitest's `@autorun(test)`. Use `@autorun(test.skip)` to preserve an intentional skip. The same registration interface remains available to retained Jest consumers.

- `@title` - class decorator

`@title` is used to set the test name, it also supports parameter templates from the `@examles` definition.

```
@title('User add ${todo} item in todo list page')
```

- `@examples` - property descriptor

`@examples` are used to set up different test cases.

It can only define the 'run' property of Class Step, and it supports `Table` in Markdown and `Array` in JavaScript.

`Table` in Markdown:

```js
class TestTodoList extends Step {
  @examples`
    | addText               | completed |
    | 'Learning TypeScript' | true      |
    | 'Swimming'            | false     |
  `
  run() {}
}
```

`Array` in JavaScript:

```js
class TestTodoList extends Step {
  @examples([
    {
      addText: 'Learning TypeScript',
      completed: true,
    },
    {
      addText: 'Swimming',
      completed: false,
    },
  ])
  run() {}
}
```

- `@beforeEach` - class descriptor

It is used to set up functions that need to be executed **before** execution of step.

```js
@beforeEach((props, context, step) => {})
```

- `@afterEach` - class descriptor

It is used to set up functions that need to be executed **after** execution of step.

```js
@beforeEach((props, context, step) => {})
```

- `@plugins` - class descriptor

`@plugins` are used to set up plug-ins that are differently encapsulated by abstraction.

```js
@plugins([{
  beforeEach: (props, context, step) => {},
  afterEach: (props, context, step) => {},
}])
```

- `@params` - class descriptor

It helps to process `examples` parameters.

```js
@params((examples) => examples)
```

- `context` - class static property

```js
import { Step as BaseStep } from 'crius-test';

class Step extends BaseStep {
  static get context() {
    return {
      // Define context
    };
  }
}
```

### Class Step

In **Class Step**, you can access the props value by using the Step parameter by `this.props` and you can access any value defined in the context by `this.context`. The asynchronous `run` property in **Class Step** is used to define the running step script.

**Class Step** also provides `stepStart` and `stepDidEnd` lifecycles, it supports asynchronous too.

```jsx
class TypeTodo extends Step {
  async run() {
    await this.context.page.type('.input', this.props.todo);
  }
}

TypeTodo.prototype.defaultProps = {
  todo: '',
};
```

### Function Step

```jsx
const SimpleStep = aysnc (props, context) => {};
```

**Function Step** supports asynchronous too. Its first argument is `props`, and the second argument is `context`.

For example:

```jsx
const TypeTodo = async ({ text }, { page }) => {
  await page.type('.input', text);
};

TypeTodo.defaultProps = {
  todo: '',
};
```

### Step Usage

You can define some steps, and it's like using it as follows:

```jsx
const AddTodo = () => (
  <>
    <TypeTodo text="Learning TypeScript" />
    <SubmitTodo />
  </>
);
```

## FAQ

1. How to use crius test React?

```js
import React from 'react';
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import '@testing-library/jest-dom/vitest';

import MyComponent from '../src/MyComponent';

it('renders the expected content', () => {
  render(<MyComponent />);
  expect(screen.getByText('Expected content')).toBeInTheDocument();
});
```

You have to use the following writing instead.

```js
import React from 'react';
import { render, screen } from '@testing-library/react';
import { expect } from 'vitest';
import '@testing-library/jest-dom/vitest';

import MyComponent from '../src/MyComponent';

const checkMyComponent = () => {
  render(React.createElement(MyComponent));
  expect(screen.getByText('Expected content')).toBeInTheDocument();
};
```

The [Crius Babel configuration](babel.config.js) gives JSX Crius flow semantics. `React.createElement` keeps the rendered component's React semantics explicit when the surrounding test is a Crius flow. The [Vitest transform](scripts/vitest/config.mjs) loads that Babel configuration; keep production React sources on their owning application's transform.

Retained Jest consumers should keep their existing Babel transformer configuration. Vitest reads `vitest.config.ts` and uses the Vite transform pipeline instead of Jest's `transform` option.

2. How to use crius for building E2E test with Puppeteer?

Yes, and the example is simple.

```jsx
const OpenBrowser = async (_, context) => {
  context.browser = await puppeteer.launch();
  context.page = await browser.newPage();
}

const GotoPage = async (_, { page }) => {
  await page.goto('http://todo-example.com');
}

const AddTodo = async (_, { page, example }) => {
  await page.type('.input', example.todo);
  await page.click('.addButton');
}

const CheckTodo = async (_, { browser, page, example }) => {
  const todoText = await page.$eval('.item', element => element.innerText);
  expect(todoText).toBe(example.todo);
  await browser.close();
}

@autorun(test)
@title('User add ${todo} item in todo list page')
class CheckingAddTodo extends Step {
  @examples`
    | todo           |
    | 'Learning C++' |
  `
  run() {
    return (
      <Scenario desc='User open the browser and create new page' action={OpenBrowser}>
        <Given desc='User go to the todo list page' action={GotoPage} />
        <When desc='User type ${todo} text and clicks "add" button' action={AddTodo} />
        <Then desc='User should see the new ${todo} item in list' action={CheckTodo} />
      </Scenario>
    )
  }
}
```

## Support

- Vitest
- Jest
- Mocha
- Jasmine
- Tape (use `setHook`)
- Ava (use `setHook`)

## Verification

- [Decorator tests](packages/crius-test/test/decorators.test.ts) verify runner registration and scenario metadata; run `yarn workspace crius-test run-test test/decorators.test.ts`.
- [Babel preset tests](packages/babel-preset-crius/test) verify Crius JSX output; run `yarn workspace babel-preset-crius run-test`.
- The workspace [configuration](packages/crius-test/vitest.config.ts) and shared [transform](scripts/vitest/config.mjs) define the executable Vitest setup.

## License

MIT
