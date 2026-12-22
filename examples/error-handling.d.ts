// Names the examples in error-handling.md assume. Used by baseline/check-examples.ts.
// AppError and its subclasses repeat what rules 2 and 3 define, so the examples
// after them can be checked on their own.

type Brand<T, B extends string> = T & { readonly __brand: B };
type Cents = Brand<number, 'Cents'>;
type UserId = Brand<string, 'UserId'>;
type User = { readonly id: UserId };

type Result<T, E> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };
declare function ok<T>(value: T): Result<T, never>;
declare function err<E>(error: E): Result<never, E>;

type AppErrorCode = 'validation' | 'not_found' | 'unauthorized' | 'ledger_mismatch' | 'upstream_unavailable';
type ErrorContext = Readonly<Record<string, string | number | boolean | null>>;

declare abstract class AppError<C extends ErrorContext = ErrorContext> extends Error {
  abstract readonly code: AppErrorCode;
  readonly context: C;
  constructor(message: string, context: C, options?: ErrorOptions);
}
declare class NotFoundError extends AppError<{ entity: string; id: string }> {
  override readonly code: 'not_found';
  constructor(context: { entity: string; id: string }, options?: ErrorOptions);
}
type InvalidField = { field: string; reason: 'required' | 'too_long' | 'bad_format' };
declare class ValidationError extends AppError<InvalidField> {
  override readonly code: 'validation';
  constructor(context: InvalidField, options?: ErrorOptions);
}
declare class UpstreamError extends AppError<{ service: string; sku?: string }> {
  override readonly code: 'upstream_unavailable';
  constructor(context: { service: string; sku?: string }, options?: ErrorOptions);
}
declare class PersistError extends AppError<{ entity: string; id: string }> {
  override readonly code: 'upstream_unavailable';
  constructor(context: { entity: string; id: string }, options?: ErrorOptions);
}
declare class LedgerMismatchError extends AppError<{ accountId: string; expectedCents: Cents; actualCents: Cents }> {
  override readonly code: 'ledger_mismatch';
  constructor(context: { accountId: string; expectedCents: Cents; actualCents: Cents }, options?: ErrorOptions);
}

declare function isAppError(e: unknown): e is AppError;
declare function toError(e: unknown): Error;
declare function serializeError(e: unknown): Record<string, unknown>;
declare function assertNever(value: never): never;

declare const accountId: string;
declare const expectedCents: Cents;
declare const actualCents: Cents;
declare const order: { readonly id: string };
declare const key: string;
declare const value: string;
declare const url: string;

declare function log(entry: string | Record<string, unknown>): void;
declare function sync(): Promise<void>;
declare function scheduleRetry(): Promise<void>;
declare function load(id: string): Promise<{ readonly id: string }>;
declare function persist(o: typeof order): Promise<void>;
declare function toCents(raw: string): Cents;
declare function isRecordNotFound(e: unknown): boolean;
declare const inventory: { lookup(sku: string): Promise<number> };
declare const cache: { set(key: string, value: string): Promise<void> };
declare const metrics: { increment(name: string): void };
declare const db: { readonly user: { findUniqueOrThrow(query: { where: { id: UserId } }): Promise<User> } };
