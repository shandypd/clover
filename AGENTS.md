# Clover

A local-first planner for recurring payments, for one person on an Android phone in Chrome: what is
coming, and what to set aside each month.

- `docs/direction.md`: what it is for and what comes first. Read it before any work.
- `docs/design.md`: how it should look, feel and behave. Read it before touching a screen.
- `docs/plan.md`: what is planned, and the decisions in force. Read it before planning a feature.

Each fact lives in one place: a lasting rule here, a product decision in `docs/plan.md`, and how
something works in the code and its tests. An edit replaces the old text instead of adding to it, with
no history, since Git keeps that. Do not keep project rules in private memory.

## How the work runs

One agent does a feature from start to end, in one chat, and starts no other agents than the checks
below. The next feature gets a new chat. Before a chat ends, what is left goes in `docs/plan.md`.

1. **Agree first.** For anything the user will see, or a figure, show a sketch in the chat and an example
   with numbers, including an awkward case such as a bill paid late. When a request can mean two things,
   show both. Build once the user agrees. A clear, small fix needs no sketch.
2. **Build the smallest version that helps.** List other problems instead of fixing them. Work out a
   change to a money rule by hand first, month by month until the due date, not only for one day.
3. **Check by risk, before telling the user to try it.** One round, and no second one unless a fix
   changed a rule about money or stored data. Then check only that rule.

   | Change                                | Check                                                                       |
   | ------------------------------------- | --------------------------------------------------------------------------- |
   | Any                                   | `pnpm check`, and a look at each changed screen at 360px, in light and dark |
   | Sums, stored data, backup or merging  | Also one `/code-review` at `medium`                                         |
   | A form that saves a payment or a bill | Also one `qa`. If it changes sums too, run both side by side                |
   | Many of these at once                 | The `qa` is of the whole app                                                |

4. **Report in a few lines:** what is different for the user, what the checks found or did not cover, and
   what needs a decision.

- **Decide alone:** wording, defaults, code, fixes and details within what was agreed.
- **Ask the user:** a change of direction, a new area of the product, publishing, spending money, a new
  tool or library, and anything that risks data or privacy.
- **Fix now** what loses or misstates data, stops a task, or would be met every week. List the rest in
  `docs/plan.md`.
- **A fault the checks missed** becomes a test.
- **Tidy up** temporary files and running programs you made. Look before deleting.

## Engineering rules

- Write for the person reading it next: plain names, one clear job per file and function, and no
  clever shortcuts. A comment says why, not what.
- For a hard problem that is already solved, prefer a proven, maintained library over our own code.
  For a simple one, use what the browser or the language offers. Weigh its size, upkeep, licence and
  security, and ask before adding it.
- One way to do each thing. Look for what exists before adding, and share code once it is needed
  twice for the same reason, not before.
- Delete what is unused: code, styles, options and packages.
- Keep a change to one purpose. Tidying is a change of its own, with nothing the user sees.

## Product rules

- Design for a phone screen first, with the fewest taps and inputs.
- Plain, short English on screen, with no jargon.
- Financial data never leaves the user's devices, except in a backup the user exports. The app loads
  nothing from other sites, and `public/_headers` blocks them and inline scripts.
- The app plans and records. It does not give financial or tax advice.

## Data rules

- Amounts are whole numbers with a currency code (`src/domain/money.ts`). Never use decimals for
  money, and never add different currencies without an exchange rate. Only IDR is enabled.
- Bills, due dates and payments are records of their own (`src/domain/records.ts`):
  1. Store facts and calculate totals. A due date or a payment is stored. "Left to pay" and "Set aside this
     month" never are.
  2. An edit of a bill never touches past due dates. What is left of a missed one can be corrected itself.
  3. Put each fact where it belongs: the bill, the due date or the payment. When a feature needs an
     exception to an exception, stop and rethink the structure.
  4. One place saves and one place calculates.
  5. Do not build ahead. Add a field or a table only when a feature needs it, and for a rare case ask first
     whether to support it at all.
