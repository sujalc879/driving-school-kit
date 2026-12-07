# ExecPlans

An **ExecPlan** is a design-and-execution document for one milestone or large feature. It is written so that a capable developer (or a coding agent) **with only this repository and the plan** can carry out the work and prove that it works. It is a living document: it is updated as work proceeds, not written once and forgotten.

This file explains how to write and maintain one. Follow it exactly.

## When to write one

- Every milestone in `docs/BUILD_GUIDE.md` (M0–M10).
- Any change touching more than one package, any new table, any change to auth, money, receipts, RLS or WhatsApp sending.
- Not needed for a one-file bug fix or a copy change.

## Where it lives

`docs/plans/<milestone>-<short-slug>.md`, e.g. `docs/plans/M3-school-setup.md`. Use one plan per milestone. If a milestone splits, write a plan per part and link them.

## Writing rules

1. **Self-contained.** Don't rely on earlier chats or memory. If the plan needs a fact from `docs/ARCHITECTURE.md`, restate the relevant part in your own words and give the section name. Define any term a newcomer wouldn't know (e.g. "RLS: Postgres Row-Level Security, which filters rows per school").
2. **Outcome first.** Start from what a user can do after the change, then explain how.
3. **Observable acceptance.** Acceptance criteria describe behaviour someone can check, with the exact commands and the expected output. For example: "`pnpm --filter @ds/api test -- payments` passes, including `rejects payment above balance`", or "logging in as `owner1@example.test` on the web shows today's 4 classes". "Code compiles" is not acceptance.
4. **Prose over checklists.** Checklists are allowed only in the Progress section.
5. **Decide and record.** When something is ambiguous, choose the option most consistent with `docs/ARCHITECTURE.md` and `AGENTS.md`, record it in the Decision Log, and carry on. Stop and ask only when the choice would contradict the architecture, add an unapproved production dependency, or be hard to undo (data loss, public API shape, security).
6. **Small, verifiable steps.** Each step leaves the repo working, with `pnpm verify` green. Prefer adding over rewriting. Note any step that's risky to repeat, and how to recover.
7. **Keep it current.** After each step, update Progress (with a timestamp) and the other living sections. If the plan changes direction, edit the plan and add a dated note at the bottom saying what changed and why.
8. Don't commit unless the user has asked you to. Otherwise leave the work uncommitted for review, and list the files touched in Progress.

## Required sections (use these headings, in this order)

```md
# <Milestone id>: <short action-oriented title>

This ExecPlan is a living document maintained per docs/PLANS.md.

## Purpose / Big Picture
What a user (owner / trainer / admin) can do after this that they couldn't before, and how to see it working.

## Progress
- [ ] (YYYY-MM-DD HH:MM IST) step … — timestamped checklist; split partly done items into done / remaining.

## Surprises & Discoveries
Unexpected behaviour, library quirks or performance findings, each with short evidence (test output, error text).

## Decision Log
- Decision: … Rationale: … Date: …

## Outcomes & Retrospective
Filled at major steps and at the end: what was achieved, what's left, lessons.

## Context and Orientation
The current state of the repo as it relates to this work: the files and modules involved (full repo-relative paths) and the relevant rules from AGENTS.md and ARCHITECTURE.md, in plain language.

## Plan of Work
The sequence of edits, in prose: which files, what to add or change, and in what order.

## Concrete Steps
The exact commands to run (with the working directory), and short expected output.

## Validation and Acceptance
How to prove it works: tests to run and their names, plus manual checks with their inputs and expected results. Include at least one test that fails before the change and passes after.

## Idempotence and Recovery
Which steps are safe to repeat, how to roll back a migration, and how to clean up a half-done state.

## Artifacts and Notes
Short excerpts that prove success: test summaries, a trimmed log, a sample API response.

## Interfaces and Dependencies
New or changed functions, types, endpoints, tables and env vars, with exact names and signatures. Any new dependency, with its justification (it must already be on the approved list in DECISIONS.md, or be flagged).
```

## Executing a plan

Once the user approves a plan (or says to proceed), carry out the steps one after another without stopping for confirmation between them. After each step, run the step's validation, then `pnpm verify`, and update Progress. When everything is done, fill in Outcomes & Retrospective and finish with the "Definition of done" summary from `AGENTS.md`.
