// Names the examples in typescript.md assume. Used by baseline/check-examples.ts.

type User = { readonly id: string; readonly name: string };
type Status = 'idle' | 'loading' | 'success' | 'error';
type UserState =
  | { readonly status: 'loading' }
  | { readonly status: 'success'; readonly data: User }
  | { readonly status: 'error'; readonly error: Error };

type Brand<T, B extends string> = T & { readonly __brand: B };
type Tag = Brand<string, 'Tag'>;

type Result<T, E> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };
declare function ok<T>(value: T): Result<T, never>;
declare function err<E>(error: E): Result<never, E>;

declare const v: unknown;
declare const payload: unknown;
declare const res: { json(): Promise<unknown> };
declare function isUser(x: unknown): x is User;

type Settings = { readonly theme: 'light' | 'dark'; readonly pageSize: number };
declare const settings: Settings;
declare function read<K extends keyof Settings>(settings: Settings, key: K): Settings[K];

declare const item: User;
declare function render(item: User, options: { readonly variant: 'compact' | 'full'; readonly interactive: boolean }): string;

declare function expectTypeOf<T>(value: T): {
  toEqualTypeOf<U>(...mismatch: [T] extends [U] ? ([U] extends [T] ? [] : [never]) : [never]): void;
};

// The part of Zod's API the examples use.
declare namespace z {
  type Schema<T> = {
    safeParse(value: unknown): { readonly success: true; readonly data: T } | { readonly success: false };
  };
  type NumberSchema = Schema<number> & { int(): NumberSchema; nonnegative(): NumberSchema };
  type Infer<S> = S extends Schema<infer T> ? T : never;
  export { type Infer as infer };
  export function string(): Schema<string>;
  export function number(): NumberSchema;
  export function object<S extends Readonly<Record<string, Schema<unknown>>>>(shape: S): Schema<{ [K in keyof S]: Infer<S[K]> }>;
}
