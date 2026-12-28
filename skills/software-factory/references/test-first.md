# Test first

Read this before writing tests, and when judging someone else's.

## Before the test

Answer two questions:

1. **Which mistake in the code would make this fail?** If you can't name one, choose another test.
2. **Where does the expected value come from?** Write it by hand. If you calculate it with the code being tested, the test agrees with the code whatever it does.

```js
// Proves nothing: both sides come from the same code
expect(total(cart)).toBe(cart.items.reduce(add, 0))

// Proves something: a person worked out 30
expect(total([item(10), item(20)])).toBe(30)
```

## Red

- One behaviour. If the name needs "and", write two tests.
- The name says what a user or the business would notice: "a second webhook does not add the minutes twice".
- Run it. Read the message. It must fail because the behaviour is missing, not because of a typo, an import or a missing file.
- It passes straight away? Then the behaviour already exists, or the test can't see it. Find out which.

## Green

- The least code that passes. No options, no "while I'm here".
- Then the full check. A green file is not a green project.

## Tidy

- Better names, less repetition. No new behaviour, and no changes to tests.

## Fakes

Fake only what is outside: the network, the clock, payments, hardware. Everything between the test and that edge stays real.

- Never check the fake itself. "The stand-in was shown" is not a result.
- A fake must behave like the real thing, including failing, being slow, and answering twice.
- Copy a whole real answer, not only the fields you use today.
- A pretend clock does not stop real timers. Anything left over from one test can fire in the next, so shut slow things down at the end of each test.

## Rules instead of examples

One example checks one point. Where something must hold for **every** input, test the rule with many generated inputs (fast-check, Hypothesis, proptest, or a plain loop):

| Rule | Example |
|---|---|
| There and back | Save, then load: the same thing |
| Twice is once | The same webhook again changes nothing |
| Always true | A balance is never below its limit; the parts add up to the whole |
| Same as the simple way | The fast version agrees with the slow, obvious one |
| Order doesn't matter | Two payments, in either order, give the same balance |

Good for money, dates, parsing, sorting and saving. Don't force it where there is no such rule, and don't restate the code as a rule.

## Would anyone notice?

Coverage says a line ran. It doesn't say anyone checked the result. Undo the change and see whether a test goes red:

```bash
node undo-check.mjs --base origin/main --test "npm test" --jobs 4
```

It takes back each change on its own, in a scratch copy, and lists those that no test missed. For each one:

- **It matters:** write the missing test, and see it fail with the change undone.
- **It does nothing:** delete it.
- **It can't be seen from outside** (a log line, a faster way to the same answer): say so and move on.

This is a small, quick form of mutation testing, aimed only at what you just changed. For code where a mistake is expensive, use a full mutation tool as well (Stryker, mutmut, cargo-mutants).

## Signs of a test to rewrite

- It fails when you rename something, and passes when the behaviour breaks.
- It checks a constant, exact wording, or that a function was called, when the result could be checked.
- It accepts almost anything: "is defined", "is truthy", "does not throw".
- It was changed in the same commit as the code, only to make it pass.
- It needs a longer wait on a busy computer.
