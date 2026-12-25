# Design

How Clover should look, feel and behave. `docs/direction.md` says what it is for. The values
themselves, such as colours and timings, are in `src/styles/`.

**In one line:** a calm, tidy plan for the bills that come back, so none of them is a surprise.

## Start from the person

Before drawing anything, name the moment: who is holding the phone, where, and what they want to know
or finish. These come up most, so they win when a screen cannot serve everything:

1. **Quick look.** "How much do I put away this month, and what is due?" One figure, no scrolling.
2. **Just paid a bill.** Standing, one hand, a few seconds. Record it and go.
3. **Sitting down.** Once a month: add a bill that came up, or fix a price.

## Tidy, not bare

- One main figure and one main action on each screen. Everything else is quieter.
- Show what most people need now, and put the rest one tap away. A tap must be visible to be found:
  no hidden gestures, and no feature that only a menu mentions. A gesture that every phone has, such as
  swiping a sheet away or a row aside, works too, beside a button that does the same.
- Bills is the one main page, with no tab bar. What is rarely needed, such as Backup, is in Settings, behind
  the gear. A new feature joins Bills, or goes one tap away. Another page needs a very good reason.
- Main actions sit in the lower half, where the thumb is, and never cover a figure.
- Fields and main buttons are 48px high, and anything else to tap at least 44px.
- What was just saved is in sight, without scrolling.
- Nothing competes for attention: no banners, badges, tips or pop-ups, unless data is at risk. The one
  exception is a short message at the top that confirms what the user just did, then goes by itself. It is
  never a tip or a reminder, and what needs an answer or a correction stays on the page.
- Rank everything on a screen: first, second and the rest. Only one thing is first. Seen blurred or very
  small, the screen must still show that order.
- When adding something, look for something to remove.

## Easy on the eye

- The most important figure is the largest. Others are clearly smaller, and few share a size.
- Figures line up on the right with digits of equal width, and always show their thousands. Charts may
  shorten them, such as 1.2M. Anything to act on is exact.
- Say what a figure means in words beside it: "Set aside this month", not a bare number.
- Plenty of space, short lists, and the long ones folded behind "Show all".
- Never alarming without cause. Being before payday is not "Overspent".

## Forms

- Ask for the least. Fill in what is safely known, such as today or the usual price.
- Never fill in a guess that would be wrong without being noticed.
- What decides the amount and the bill stays in sight above the keyboard, and is never cut short. So do the
  choices that must be made, and Save.
- A sheet with several steps or choices holds still: its top edge and first fields stay where they are
  when a choice is switched or the keyboard opens. Only Save moves, to stay above the keyboard.
- The keyboard opens by itself only where typing an amount comes first, and stays while choosing.
  Everywhere else it waits for a tap on a field.
- Never lose what was typed, and ask before discarding it.
- An error says what is wrong and what to do, next to where it happened.

## Look

- **Colour:** soft green page, white cards, one deep green card for the main figure. Green means the
  main action. Red means a problem or a deletion, never an ordinary payment. Each colour has one job, and
  one without a job goes. Colour is never the only sign: in a chart it comes with a name and a figure.
- **Contrast:** measure it, in light and dark. Text has at least 4.5:1 against what is behind it, and bars
  and icons 3:1. Colours to tell apart also differ in lightness, for someone colour-blind.
- **Shape:** rounded cards and buttons, thin lines, hardly any shadow.
- **Type:** the phone's own font. Four sizes: 14px for
  details, 16 for what is read or typed, 24 for titles, 32 for the one main figure. An amount gets
  smaller before it breaks.
- **Icons:** one simple line style, beside a word unless the meaning is obvious, such as search.
- **Light and dark** are equals. Design and check both.

## Motion

- Only to explain: where a sheet came from, which way the months went, that a tap was felt.
- Quick and soft: under half a second, and nothing waits for it. No bouncing, confetti, counting
  numbers or looping.
- None when the phone asks for less.

## Words

Plain, short and kind. Use the words a person would say to a friend.

- **Encourage, with facts.** "Car tax paid, next one in June 2027" is good news in itself. No points, streaks or
  exclamation marks, and no praise for something that did not happen.
- **One thing, one name.** A figure has the same name everywhere, and two that stand together say how they
  differ: "Set aside this month" and "Target". The same time is said the same way, never once as "this month" and once as a date.
  Beside an amount it is "per month". Only choosing how often a bill comes says "Every month".
- **Never guilt.** A missed bill says what is due and when, not that it was wrong.

## Before calling a design done

- It works for the moment it was made for, with the taps counted.
- It holds up when empty, with one entry, with hundreds, with a very long name and a very large
  amount, with an error, and with the keyboard open.
- It fits 360px wide, in light and dark.
- Someone who has not seen it can say what the screen is for within a few seconds.