- Every stored record has a unique `id`, `ownerId`, `createdAt`, `updatedAt` and `deletedAt`. Deleting
  marks the record, so that merging between devices carries deletions over.
- Payments are put in order of time only by `src/domain/order.ts`. An edit never changes `createdAt`.
- Validate everything read from a form or a backup file with Zod before storing it.
- All data is real, and `main` is what the phone runs. A change to a record, the database or the backup
  needs a new version and an upgrade, with a test that data from every earlier version still opens.

## Where things belong

- `src/domain/` is pure logic, `src/data/` is storage and backup, and `src/ui/` is the screens.
- Every edit goes through `src/data/repository.ts`, which enforces the rules. A form alone is not
  enough. Rules about dates and ended bills are written once, in `src/domain/rules.ts`. An import
  keeps what breaks one and lists it.
- Every figure about bills comes from `src/domain/dues.ts`, which only reads, so that pages agree. What each
  edit changes is in `src/domain/changes.ts`.
- Colours and motion are in `src/styles/` (`tokens.css`, `motion.css`), imported by `src/styles.css`. Use plain CSS and the browser's own animations, with no
  component or CSS framework, and no motion when the phone asks for less.

## Commands

- `pnpm dev` serves http://127.0.0.1:5180, and `pnpm preview` the built app on port 5181. Use made-up
  data only. If `pnpm` is not found, use `mise exec -- pnpm`.
- `pnpm check` runs everything: formatting, lint, tests, both builds and the browser tests. It must pass
  before a commit.
- Ask before installing any tool or library.
- TypeScript stays on 6.0 until `typescript-eslint` supports 7.

## Testing

- A bug gets a test that fails before the fix. Test what the user would notice (a balance, a refusal,
  a merged result), not how the code does it.
- `src/domain/alwaysTrue.test.ts` checks on made-up histories that the figures on the Bills page agree with its rows.
  Extend it when adding a figure or a kind of record, and keep plain examples for exact numbers.
- Build records with `src/testData.ts`. Use fixed dates and no waiting. One test file per module.
- `e2e/*.test.ts`, one file for each subject, play moments from real use in the installed Chrome, through
  Playwright (`e2e/browser.ts`, and `e2e/moments.ts` for what they share), on the built app served with the
  headers of `public/_headers` (`e2e/serve.ts`). `e2e/security.test.ts` checks those headers. Keep to
  moments that matter to the user. `it.fails` marks a known fault: check that it fails for the right
  reason, and remove `.fails` with the fix.
- Look at a changed screen with `openBrowser` from `e2e/browser.ts`, also when the tests pass: they have
  missed a form that crashed.

## Git

- The repository is public. Never commit a secret, or anything private about the user.
- Each change gets a branch from an up-to-date `main`, named `feature/<short-name>`. Two at the
  same time each get their own folder (`git worktree`). Pushing one puts it online as a dev app (see
  `README.md`), so push once its checks are done, without asking. Look at the checks on GitHub before
  saying that it is done, then wait for the user's review.
- Merging is releasing: a change of `main` updates the real app once the checks pass on GitHub. So merge
  only when the user has tried the change and asks for it.
- Then the agent does the rest. There are no pull requests. Rebase onto `origin/main`, squash the branch into
  one commit whose message says what changed for the user, and push it to the branch with
  `--force-with-lease`. Once `check` passes on GitHub, push that same commit to `main`: GitHub refuses one
  that has not passed. Then delete the branch, there and here, which takes its dev app offline.
- Sign every commit (`git commit-tree` needs `-S`), or GitHub refuses it on `main`.
- Look at the release on GitHub before saying that it is done. Never run `wrangler deploy` by hand. Ask
  before pushing or publishing anything else than a feature branch.
- Never commit real financial data or backups, including in tests and screenshots.
