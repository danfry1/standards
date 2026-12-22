# Error-handling standards (JS/TS)

How to handle failure so that **no error is ever opaque**. Two invariants run
through every rule:

1. **A caught error is never read as `unknown`.** Every value that reaches a
   `catch` is narrowed to a known type before anything reads it: no
   `(e as Error).message`, no blind `e.code`.
2. **An error someone may need to handle is never a bare `Error`.** It is a
   class with a literal code, the inputs that triggered it, and the original
   `cause`.

The two ends meet: throws are typed so that catches can narrow them.

Not every failure should be thrown. One the caller is expected to deal with is
returned as a value; one the caller can't sensibly deal with is thrown.
[Rule 10](#10-return-expected-failures-throw-the-rest) draws the line. The same
error classes serve both: they go in the `error` channel of a `Result` or after
`throw`.

Examples come in pairs: a `bad` block shows what to avoid, and the `good` block
after it shows what to do instead.

---

## Core rules

### 1. Never throw a bare `Error` that someone may need to handle

`throw new Error("failed")` produces a value a catcher can only inspect by
matching the message. Define an error class per failure mode and attach the
data that explains it.

```ts bad
// the catcher learns nothing it can branch on
throw new Error(`ledger out of balance for ${accountId}`);
```

```ts good
// everything needed to catch and diagnose it
throw new LedgerMismatchError({ accountId, expectedCents, actualCents });
```

A throw is part of an API. Its type is for code; its message is for people.

The exception is an assertion that can only fire on a bug, such as
`assertNever`. No caller branches on it, so a plain `Error` with a clear
message is enough.

### 2. One base class, with a literal `code`

Every error extends one base class and declares a literal `code`. Branch on the
code or the class, never on the message. Because the codes form a union, adding
one is a compile error in every exhaustive handler (rule 13).

```ts good
type AppErrorCode =
  | "validation"
  | "not_found"
  | "unauthorized"
  | "ledger_mismatch"
  | "upstream_unavailable";

type ErrorContext = Readonly<Record<string, string | number | boolean | null>>;

abstract class AppError<C extends ErrorContext = ErrorContext> extends Error {
  abstract readonly code: AppErrorCode;
  readonly context: C;

  constructor(message: string, context: C, options?: ErrorOptions) {
    super(message, options); // carries `cause`
    this.name = new.target.name;
    this.context = context;
  }
}

class NotFoundError extends AppError<{ entity: string; id: string }> {
  override readonly code = "not_found";

  constructor(context: { entity: string; id: string }, options?: ErrorOptions) {
    super(`${context.entity} ${context.id} not found`, context, options);
  }
}
```

Every constructor has the same shape, context first and `{ cause }` second, so
nobody has to look up how to build one. Rewording a message must never break a
handler; changing a `code` should. Use `code` in logic and keep `name` for
people: a minifier can rename classes.

### 3. Put context in fields, not in the message

The data that explains a failure belongs in typed fields. Put a readable
summary in `message` as well.

```ts bad
// the only way to recover the field and the limit is to parse the string
throw new Error(`field "title" exceeds 80 chars`);
```

```ts good
type InvalidField = {
  field: string;
  reason: "required" | "too_long" | "bad_format";
};

class ValidationError extends AppError<InvalidField> {
  override readonly code = "validation";

  constructor(context: InvalidField, options?: ErrorOptions) {
    const { field, reason } = context;
    super(`${field} is invalid: ${reason}`, context, options);
  }
}

const error = new ValidationError({ field: "title", reason: "too_long" });
error.context.reason; // "required" | "too_long" | "bad_format"
```

### 4. Always preserve the original `cause`

When you wrap an error, pass the original through the standard `cause` option.
Dropping it discards the stack and the root reason.

```ts bad
// the original error and its stack are gone
try {
  return await inventory.lookup(sku);
} catch {
  throw new UpstreamError({ service: "inventory", sku });
}
```

```ts good
// the chain is preserved end to end
async function stockOf(sku: string): Promise<number> {
  try {
    return await inventory.lookup(sku);
  } catch (e) {
    throw new UpstreamError({ service: "inventory", sku }, { cause: e });
  }
}
```

`cause` accepts any value, so the caught value can go in as it is.

### 5. A caught value is `unknown`: narrow it before reading anything

JavaScript lets code throw anything: a string, `undefined`, a plain object. Under
`strict`, `catch (e)` binds `e` as `unknown`, which is honest. Narrow before you
touch it.

```ts bad
// a blind cast: crashes if something threw null
try {
  await sync();
} catch (e) {
  log((e as Error).message);
}
```

```ts good
try {
  await sync();
} catch (e) {
  if (!(e instanceof UpstreamError)) throw e; // not ours (rule 7)
  log(`${e.context.service} is down, retrying later`);
  await scheduleRetry();
}
```

### 6. Narrow with guards and one normalizer, never with `as`

`instanceof` narrows to a class. For code that must accept anything, such as a
logger or the top-level handler, keep a single function that turns any thrown
value into an `Error`.

```ts good
function isAppError(e: unknown): e is AppError {
  return e instanceof AppError;
}

// any thrown value becomes a real Error, with the original kept as `cause`
function toError(e: unknown): Error {
  if (e instanceof Error) return e;
  return new Error(`non-Error thrown: ${typeof e}`, { cause: e });
}
```

`instanceof` fails when the error comes from another copy of the package or
another realm (an iframe, a worker, a `vm` context). A library should also
document its codes, so consumers can check `code` instead.

### 7. Catch only what you can handle here

A `catch` that isn't narrowed catches everything, including the `TypeError`
from a bug three frames down, and turns a loud failure into quiet wrong
behavior. Handle the case you understand and re-throw the rest unchanged.

```ts bad
// a bug in load() now looks like "no such record"
async function find(id: string) {
  try { return await load(id); }
  catch { return null; }
}
```

```ts good
async function find(id: string) {
  try {
    return await load(id);
  } catch (e) {
    if (e instanceof NotFoundError) return null;
    throw e;
  }
}
```

Keep the `try` block small. Every extra line inside it is another failure the
`catch` might mistake for the one it was written for.

### 8. Never swallow an error

An empty `catch`, or one that only logs and carries on, turns a failure into bad
state that surfaces far away. Every `catch` does one of three things: **handle**
the failure and recover, **translate** it (rule 9), or **re-throw** it.

```ts bad
// the order was not saved, and the program continues as if it was
try { await persist(order); }
catch (e) { console.error(e); }
```

```ts good
try {
  await persist(order);
} catch (e) {
  throw new PersistError({ entity: "order", id: order.id }, { cause: e });
}
```

Some work is optional: analytics, a cache write, cleanup after a failure.
Failing there must not fail the caller. Say so in a comment and record the
failure somewhere it is counted, so "optional" doesn't become "broken for a
month".

```ts good
try {
  await cache.set(key, value);
} catch (e) {
  // Optional: the value is already in the database, and the next read refills it.
  metrics.increment("cache.write_failed");
  log(toError(e).message);
}
```

### 9. Translate errors at boundaries; don't leak foreign error types

Where a dependency's errors enter your code (a database driver, an HTTP client,
a parser), convert them once into your own. A driver's error class never
travels past the adapter that called the driver.

