# Testing standards (JS/TS — Vitest & Jest)

How to write tests that catch real regressions instead of handing out **fake
safety** — green checks that prove nothing. A bad test is worse than no test: it
costs maintenance *and* lies about coverage. Every rule below keeps a test honest,
which means two things — it **pins the actual behavior** precisely, and it **can
actually fail** when that behavior breaks.

Examples use Vitest. In Jest, write `jest` in place of `vi`; the matchers are the
same. The rules cover unit and integration tests of logic. Tests of rendered UI
follow the same rules, but also need rules of their own for queries and
interaction, which are not covered here.

Examples come in pairs: a `bad` block shows what to avoid, and the `good` block
after it shows what to do instead.

---

## Core rules

### 1. Assert exact values, never truthiness

`toBeTruthy`/`toBeFalsy` pass for a huge range of values — `1`, `"0"`, `[]`, `{}`
are all truthy — so they hide bugs where the function returns *something*, just
not the right thing. Assert the exact value.

```ts bad
// passes for "ok", [], {}, any non-zero number… proves almost nothing
expect(isValid(input)).toBeTruthy();
```

```ts good
// pins the real result
expect(isValid(input)).toBe(true);
expect(user.role).toBe("admin");
```

Same for `toBeDefined()` (passes for `null`, `0`, `false`) — assert what it *is*.

### 2. `toStrictEqual` over `toEqual`

`toEqual` is lenient in ways that hide bugs: it treats `{ a: undefined }` as
equal to `{}`, ignores sparse-array holes, and does **not** check that two values
share a type/class. `toStrictEqual` checks all three. Default to it for deep
equality.

```ts bad
// toEqual: these all pass and shouldn't
// missing key ignored
expect({ a: 1, b: undefined }).toEqual({ a: 1 });
// hole vs undefined
expect([1, , 3]).toEqual([1, undefined, 3]);
// class vs plain object
expect(new Point(1, 2)).toEqual({ x: 1, y: 2 });
```

```ts good
// toStrictEqual catches every one of those
expect(result).toStrictEqual({ a: 1, b: undefined });
```

