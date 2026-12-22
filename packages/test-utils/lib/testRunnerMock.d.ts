type JestRunner = (typeof import('@jest/globals'))['jest'];
type VitestRunner = (typeof import('vitest'))['vi'];
type Callable = import('jest-mock').FunctionLike;
type DefaultCallable = Extract<
  NonNullable<Parameters<VitestRunner['fn']>[0]>,
  Callable
>;
type SharedMock<T extends Callable> =
  | import('jest-mock').Mock<T>
  | import('vitest').Mock<T>;
type MethodKeys<T> = {
  [K in keyof T]-?: T[K] extends Callable ? K : never;
}[keyof T];

// Both runners implement these shared signatures, but TypeScript cannot call
// the union of their original, differently constrained generic overloads.
interface SharedMockFactories {
  fn<T extends Callable = DefaultCallable>(implementation?: T): SharedMock<T>;
  spyOn<T extends object, K extends MethodKeys<T>>(
    target: T,
    key: K,
  ): SharedMock<Extract<T[K], Callable>>;
  spyOn<T extends object, K extends keyof T>(
    target: T,
    key: K,
    accessor: 'get',
  ): SharedMock<() => T[K]>;
  spyOn<T extends object, K extends keyof T>(
    target: T,
    key: K,
    accessor: 'set',
  ): SharedMock<(value: T[K]) => void>;
}

type TestRunnerMock = (
  | Omit<JestRunner, keyof SharedMockFactories>
  | Omit<VitestRunner, keyof SharedMockFactories>
) &
  SharedMockFactories;

/** The CJS implementation retains Jest's injected lexical runner binding. */
export function getTestRunnerMock(): TestRunnerMock;