```ts good
async function getUser(id: UserId): Promise<Result<User, NotFoundError>> {
  try {
    return ok(await db.user.findUniqueOrThrow({ where: { id } }));
  } catch (e) {
    // expected: the caller decides what a missing user means
    if (isRecordNotFound(e)) {
      return err(new NotFoundError({ entity: "user", id }, { cause: e }));
    }
    // not expected: no caller can fix the database
    throw new UpstreamError({ service: "database" }, { cause: e });
  }
}
```

Callers then handle your codes, not the errors of every dependency underneath.

### 10. Return expected failures; throw the rest

If a failure is a normal outcome the caller must deal with (invalid input, not
found, a declined card), return it, so the type system makes the caller handle
it. Throw for broken invariants, programmer errors and faults no local caller
can fix. The full model is in
[TypeScript rule 19](typescript.md#19-resultt-e-for-expected-failures-throw-only-for-bugs).

```ts bad
// nothing in the signature says this fails on ordinary input
function parseAmount(raw: string): Cents {
  if (!/^\d+$/.test(raw)) {
    throw new ValidationError({ field: "amount", reason: "bad_format" });
  }
  return toCents(raw);
}
```

```ts good
function parseAmount(raw: string): Result<Cents, ValidationError> {
  if (/^\d+$/.test(raw)) return ok(toCents(raw));
  return err(new ValidationError({ field: "amount", reason: "bad_format" }));
}
```

A useful test: if the caller's next line would be `try`, it should have been a
`Result`. Don't return a `Result` for a state that means the program is already
broken.

### 11. Make errors safe to log, and safe to show

`JSON.stringify(new Error("x"))` is `{}`: the built-in fields are not
enumerable. Convert errors for logging in one function, follow the `cause` chain,
and keep secrets out of the context in the first place.

```ts good
function serializeError(e: unknown): Record<string, unknown> {
  const error = toError(e);
  return {
    name: error.name,
    message: error.message,
    stack: error.stack,
    ...(isAppError(error) ? { code: error.code, context: error.context } : {}),
    ...(error.cause instanceof Error ? { cause: serializeError(error.cause) } : {}),
  };
}
```

Log an identifier, never a token, password or full personal record. What goes
to the user is a different thing: a message written for them and an id that
finds the log entry. Never send a stack, a `cause` or a raw `message` from a
dependency.

### 12. No floating promises

A promise nobody awaits rejects where nobody is looking, and in Node an
unhandled rejection ends the process. Await every promise, or handle its
rejection explicitly.

```ts bad
// the rejection escapes the try; the catch never sees it
try { void persist(order); }
catch (e) { /* never runs */ }
```

```ts good
try {
  await persist(order);
} catch (e) {
  throw new PersistError({ entity: "order", id: order.id }, { cause: e });
}
```

`@typescript-eslint/no-floating-promises` accepts `void` as a way to opt out by
default, so it would pass the bad example. Set `ignoreVoid: false`.

`Promise.all` rejects with the first failure and hides the others. When every
outcome matters, use `Promise.allSettled` and combine the failures in an
`AggregateError`.

### 13. One handler at the top

Domain code doesn't format HTTP responses or call `process.exit`. One handler at
the edge (error middleware, a route wrapper, the CLI's entry point) turns every
failure into a status, an exit code or a message. It switches on `code`
exhaustively, and it accepts anything, because a bug won't arrive as an
`AppError`.

```ts good
function statusOf(code: AppErrorCode): number {
  switch (code) {
    case "validation":           return 400;
    case "unauthorized":         return 401;
    case "not_found":            return 404;
    case "ledger_mismatch":      return 500;
    case "upstream_unavailable": return 503;
    // a new code fails to compile here
    default:                     return assertNever(code);
  }
}

function toResponse(e: unknown, requestId: string): Response {
  log(serializeError(e)); // everything, for us
  const [status, code] = isAppError(e) ? [statusOf(e.code), e.code] : [500, "internal"];
  return Response.json({ code, requestId }, { status }); // only what is safe, for them
}
```

A process also needs a last resort: on `uncaughtException` or
`unhandledRejection`, log the error and exit. The program is in an unknown state,
so let the supervisor start a clean one.

### 14. Bound every wait, and retry only what is safe to repeat

A call that never answers is a failure no `catch` will see. Give every network
call a deadline, and pass the caller's `AbortSignal` down so that cancelled work
stops.

```ts bad
// waits as long as the other side likes
const res = await fetch(url);
```

```ts good
async function fetchRates(signal: AbortSignal): Promise<Response> {
  const deadline = AbortSignal.timeout(5_000);
  return fetch(url, { signal: AbortSignal.any([signal, deadline]) });
}
```

Before retrying, check three things:

- **The failure is temporary**: a timeout, a 429 or a 503. A 400 will fail the
  same way every time.
- **The operation is safe to repeat.** A timeout doesn't say whether the payment
  went through. Send an idempotency key, or don't retry.
- **The retries are limited**: a fixed number of attempts, with a growing and
  randomized delay, inside the caller's deadline. Retry in one layer only: three
  layers of three attempts is 27 calls to a service that is already struggling.

A cancellation is not a fault. When the caller aborted, stop quietly instead of
logging an error or retrying.

---

## Enforcement: compiler and lint flags

| Flag | Backs |
| --- | --- |
| `strict` (`useUnknownInCatchVariables`) | Rule 5: `catch` binds `unknown` |
| `@typescript-eslint/use-unknown-in-catch-callback-variable` | Rule 5, for `.catch(callback)` |
| `@typescript-eslint/only-throw-error` | Rule 1: only `Error` objects may be thrown |
| `preserve-caught-error` (ESLint core) | Rule 4: a rethrow keeps its `cause` |
| `no-empty` | Rule 8: no empty `catch` |
| `@typescript-eslint/no-explicit-any` and `no-unsafe-*` | Rules 5 and 6: no `any` around caught values |
| `@typescript-eslint/no-floating-promises` with `ignoreVoid: false` | Rule 12 |
| `@typescript-eslint/switch-exhaustiveness-check` | Rules 2 and 13: every `code` handled |

By hand, in review: is each failure returned or thrown for the right reason
(rule 10), is anything sensitive in the context (rule 11), and does every
network call have a deadline (rule 14)?