Use `toBe` for primitives and reference identity (it's `Object.is`); reserve
`toStrictEqual` for structural deep equality. Beware the looser cousins —
`toMatchObject` and `expect.objectContaining` match *partially* and ignore
unasserted keys: fine when "contains at least" is genuinely the intent, a
fake-safety trap when you meant "equals". Reach for them deliberately, never as
the default.

### 3. Assert exact call arguments, not just "it was called"

`toHaveBeenCalled()` proves a function ran, not that it ran *correctly*. Assert
the arguments and the call count.

```ts bad
expect(save).toHaveBeenCalled();
```

```ts good
// exact args + how many times
expect(save).toHaveBeenCalledTimes(1);
expect(save).toHaveBeenCalledWith({ id: "u1", status: "active" });
```

Reach for `expect.objectContaining`/`expect.any` only when a field is genuinely
nondeterministic (a timestamp, a generated id) — and then assert its *shape*, not
skip it.

### 4. Assert the specific error — never a bare `toThrow()`

`toThrow()` with no argument passes for *any* thrown value, including the
`TypeError` from a typo in the test itself. Pin the error's class or its `code`
([Error handling rule 2](error-handling.md#2-one-base-class-with-a-literal-code)).
Match the message only when there is nothing better to match.

```ts bad
// passes if it throws for the wrong reason
expect(() => parse(bad)).toThrow();
```

```ts good
// the error you actually expect
expect(() => parse(bad)).toThrow(ValidationError);
await expect(fetchUser(id)).rejects.toThrow(NotFoundError);
await expect(fetchUser(id)).rejects.toMatchObject({ code: "not_found" });
```

### 5. Every test must be able to fail

See each new test fail once, for the reason it exists: write it before the code,
or break the code and watch it go red. A test nobody has seen fail might be
checking nothing.

The usual cause is an assertion that never runs.

```ts bad
// passes when authorize() doesn't throw at all
it("rejects an expired token", async () => {
  try {
    await authorize(expiredToken);
  } catch (e) {
    expect(e).toBeInstanceOf(TokenExpiredError);
  }
});
```

```ts good
it("rejects an expired token", async () => {
  await expect(authorize(expiredToken)).rejects.toThrow(TokenExpiredError);
});
```

Where assertions have to live inside a callback, `expect.assertions(n)` makes the
test fail if they didn't all run.

### 6. Await every async assertion — no floating promises

`expect(p).resolves`/`rejects` returns a promise; un-awaited, the assertion
resolves *after* the test passes and its failure is lost. Always `await` (or
`return`) it.

```ts bad
// assertion floats; test is green even when it should fail
expect(loadConfig()).resolves.toStrictEqual(defaults);
```

```ts good
await expect(loadConfig()).resolves.toStrictEqual(defaults);
```

Enable `@typescript-eslint/no-floating-promises` so the linter catches these.

### 7. No control flow around assertions

`if`/`for`/`try` in a test body is how assertions get silently skipped — a loop
over an empty array asserts nothing; a misplaced branch never runs its `expect`.
Parametrize with `it.each` and keep one straight-line path.

```ts bad
// if `cases` is empty, this test passes having asserted nothing
for (const c of cases) {
  if (c.valid) expect(validate(c.input)).toBe(true);
}
```

```ts good
// each case is its own visible, countable test
it.each([
  { input: "a@b.co", expected: true },
  { input: "nope",   expected: false },
])("validate($input) -> $expected", ({ input, expected }) => {
  expect(validate(input)).toBe(expected);
});
```

Keep table rows literal — generated or computed cases reintroduce the tautology
of rule 8.

### 8. Hardcode expected values — don't recompute them

If the test computes its expectation with the same logic it's testing, it's a
tautology that passes even when both are wrong. Write the literal expected value,
and work it out from the requirement: pasting in whatever the code returned just
records today's bugs.

```ts bad
// tautology — reuses the function under test (or its formula)
expect(slug(title)).toBe(title.toLowerCase().replace(/\s+/g, "-"));
```

```ts good
// a human-verified literal
expect(slug("Hello World")).toBe("hello-world");
```

### 9. Test observable behavior, not implementation

Assert what a caller can observe — return value, thrown error, a message put on a
queue, a row written. Don't assert that a private helper was called or that
internal state took a value; those pass while the behavior is broken and break
while the behavior is fine. The more a test mocks, the less it tests.

```ts bad
// couples the test to how it's done; survives a total rewrite of behavior
expect(service["recalculateInternals"]).toHaveBeenCalled();
```

```ts good
// asserts the outcome a user cares about
expect(await service.totalFor(cart)).toStrictEqual({ cents: 1299 });
```

### 10. Make tests deterministic

Flaky tests train people to re-run until green — the ultimate fake safety. Remove
every source of nondeterminism: freeze the clock, fake timers, seed randomness,
and never touch the real network or wall clock.

```ts
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2025-01-01T00:00:00Z"));
});
afterEach(() => vi.useRealTimers());
```

Inject randomness/time as dependencies, or stub `Math.random`/`Date.now`. No
`setTimeout`-based sleeps to "wait" for things — advance fake timers or await a
real signal.

### 11. Isolate tests: reset state between them

A test that passes only after another one has run is not testing what it says. No
shared mutable module state, and every mock, global and environment variable goes
back to its original value between tests.

```ts good
// vitest.config.ts
export default defineConfig({
  test: {
    mockReset: true,     // clears calls and resets implementations
    restoreMocks: true,  // puts back what vi.spyOn replaced
    unstubGlobals: true,
    unstubEnvs: true,
    sequence: { shuffle: true },
  },
});
```

`restoreMocks` alone is not enough: since Vitest 3 it only undoes `vi.spyOn`, so
the calls recorded by a `vi.fn()` leak into the next test. In Jest, `resetMocks`
and `restoreMocks` do the same job.

Each test must pass on its own and in any order. When a shuffled run fails, rerun
it with the printed seed and fix the test that leaks.

### 12. Snapshots are a last resort

A large snapshot is reviewed once, then updated with `-u` forever — it asserts
"nothing changed", not "this is correct," and bloats diffs. Prefer explicit
assertions. When a snapshot genuinely earns its place (small, stable serialized
output), keep it *inline* and small so the expectation is reviewable in the test.

```ts good
// small, local, reviewable
expect(formatTree(node)).toMatchInlineSnapshot(`"a > b > c"`);
```

Never snapshot a whole component tree / large object as a substitute for
asserting the few things that matter.

### 13. Coverage is a tool, not a goal

100% line coverage with weak assertions is the purest fake safety — every line
ran, nothing was checked. Coverage shows what was *executed*, never what was
*verified*. Aim assertions at behavior and edge cases; for a real measure of test
strength, mutation testing (does a test fail when the code is broken?) beats a
coverage number. Coverage is still useful for one thing: an uncovered branch is
certainly untested, so read the report for gaps rather than for the total.

### 14. Name tests by behavior and condition

`it("works")` / `test("user")` tell you nothing when they fail. Name the expected
behavior and the condition that triggers it.

```ts bad
it("handles the user", () => { /* … */ });
```

```ts good
it("returns 401 when the token is expired", () => { /* … */ });
```

### 15. One behavior per test; arrange–act–assert

A test that acts several times and asserts throughout hides which step failed.
One logical act, a focused set of assertions, clear AAA sections. If a test needs
"and" in its name, it's probably two tests.

### 16. Prefer real implementations, then fakes, then mocks

Use the real thing when it is fast and deterministic. Where it isn't, use a
**fake**: a working stand-in, such as an in-memory repository. Mock only at a
boundary you don't own (the network, the clock, a payment provider), and never
the code under test. Each step down ties the test more closely to how the code
is written (rule 9).

```ts bad
// tests the mocking library: passes even if getUser is deleted
vi.spyOn(users, "getUser").mockResolvedValue({ id: "u1", name: "Ada" });
expect(await users.getUser("u1")).toStrictEqual({ id: "u1", name: "Ada" });
```

```ts good
// the real code runs against a store that behaves like one
const users = createUsers({ store: new InMemoryUserStore() });
await users.rename("u1", "Ada");
expect(await users.getUser("u1")).toStrictEqual({ id: "u1", name: "Ada" });
```

A fake can drift from what it stands in for. Run one shared suite against both
([Module design rule 10](design.md#10-run-one-contract-test-suite-against-the-real-implementation-and-the-fake)),
and test database code against the real database engine, not a lookalike.

### 17. Test the unhappy path and the edges

Happy-path-only suites give confidence exactly where bugs aren't. Cover empty,
`null`/`undefined`, boundary values, duplicates, and the documented error cases —
that's where regressions actually live.

### 18. Don't test the framework or the language

No tests for "does `Array.map` work", a library's own behavior, or trivial
pass-through getters. Test *your* logic; trust dependencies, or test them once at
their boundary.

### 19. A bug fix starts with a test that fails

Before fixing a bug, write the test that would have caught it and watch it fail.
It proves you found the cause, and it stops the bug from coming back. Assert the
behavior that was wrong, at the level where a user would notice it, and name the
test after that behavior rather than the ticket number.

```ts good
it("keeps the discount when an item is removed from the cart", () => {
  const cart = cartWith({ items: ["a", "b"], discount: "SAVE10" });
  expect(cart.remove("a").discount).toBe("SAVE10");
});
```

### 20. Use properties where examples can't cover the input

For parsers, serializers, date and money arithmetic, and anything else with a
huge input space, a list of examples only covers what you thought of. State what
must hold for every input and let a library such as fast-check look for a
counterexample.

```ts good
it("parses back whatever it formats", () => {
  fc.assert(
    fc.property(
      // plain objects only: toStrictEqual also compares prototypes
      fc.record({ name: fc.string(), size: fc.integer() }, { noNullPrototype: true }),
      (value) => {
        expect(parse(format(value))).toStrictEqual(value);
      },
    ),
  );
});
```

Good properties: a round trip returns the original, applying it twice changes
nothing more, the result matches a slower and obviously correct version. When a
counterexample turns up, add it as an ordinary test too (rule 19). Properties go
alongside literal examples (rule 8), not in place of them.

### 21. Never weaken a test to make it pass

When a test goes red, either the code is wrong or the requirement changed. Find
out which before touching the test. Loosening an assertion, adding a retry,
raising a timeout, updating a snapshot unread or skipping the test makes the
suite green and removes the one thing that noticed.

- A test changes when the requirement changes, and the pull request says so.
- A flaky test is a bug. Fix it, or remove it from the required run with an owner
  and a date. Automatic retries hide real races.
- The rule matters most for coding agents, which are asked for a green build and
  can edit both sides. Review changes to existing tests before the code, and
  treat a deleted or loosened assertion as something that needs a reason.

---

## Enforcement

| Check | Backs |
| --- | --- |
| `vitest/expect-expect` | Rule 5: a test with no assertion |
| `vitest/no-conditional-expect` | Rules 5 and 7: assertions that may not run |
| `vitest/valid-expect`, `@typescript-eslint/no-floating-promises` | Rule 6: un-awaited assertions |
| `vitest/require-to-throw-message` | Rule 4: a bare `toThrow()` |
| `vitest/prefer-strict-equal` | Rule 2 |
| `vitest/no-focused-tests`, `vitest/no-disabled-tests` | Rule 21: a committed `.only` or `.skip` |
| `sequence.shuffle` in the config | Rule 11: order-dependent tests |
| StrykerJS, on the modules that matter most | Rules 5 and 13: tests that can't fail |

The `vitest/*` rules come from `@vitest/eslint-plugin`; `eslint-plugin-jest` has
the same ones.
