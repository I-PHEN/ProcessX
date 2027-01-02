# Dot plot on the owner's page

Michael, 2027-01-02: "a way to see how users are using the app, which features are they using very well". The idea is
David Lieb's dot plot (YC, "Dot Plots: How to Actually See What Your Users Are Doing"). He saw a drawing with made-up
people and said "Build it. Features, dots and each person's story, plus the missing recordings. Nothing goes live."

## What he sees on `/owner`

1. **Features**, for the last 28 days: how many of the people who came used each one, and how many used it again on
   another day.
2. **Dots**: a row for each person, a column for each day. Large dot: they used a feature. Small dot: they only looked.
   Ring: their first day. Pressing a feature lights its days and greys the others.
3. **One person's story**: pressing a row opens it, day by day, in words.
4. In the list of labs, where most people who left a story stopped.

## Rules

- A person is a signed-in account on all its devices, or one device that never signed in. A device where exactly one
  account has signed in belongs to that account, also while signed out. The same rule now counts "people" everywhere on
  the page and in the weekly email, so the numbers agree.
- People are numbered in the order they first came. No name, address or id is sent to the page.
- The owner's own visits are left out, as before.
- Opening the app, opening a lab or starting a story is not using a feature. Finishing is.
- Days are UTC, which is Ghana's time.

## New recordings

| Event | When | Kept with it |
|---|---|---|
| `story_step` | a step of a story is shown | lab, step, of |
| `part_opened` | a part, or a machine in the plant or the power station, is tapped | lab, part |
| `control_moved` | a control is moved by hand, never by Gibbs or a story | lab |
| `shift_finished` | the Shift of the Day ends | score |
| `evening_finished` | the evening at the power station ends; not the demo | minutes lit |

`story_step`, `part_opened` and `control_moved` go once a day for the same thing on one page, so a slider never floods
the counter. `first_open` and `return_visit` also say phone, tablet or laptop. No change to the database is needed.

Learn is not recorded and not in the features list: Michael left it to the session that is working on it.

Leaving is not recorded as an event: closing the tab would lose it. The last step shown, with no finish, says the same.

## Code

- `src/lib/owner/use.ts`: the features, the sums, the words of a story. No database, no browser.
- `src/lib/server/ownerStats.ts`: who a person is (`who`), and the rows for the sums.
- `src/components/owner/FeatureUse.tsx`: the picture.
- `src/lib/analytics/track.ts`: `trackOnce`.

Checked by `validate:feedback` (rules, and the real routes on a throwaway Postgres) and `scripts/playtest/owner.mjs`
(the recordings, and the page, in Chromium).
