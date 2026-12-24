# Plan

What is next, and the decisions in force. `docs/direction.md` says what Clover is for. How each thing
works is in the code and its tests.

## Next: the first release, by 31 December 2026

- [ ] The enhancements the user still wants, one at a time. To be listed here once agreed
- [ ] Three faults that lose or misstate data, found by a review. Each needs a test that fails first:
  - Moving "Next due" onto a paid date, after it was moved and moved back, changes the real payment instead of
    being refused (`saveRecurring` takes it for the one made up when adding the bill).
  - Moving only "Next due" deletes a price already set for later due dates, as when a payment before it was
    deleted (`withNext`).
  - Saving a payment unchanged, once its bill was renamed, counts as an edit. A later import can then drop a
    real correction from the other device (`PayForm` writes the new name).
- [ ] The user tries the app on the phone, with offline use and Add to home screen
- [ ] Settle how a release works (see "Open questions")
- [ ] No more features, then one full `qa` on the finished app, and publish. Ask first

**After it:** split `src/domain/recurring.ts`, which grew long. Nothing the user sees.

**Later:** automatic sync, reminders, weekly payments, loan instalments, foreign currencies, undo for a
deletion, and keeping a half-typed form over a reload.

## Open questions

- **How a release works.** Proposed: the user says "release it" and approves the version and the notes,
  then the tag is pushed. The notes say in plain English what is different, on GitHub's Releases page.
  Only what was tried in a dev app goes out.
- **Reminders.** Clover only helps when it is opened. In January, see whether that is often enough.
- **A simpler set-aside rule.** The present one keeps what each past month asked, which made it hard to
  get right. If it breaks again, consider using only today's price, and letting the target show what a
  new price leaves short.

## Decisions

### What Clover does

- Only recurring payments.
- It never tracks where the money is kept: no account and no balance, which the user did not want to
  keep up to date by hand.
- Only what has happened is recorded, so a date after today is refused.
- Bills is the one main page. Settings, with the default buffer and backups, is behind the gear.
- Amounts cannot be hidden from someone nearby, since minimising the app does that.

### The Bills page

- From top to bottom: what to set aside this month, what was missed, what is coming. So the main figure
  never moves, and everything to pay is together.
- The green card shows what each bill asks this month, so that the bills add up to the figure. The target
  under it includes this month. Percentages were tried and dropped.
- A bill that was missed several times has one row, and one payment catches up on all of it.
- "Coming up" is for knowing what each bill costs and comparing them, and suggests nothing about setting
  aside. So its amounts per month are averages, and may differ from the green card.
- It opens on the full price, since that is what will be paid. A quiet menu beside the heading shows every
  amount per month or per year instead, and can include each bill's buffer. The percentage beside an amount
  means that it is not included yet, so it goes once it is, and the menu then says "+ buffer". Neither choice
  is remembered or changes anything else on the page. A wide switch, and a toggle of its own for the buffer,
  drew too much attention.
- What a bill asks this month is on the green card and in the bill, not on its row.
- A tap on a bill opens it on Edit, and a swipe to the left on Pay. Both are tabs of one sheet, and Save is
  for the tab in sight. A green bar marks what to pay now, missed or due this month, and hints at the swipe.

### Bills and saving

- A bill is only a plan. The next due date is worked out from its payments, so deleting one makes it due
  again. Only the next one due can be paid.
- Each bill is saved for by the end of the month before it is due, starting from its last payment, or from
  when it was added. One added late asks more a month, never less than it needs.
- Paying never changes what this month asks, also when it is late. Paying ahead pauses saving, unless
  the user chooses to save for the next one like it.
- A new price never changes what past months asked. The rest is spread over the months left, so that the
  months add up to the price. Fixing a mistake corrects the past months too.
- A price set by a payment is read from that payment, so correcting or deleting it corrects the price.
- Another amount in Pay, higher or lower, becomes the price of the next ones unless unticked, also for a
  missed bill. Several missed ones paid together leave the price alone.
- A buffer is a percentage on top of the price, in case a bill goes up. There is a default one in Settings,
  and a bill can have its own or none. It counts as if it had always been there, so adding one raises the
  target at once, and the months before are not caught up on in "Set aside this month".
- The price, Missed and Pay show the real price. What was left of a buffer is not tracked or mentioned.
- Correcting how many months a payment covers never replaces an amount typed in that edit.

### Data and backup

- An import keeps what saving would have refused, and lists it to correct. Two devices can make such
  entries without either being wrong, and refusing the file would stop the merge.
- A backup counts only once the user confirms seeing the file, since the browser never says whether it
  was saved. Entries that cannot be read are left out and named.
- The database and the backup each have a version, both 1. A backup from a newer version asks for an
  update and changes nothing.
- The real app refuses a backup from a dev app, since made-up entries cannot be taken out after a merge.

### Technical

- Hosted on Cloudflare Workers as static files: the app has storage of its own, and headers can stop it
  from connecting anywhere else.
- One Worker and one token serve the real app and the dev apps, to keep it simple. The token could replace
  the real app, so revisit this before anyone else may push.
- The address is the free `workers.dev` one. Entries belong to the address, so moving means exporting a
  backup and importing it there.
- Each feature branch is a dev app at an address that stays the same, so that it is installed once.
  Cloudflare's `wrangler preview` is in open beta. If it fails, one shared dev app is the fallback.
- The service worker is written by hand, because `vite-plugin-pwa` pulled in a package with security
  advisories.
- Browser tests use `playwright-core` with the installed Chrome, with no browser download.

## Known, for real use to judge

- A long list of bills is not folded behind "Show all".
- An amount too large to store says "enter whole rupiah" when it is whole.
- "Paid. Next due today" shows on an unpaid bill when the app stayed open since its last payment.
- In Edit bill, the figures at the top follow a changed buffer only once it is saved.
- At the largest text size (200%), Delete in a bill or a payment is off the screen, left of Cancel.
- The second of two quick taps on a bill lands in a field of the sheet that opens, and changes nothing.
- In dark, the chosen half of a switch, such as Pay and Edit, stands out less than in light.
- Typing something and undoing it still asks before leaving it.
