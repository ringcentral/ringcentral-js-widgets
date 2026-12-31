import { isCriusNode } from 'crius-is';
import type { StepFunction as BaseStepFunction } from 'crius-test';
import {
  Step as BaseStep,
  autorun as baseAutorun,
  title,
  Scenario as BaseScenario,
  Given as BaseGiven,
  When as BaseWhen,
  Then as BaseThen,
  And as BaseAnd,
  examples,
} from 'crius-test';

import { combine } from './combine';
import type { TestType } from './constant';
import { testTypes } from './constant';

export { beforeEach, afterEach, BaseContext } from 'crius-test';

interface BuilderProps {
  desc: string;
  // TODO: fix type for all feature file
  action?: any;
}

interface TestRegistrar {
  (name: string, run: () => Promise<void>): unknown;
  skip?: TestRegistrar;
}

global.beforeEach?.(() => {
  global.instance = null;
});

global.afterEach?.(async () => {
  try {
    if (global.mockServer && typeof global.mockServer.stop === 'function') {
      global.mockServer.stop();
    }
  } catch (e) {
    //
  }
});

abstract class Step<P = {}, C = {}> extends BaseStep<P, C> {
  static priority?: string;
  static type?: string;
  static status?: string;
  static common?: boolean;

  /**
   * those for class Element type correct
   */
  render: any;
  setState: any;
  forceUpdate: any;
  state: any;
  refs: any;

  static override get context() {
    return {
      get phone() {
        return global.instance?.phone ?? null;
      },
      get rcMock() {
        return global.instance?.rcMock ?? null;
      },
      get app() {
        return global.instance?.app ?? null;
      },
      get mockServer() {
        return global.mockServer;
      },
      payload: {},
    };
  }
}

function testBuild(this: BaseScenario): any {
  let Action: any = this.props.action;
  if (
    Object.hasOwnProperty.call(this.props, 'action') &&
    typeof Action === 'undefined'
  ) {
    throw new Error(
      `The action of Step with desc '${this.props.desc}' is 'undefined'.`,
    );
  } else if (!isCriusNode(Action) && typeof Action !== 'undefined') {
    if (Array.isArray(Action)) {
      // eslint-disable-next-line react/jsx-key -- Crius nodes do not use React reconciliation.
      Action = Action.map((item) => {
        const Item: any = combine(item);
        // @ts-expect-error Crius JSX uses the patched global React factory.
        return isCriusNode(item) ? item : <Item />;
      });
    } else {
      Action = combine(Action);
    }
  }
  const actionNode =
    isCriusNode(Action) || Array.isArray(Action) ? (
      Action
    ) : (
      // @ts-expect-error Crius JSX uses the patched global React factory.
      <Action />
    );
  return (
    // @ts-expect-error Crius fragments are not React nodes.
    <>
      {actionNode}
      {this.props.children}
    </>
  );
}

class Scenario<P = {}, C = {}> extends BaseScenario<BuilderProps & P, C> {
  override run(): any {
    return testBuild.call(this);
  }

  render = (): any => null;
  setState = (): any => null;
  forceUpdate = (): any => null;
  state: any;
  refs: any;
}

class Given<P = {}, C = {}> extends BaseGiven<BuilderProps & P, C> {
  override run(): any {
    return testBuild.call(this);
  }

  render = (): any => null;
  setState = (): any => null;
  forceUpdate = (): any => null;
  state: any;
  refs: any;
}

class When<P = {}, C = {}> extends BaseWhen<BuilderProps & P, C> {
  override run(): any {
    return testBuild.call(this);
  }

  render = (): any => null;
  setState = (): any => null;
  forceUpdate = (): any => null;
  state: any;
  refs: any;
}

class Then<P = {}, C = {}> extends BaseThen<BuilderProps & P, C> {
  override run(): any {
    return testBuild.call(this);
  }

  render = (): any => null;
  setState = (): any => null;
  forceUpdate = (): any => null;
  state: any;
  refs: any;
}

class And<P = {}, C = {}> extends BaseAnd<BuilderProps & P, C> {
  override run(): any {
    return testBuild.call(this);
  }

  render = (): any => null;
  setState = (): any => null;
  forceUpdate = (): any => null;
  state: any;
  refs: any;
}

const autorun = (_test: TestRegistrar) => (_target: object) => {
  if (
    process.env.TEST_TYPE &&
    !testTypes.includes(process.env.TEST_TYPE as TestType)
  ) {
    throw new Error(
      `'TEST_TYPE' value should be in ${JSON.stringify(testTypes)}.`,
    );
  }
  const { type, common } = _target as typeof Step;
  const skipCommonTest =
    !process.env.COMMON && Object.keys(_target).includes('common') && !!common;
  if (skipCommonTest) return;

  let test = _test;
  if (
    process.env.TEST_TYPE &&
    process.env.TEST_TYPE !== type &&
    Object.prototype.hasOwnProperty.call(_test, 'skip') &&
    typeof _test.skip === 'function'
  ) {
    test = _test.skip;
  }
  return baseAutorun(test)(_target);
};

export interface StepFunction<P = {}, C = {}> extends BaseStepFunction<P, C> {}

export type StepProp =
  | StepFunction<any, any>
  | (StepFunction<any, any> | JSX.Element)[];

export {
  Step,
  autorun,
  title,
  Scenario,
  Given,
  When,
  Then,
  And,
  examples,
  BaseStep,
  testBuild,
};
