# Epic 103: homework screens, usability test (#4470)

**Status: mockups ready, test not run yet.** Only the owner runs it. Write down only what was seen.

## Open the mockups

```bash
cd docs/ux-research/epic-103-mockups
python3 build.py
# from the repo root, once per page folder (needs network):
node .claude/skills/redesign-page/scripts/shoot.mjs docs/ux-research/epic-103-mockups/today/mockup.html
open docs/ux-research/epic-103-mockups/today/_render.html
```

Use the browser's phone view (390 px). Teachers start at `today`, guardians at `portal`.
Only the four task paths are clickable. Names are made up.

## Tasks

Say the task in these words. Do not point. Pass = done without help, under 1 minute.

| # | Say this | Start |
|---|---|---|
| 1 | আজকের দ্বিতীয় ক্লাসটি পড়ানো হয়েছে, সেটি জানান। | `today` |
| 2 | সপ্তম শ্রেণিকে একটি বাড়ির কাজ দিন। | `today` |
| 3 | আনিকার পাঠানো খাতার ছবি দেখুন। | `today` |
| 4 | আপনার সন্তানের গণিতের কাজের ছবি পাঠান। | `portal` |

## Results

| Person (role, no name) | Task | Done unaided? | Time | What confused them |
|---|---|---|---|---|

## Changes made after the test

None yet.

## Words on screen

| Bangla | English |
|---|---|
| আজ | Today |
| পড়ানো হয়েছে | Taught |
| বাড়ির কাজ দিন | Give homework |
| দেখা বাকি | To check |
| ছবি পাঠান | Send photo |
| স্কুলের নিয়ম | School default |

## Known limits of the mockups

- The staff menu and phone bottom bar come from the admin starter, so a teacher sees more items than in the real app.
- Upload and camera are not real: one tap shows the "sent" screen.
