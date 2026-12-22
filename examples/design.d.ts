// Names the examples in design.md assume. Used by baseline/check-examples.ts.

type Brand<T, B extends string> = T & { readonly __brand: B };
type Cents = Brand<number, 'Cents'>;
type Seconds = Brand<number, 'Seconds'>;
type Instant = Brand<string, 'Instant'>;
type CustomerId = Brand<string, 'CustomerId'>;
type ChargeId = Brand<string, 'ChargeId'>;
type InvoiceId = Brand<string, 'InvoiceId'>;
type UserId = Brand<string, 'UserId'>;

type Result<T, E> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };
declare function ok<T>(value: T): Result<T, never>;

type DeclineReason = 'expired' | 'insufficient_funds';
type Invoice = { readonly id: InvoiceId; readonly total: Cents };
type InvoiceError = { readonly code: 'not_found' };
type StoreError = { readonly code: 'unavailable' };
type RateSource = { rate(to: string): Promise<number> };

declare const id: UserId;
declare const users: { get(id: UserId): Promise<Result<{ readonly name: string }, { readonly code: 'not_found' }>> };
declare const cart: { readonly items: readonly string[] };
declare const pricing: { total(of: typeof cart): Cents };

type TrialStore = { expireBefore(cutoff: Instant): Promise<Result<number, StoreError>> };
declare class InMemoryTrialStore implements TrialStore {
  constructor(trials?: readonly { readonly startedAt: Instant }[]);
  expireBefore(cutoff: Instant): Promise<Result<number, StoreError>>;
}
declare function trialStartedAt(date: string): { readonly startedAt: Instant };
declare function fixedClock(date: string): { now(): Instant };
declare function trialStoreContract(make: () => Promise<TrialStore>): void;
declare function postgresTrialStore(url: string): Promise<TrialStore>;
declare const testDb: string;

declare function describe(name: string, body: () => void): void;
declare function it(name: string, body: () => Promise<void>): void;
declare function expect<T>(value: Promise<T>): { readonly resolves: { toStrictEqual(expected: T): Promise<void> } };

declare module '*/trials/index.ts' {
  export function createTrials(deps: { store: TrialStore; clock: { now(): Instant } }): {
    expire(): Promise<Result<number, StoreError>>;
  };
}
declare module '*/types.ts' {
  export type Invoice = { readonly id: InvoiceId; readonly total: Cents };
  export type InvoiceError = { readonly code: 'not_found' };
}
declare module '*/billing.ts' {
  export function createBilling(): void;
}
