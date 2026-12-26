---
name: plan-epic
description: Turn a symptom, idea or vague feature request into a plan-grade epic on GitHub — grill the user in rounds, ground every claim in code first, recap the design as a diagram, widen scope deliberately, lock decisions D1–Dn, then write sub-issues that implement-epic can run without a separate planning pass. Use whenever the user invokes /plan-epic, says "plan an epic for…", "X is not working, let's fix it properly", or wants to turn a discussion into tickets. Not for implementing (use implement-epic / implement-issue) and not for a single small issue.
---

# Plan Epic

Output: **one epic issue + N plan-grade sub-issues** in waves, native
sub-issues, on the *Biddaloy Development* project — the exact input shape
`implement-epic` is cheapest on. The process is the one that produced Epic 16
(#637): grill → recap → design → widen → grill the plan → write.

Two cost rules shape everything below:

- **Planning tokens are cheap, re-planning is not.** A sub-issue that is
  plan-grade skips the planner entirely at run time; the implementer
  self-pre-flights it. Every minute here saves ~50k tokens per
  ticket later.
- **The chat is not the artifact.** Decisions go to a scratch file as they
  are made; bodies go to files and are created by script. Nothing important
  lives only in context, so compaction costs nothing.

## Invocation

```
/plan-epic fee generation is not working
/plan-epic academic calendar with holidays and routine
/plan-epic resume            # continue from .plan-epic-<slug>.md
```

## Mode

`/caveman ultra` for narration. The grill questions, the design recap, the
epic body and every sub-issue body stay normal and readable — the user
reviews the design *there*, and Sonnet implements from the bodies with no
other context.

`/ponytail ultra` for scope shaping. Applies to the ladder filter in Phase 3
and the reuse-vs-new question in Phase 4: cut harder, default out unless a
current requirement demands it, prefer "extend `<X>`" over "build `<Y>`"
even when the case for `<Y>` is plausible. Same rule as caveman — governs
what gets scoped, never the epic/sub-issue body text itself.

## Phase 0 — Ground before asking

Do this **before the first question**, silently, in one batch of tool calls:

1. `graphify query "<the symptom / feature area>"` and `graphify explain
   "<the main concept>"`. Read the scoped subgraph, not source files.
2. `serena` symbol lookups for the entities, services and routes it names.
3. If the input claims a bug, **verify it** — find the test or the code path
   and confirm the behaviour. Half of "X is not working" is a model problem,
   not a bug, and the whole epic shape depends on which.
4. `gh issue list --search "<keywords>" --state all --json number,title`
   and `ls docs/architecture/` — find the prior epic or doc that already
   covers this area. Read only the one that matches.

Write what you found to the scratch file (below) under **Verified today**,
with `file:line`. Facts are looked up, never asked.

## Scratch file — `.plan-epic-<slug>.md`

Repo root, excluded via `.git/info/exclude` (same idempotent `grep -qxF ||
echo >>` line `implement-epic` uses). Write it at the end of Phase 0 and
after **every** round. It is the resume contract and the source for the epic
body; the conversation is expendable.

```markdown
# plan-epic: <slug>   status: grilling | design | widen | final-grill | writing | done
Input: <the user's words, verbatim>

## Verified today (<date>)
- <fact> — <file:line>

## Scenario (what the user actually wants)
1. …

## Decisions
D1 <decision> — chosen over <alternative> because <one line>
D2 …

## Building blocks
| block | owns | new / changed |

## Open questions
- …

## Out of scope (with why)
- …
```

## Phase 1 — Grill in rounds

Invoke the `grilling` skill on the input. Constraints on top of it:

- **≤5 questions per round**, each with a recommended answer and the
  tradeoff in one line. Numbered so the user can answer `1a 2b 3 yes`.
- Ask only **decisions**. If a question could be answered by reading code,
  answer it yourself first (Phase 0 rule) and state it as a fact.
- When the user picks against your recommendation, take it without
  friction and write it as `Dn … chosen over … because …`. That line is the
  point; it is what stops an implementer relitigating it.
- When the thread wanders — you feel it as "this is getting messy" — stop
  the round, write **Scenario** as a numbered list of what was originally
  wanted, name the detour and drop it explicitly, then re-derive the next
  questions from the scenario.
- A round ends when every question is answered or deferred to **Open
  questions**. The phase ends when a round produces no new decision.

### The UX round (mandatory, last round of Phase 1)

Before Phase 1 ends, run one round on UX using
`docs/architecture/15-ux-principles.md` and `docs/architecture/21-ui-patterns.md`
(read both in Phase 0 whenever the epic has a screen). **UX is the highest
priority of every epic with a screen:** a school office worker or guardian must
finish the main job without help, on the first try, in plain words. A design that
is technically clean but needs training is not done. Ask, with a recommendation each:

0. **Easiest path first** — name the main job in one sentence the user would say
   ("see how many students by class"), then the shortest path to it (ideally: open
   → answer already shown, or two clicks from a screen they already use). That path
   is built in the earliest wave that has screens; power features (blank-page
   builders, multi-step wizards, advanced options) come later, behind it. Prefer
   starting from something ready (a template, a copy, the current list's filters)
   over starting blank, and good defaults over questions.
1. **Placement** — where does each screen live in the nav tree (§3), and which
   detail tabs / sub-items does it add? Nothing new is top-level without a job.
2. **Keyboard path** — the primary task, mouse-free, from nav to done.
3. **Palette actions** — which operations register in the `Ctrl+K` Action
   registry (kind: modal / navigate / inline; context prefill).
4. **Breadcrumb shape** and `document.title` for each route.
5. **Empty, loading, error states** and the phone layout of each list/detail.
6. **Shape and patterns** — the page shape of each screen (list / detail / form /
   wizard), the container of each task (page, full-page modal or dialog —
   `21-ui-patterns.md` §3), and the kit patterns it uses by name. A pattern the
   kit lacks is a shared-component ticket first, never a one-off in a route file.

7. **User guide** — which guide pages (`docs/user-guide/{bn,en}`) change, and
   which fields need (?) help text (i18n `help.*` keys).
8. **Plain words** — the Bangla-first glossary for the epic: every term a user
   sees, with the Bangla word, the English word and the jargon it replaces. No
   developer or BI terms on screen (entity, dimension, measure, payload, sync…).
   Errors say what to do, next to the control that caused them.
9. **Usability test** — 3–5 real tasks in the user's own words, who tests them
   (2–3 real school staff or guardians, not developers), and the targets
   (done unaided; a time per task). Mockups are fixed until they pass.

Write the answers into `## UX requirements` (see Phase 5). Skip the round only
for epics with no UI, and say so in the epic body.

## Phase 2 — Design recap

One message, plain language, for review here rather than in code:

- A Mermaid diagram (`flowchart` for shape, `sequenceDiagram` for a flow,
  `erDiagram` for a data model — pick one, not all three).
- A **building blocks** table: block · what it owns · new / changed / kept.
- The invariants the design must keep (tenant isolation, money-tier
  behaviour, idempotency, whatever applies) — each in one line.
- The decisions so far, by number, in one line each.

Ask for one of: approve / change / "not what I meant". Iterate the diagram,
not prose. Save to the scratch file.

## Phase 3 — Widen deliberately

One pass, one message: *"Anything else that should ride along?"* — but you
propose, the user picks:

- Grouped by area, **cheap-now / expensive-later first** (a column the
  migration should add now, an enum the shared package should carry now, a
  permission that costs one line today and a data fix in six months).
- Each item: one line, a size (S/M/L), and **in / out** as your
  recommendation.
- The user pulls items in or leaves them. Each *out* goes to **Out of
  scope** with its reason so the next epic doesn't re-ask.

**Ponytail filter, before you propose the list.** Run every candidate item
through the ladder's first two rungs and drop what fails silently — don't
even surface it:
- Rung 1 — does this need to exist at all, or is it speculative ("while
  we're at it", a config knob for a value that never changes, an extension
  point nobody asked for)? If speculative, it never makes the list.
- Rung 2 — is there already an entity/service/pattern in the codebase that
  covers it? If so, propose "extend `<X>`" not "build `<Y>`".
- If a widen item is deliberately deferred rather than dropped (real need,
  wrong epic), write it to **Out of scope** with a `ponytail:`-style note —
  the ceiling that makes it out of scope now and the trigger that brings it
  back in (e.g. `ponytail: single-tenant payee only, generalize when a
  second payee type is requested`).

## Phase 4 — Final grill on the plan

Invoke `grilling` on the scratch file itself, ~10 questions, targeted at
**calls you made that the user hasn't**: defaults you assumed, orderings you
chose, names you picked, anything a reviewer would ask "why". Fold every
answer into a numbered decision. After this the decision list is **final** —
sub-issues cite them by number and never restate them.

**Ponytail pass, one question in this round:** for each building block or
sub-issue that adds a new abstraction (new service, new table, new config
surface, new interface) — could it instead extend something that already
exists? Push the answer into a decision (either "new, because `<X>`" or
"extend `<Y>` instead"), don't leave it implicit.

## Phase 5 — Write the epic and sub-issues

### Epic body — `plan/epic.md` in a temp dir

```markdown
# Epic <N> — <title>

## Goal
## What is wrong today (verified <date>)      ← from Verified today, with file:line
## Building blocks                           ← the table from Phase 2
## Waves                                     ← Mermaid flowchart, one node per wave, edges = depends-on
## Decisions                                 ← D1–Dn, final, one line each
## Invariants
## Screens                                   ← only if UI; which shell / pattern each screen reuses
## Usability test        ← tasks, participants, targets, the test ticket, which screen tickets wait for it
## UX requirements       ← easiest path first, then per screen: tree path, keyboard path, palette actions, breadcrumb, empty/error states, phone layout (15-ux-principles §8)
## Backup & restore coverage ← entities added → workbook tab + round-trip test + seed rows, and the ticket that does it
## User guide coverage    ← feature → guide page (bn+en) → ticket; removed features → page removed (docs/architecture/39-user-guide.md)
## Demo seed coverage     ← every table/column added or changed → which demo-seed slice covers it (or DEMO_SEED_EXEMPT + reason), and the ticket (docs/architecture/22-demo-seed.md)
## No-silent-gaps checklist ← route manifest · nav tree · action registry · i18n en+bn · workbook tab · seed — each with its ticket
## Review tier overrides                     ← optional explicit money-tier list; otherwise implement-epic's path rule applies
## Out of scope
```

### Sub-issue bodies — `plan/<wave>-<seq>-<slug>.md`

Every body **must** carry all of these sections, in this order. This is the
contract that makes it plan-grade; a missing heading sends it to the Opus
planner at run time and wastes everything above.

```markdown
## Goal
one sentence — what "done" means
## Files
- server/src/modules/fees/wallet.service.ts (new)
- shared/src/enums/fee.ts
## Steps
1. …ordered, concrete, names the existing thing to clone…
## Tests
- <file>: <cases>
## Acceptance
- [ ] …
Wave: <N>   Decisions: D3, D7   Depends on: #<n> (or "—")
```

Slicing rules — these are what make `implement-epic` run without conflicts:

- **Every epic with a user-visible change carries a user-guide ticket in its
  last wave** (Recipe R1 per feature it adds or changes; remove the pages of
  removed features).
- **Sonnet-low sized**: one lane of work, ≤ ~15 files, one afternoon. If you
  can't write `## Steps` without a paragraph of reasoning, split it.
- **File-disjoint inside a wave.** Two tickets in one wave never name the
  same file. If they must, they are one ticket or two waves.
- **`shared/` is touched by exactly one ticket per epic**, in wave 1.
- **Hot paths are one ticket each per wave**: `server/src/migrations/**`,
  `ui/src/api/schema.d.ts`, `client-admin/src/routeTree.gen.ts`,
  `ui/src/hooks/**`, `ui/src/i18n/locales/**`.
- **Every wave ends with a wave-close ticket**: seed data, api-types
  regeneration, e2e for that wave's screens. Wave N+1 depends on it.
- **Every schema change ships demo-seed data.** A wave that adds or changes a
  table or column carries a demo-seed slice step: in that wave's close ticket,
  or in its own ticket when the story is big. Name the slice file
  (`server/src/scripts/demo-seed/slices/<area>.ts`), the rows the demo school
  needs, and which demo login card sees them. Follow the safety rules in
  `docs/architecture/22-demo-seed.md`. The dev seed (`yarn seed`) is extra,
  and only when e2e needs it. Phase 0 checks the epic's tables against the
  slice list; Phase 3 never offers "skip demo data" as an *out* item.
- **Money-tier tickets** (migrations, fees/invoices/reports/auth internals,
  anything that deletes or bulk-mutates tenant data) get their own line in
  the epic's *Review tier overrides* so nobody has to infer it later.
- **Every epic with a new or reworked screen carries a usability-test ticket**
  in a wave before its first screen ticket: clickable mockups from the kit, the
  UX-round tasks run with 2–3 real users, findings and glossary written to
  `docs/ux-research/<epic>-*.md`, mockups fixed until every task passes unaided.
  Every screen ticket depends on it and has an acceptance line naming the task it
  must pass on the built screen. Tickets that render user-visible text also
  assert that no glossary "never say" term appears.
- **A ticket with a screen carries a mockup** built from the kit in
  `.claude/skills/redesign-page/` (steps 3–5 of that skill): desktop 1440 px and
  phone 390 px screenshots in the body, and steps that say "use `<X>` from
  `@biddaloy/ui`".
- **Many screens at once?** Follow `21-ui-patterns.md` §12: shared `ui/` work in
  foundation tickets, each page in its own ticket that touches only its route
  files and locale namespace, shared needs decided before tickets are created,
  lanes verified file-disjoint by script.
- **`## Steps` names the existing thing to clone** — a component, a service,
  a test file — by path. Sonnet copies well and invents badly.
- **Safety net first.** An epic that changes guards, JWT, roles or who can
  reach a route starts with a Wave 0.0 safety net — the route-status snapshot
  gate, the post-deploy smoke script, and a full `ci:local` on Node 24 at
  every wave-close — before any ticket changes behaviour. Epic 75 is the
  model (`docs/architecture/08-security.md` → "Security rules").
- **Reachability is money-tier.** Every ticket that changes who can reach a
  route is money-tier and updates `server/src/route-status.snapshot.txt` in
  the same ticket (Rule 20).
- **Write the learning.** Every wave-close ticket has a "write the learning"
  step that appends dated bullets (surprise — cost — fix — rule candidate) to
  the doc that owns the area.
- **Fail open or fail closed, per dependency.** Every dependency the epic
  touches (Redis, the DB, an outside provider) gets an explicit fail-open or
  fail-closed decision in the D-list, and a boot-time check when it fails
  closed (Rule 15, #2476).
- Never restate a decision in a body; cite `Dn`. Never describe the whole
  epic in a body; it has `Wave:` and `Depends on:` and that is enough.

### Create everything in one command

Write the files, then:

```bash
.claude/skills/plan-epic/scripts/create-epic.sh plan/ --project 2
```

It creates the epic, creates each sub-issue, links them as **native**
sub-issues, adds all of them to the project, and prints `number|title|url`
lines. Paste the printed table into the scratch file and mark it `done`.
The script sets no label or milestone. Set both on every issue it created
(`gh issue edit <n> --add-label <label> --milestone "<milestone>"`), per the
Issue rule in CLAUDE.md.
Do not create issues one `gh` call at a time in chat.

**If the input was an existing epic issue** (e.g. `/plan-epic …/issues/814`),
the script still creates a *new* epic issue — it cannot update one in place.
After it runs: `gh issue edit <original> --body-file plan/epic.md`, re-parent
every sub-issue onto the original (`gh api -X DELETE
repos/<o/r>/issues/<new>/sub_issue -F sub_issue_id=<id>` then `gh api -X POST
repos/<o/r>/issues/<original>/sub_issues -F sub_issue_id=<id>` — `-F`, not
`-f`, the id is an integer), then close the new duplicate with a comment
pointing at the original. Do this every time, not only when asked.

## Phase 6 — Hand off

Print the epic URL, the wave table, and the exact next command:

```
/implement-epic <N>            # runs all waves
/implement-epic <N> --only w1  # first wave only
```

Then save what was *surprising* to memory (the reframe, an overridden
recommendation, a deferred item with its context) — not the plan itself,
which is on GitHub.

## Rules that hold throughout

- Never ask something you could look up. Never state as fact something you
  didn't look up.
- Never let a decision live only in chat — scratch file first, then the epic
  body.
- Never write a sub-issue without all five sections; never let two tickets in
  a wave share a file; never let two tickets touch `shared/`.
- Never plan a user-visible epic without a user-guide ticket in its last wave
  and its line in **User guide coverage**.
- Never plan a table or column without its demo-seed slice ticket (or a
  `DEMO_SEED_EXEMPT` reason) and its line in **Demo seed coverage**.
- Never create issues before Phase 4 is done — editing forty bodies after a
  late decision costs more than the whole grill.
- Never plan a screen whose main job takes more than a few clicks when a shorter
  path exists, and never build the power-user path before the easy one.
- Never write an epic with a screen without the usability-test ticket and its
  glossary.
- Never write an epic with a screen without the UX round and the three UX/coverage
  sections; never add a route, entity or action without the registry guard that
  would catch it missing (`15-ux-principles.md` §2). A new screen may be wrong; it
  can never be unchecked.
- Batch tool calls: all of Phase 0 in one message; all body files written in
  one message; one script run to create.
