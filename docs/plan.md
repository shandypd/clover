# Plan

What is planned, and the decisions in force. `docs/direction.md` says what Clover is for. How each thing
works is in the code and its tests.

## Next

Nothing is planned.

## Decisions

### What Clover does

- Only recurring payments, since they are easy to forget and hard to work out.
- It never tracks where the money is kept: no account and no balance, which the user did not want to
  keep up to date by hand.
- Only what has happened is recorded, so a date after today is refused.
- Bills is the one main page. Settings, with the default buffer and backups, is behind the gear.
- Amounts cannot be hidden from someone nearby, since minimising the app does that.

### The Bills page

- From top to bottom: what to set aside this month, what was missed, what is coming. So the main figure
  never moves, and everything to pay is together.
- The green card shows what each bill asks this month, so that the bills add up to the figure. The target
  under it includes this month. It shows amounts and no percentages, which do not say what to put away.
- A bill that was missed several times has one row, with what is left of all of it.
- Rows say only what is true now. What was just done is said at the top for a moment, in one way everywhere.
- A missed amount is what is left to pay, never "per month" or "per year", which is for a price.
- The payments of a bill are listed in Pay. One opens on top of the bill, to correct several in a row. Back
  in the bill, Amount is empty, or a tap on Save to be done would record a payment that was never made. A bill
  that ended has no Pay, so Edit lists them.
- "Coming up" is for knowing what each bill costs and comparing them, and suggests nothing about setting
  aside. So its amounts per month are averages, and may differ from the green card.
- It opens on the full price as billed, with the buffer of each bill that has one. A quiet menu beside the
  heading shows every amount per month or per year instead, and can leave the buffer out. The percentage
  shows beside each amount that includes it, and the menu says "+ buffer". Both choices stay until the app is
  opened again, and neither changes anything else on the page. A wide switch, or a toggle of its own
  for the buffer, would draw too much attention.
- What a bill asks this month is on the green card and in the bill, not on its row.
- A tap on a bill opens it on Edit, or on Pay when it is missed, and a swipe to the left on Pay. Both are tabs of one sheet, and Save is
  for the tab in sight. A green bar marks what to pay now, missed or due this month, and hints at the swipe.

### Bills and saving

- Each due date is a record with its own price, and a payment says how much it put towards which. So what is
  left is the price minus what was paid, and deleting a payment makes it due again. It is
  not worked out from the history of a bill, where each rare case would need a stored exception.
- Only the next one due can be paid, for one whole period or more.
- Each bill is saved for by the end of the month before it is due, starting from its last payment, or from
  when it was added. One added late asks more a month, never less than it needs.
- Paying never changes what this month asks, also when it is late. Paying ahead pauses saving, unless
  the user chooses to save for the next one like it.
- An edit of a bill is only for what is coming: its price, its due date and how often. It never changes what
  past months asked, also to fix a mistake. The rest is spread over the months left to save in, so that the
  months add up to the price. Moved into this month, none is left, and it counts only in the target.
- What was missed changes only by paying it or by correcting "Left to pay" itself, such as for a penalty. A
  correction goes to the newest one missed, and down from there. It is never set to nothing, which "Nothing
  left to pay" does as a payment that can be taken back.
- The next due date stays after what was missed or paid before it, and before one already paid.
- While a bill is ended, its months ask nothing. Ending it takes away what is due after, and once it goes on
  nothing was due in between.
- Another amount in Pay, higher or lower, becomes the price of the next ones unless unticked. A lower one
  counts as paid in full, and Pay says so. Correcting or deleting that payment corrects the price too, unless
  it was changed since. What is paid of a missed bill never changes the price.
- A missed bill is paid with any amount, at any time. It comes off what was missed, the oldest first, until
  nothing is left. What to pay each time is up to the user. It counts only for what was missed when it was
  paid, so more than what is left pays nothing ahead.
- The price in Clover is often out of date, so "Nothing left to pay" clears a missed bill for less, or for
  nothing when it was never owed.
- A buffer is a percentage on top of the price, in case a bill goes up. There is a default one in Settings,
  and a bill can have its own or none. It counts as if it had always been there, so adding one raises the
  target at once, and the months before are not caught up on in "Set aside this month".
- A missed bill counts without its buffer, also in the target, since what it cost is known by then.
- The price, Missed and Pay show the real price. What was left of a buffer is not tracked or mentioned.
- Correcting how many months a payment covers never replaces an amount typed in that edit.

### Data and backup

- An import keeps what saving would have refused, and lists it to correct. Two devices can make such
  entries without either being wrong, and refusing the file would stop the merge.
- A backup counts only once the user confirms seeing the file, since the browser never says whether it
  was saved. Entries that cannot be read are left out and named.
- A due date has the same id on every device, so that payments from two devices for one add up. One that was
  only worked out never replaces one that was edited.
- The database and the backup each have a version, both 1. A backup from a newer version asks for an
  update and changes nothing.
- The real app refuses a backup from a dev app, since made-up entries cannot be taken out after a merge.

### Technical

- Hosted on Cloudflare Workers as static files: the app has storage of its own, and headers can stop it
  from connecting anywhere else.
- One Worker and one token serve the real app and the dev apps, to keep it simple. The token could replace
  the real app, so revisit this before anyone else may push.
- Only the user changes the repository. Others can open issues, and pull requests are off.
- Merging into `main` is the release, always as one squashed commit. GitHub enforces that its checks passed,
  and the squash is up to the agent. There are no
  tags, version numbers or notes to keep. The user has tried the change in its dev app by then. The service
  worker's version is the only one, made from the built files. Consider tags if others start to use Clover,
  or changes need collecting before they go out.
- The address is the free `workers.dev` one. Entries belong to the address, so moving means exporting a
  backup and importing it there.
- Each feature branch is a dev app at an address that stays the same, so that it is installed once.
  Cloudflare's `wrangler preview` is in open beta. If it fails, one shared dev app is the fallback.
- The service worker is written by hand, because `vite-plugin-pwa` pulled in a package with security
  advisories.
- Browser tests use `playwright-core` with the installed Chrome, with no browser download.

## Known, for real use to judge

- A long list of bills is not folded behind "Show all".
- In Edit bill, the figures at the top follow a changed buffer only once it is saved.
- Typing something and undoing it still asks before leaving it.
- The bills behind "3 others" on the green card cannot be opened from there.
- Adding a bill that is already there gives no hint.
- The browser test of "Update now", which only dev apps have, failed once on GitHub and not since.
- Rare cases that would each need a rule of their own, and that an edit of the bill or its payment puts right:
  - Two payments that each set the price, both deleted, the older one first: the price of the older one stays.
  - Two devices, before they merge: one raises the price while the other pays the next due date. The difference
    shows as left to pay, and the due date after it can keep the old price.
