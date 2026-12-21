# Tangent verification map

Use [verify](../SKILL.md) from the project root. Run `npm run smoke -- --proof` once to exercise the full sequence. Each recipe names actions in [tests/smoke.mjs](../../../../tests/smoke.mjs). The steps share one synthetic chat and build on each other.

## Starting state

Require a passing doctor, **Designing Tangent**, **Local demo**, and the five original branches **Product vision**, **Interface**, **Platform**, **Navigation** and **Providers**. Interface is active. The sample already contains one merge from Interface into Platform. The driver creates all later prerequisites.

## Features

| Journey | Key evidence |
| --- | --- |
| [Tabs and branch map](navigation.md) | Opening view, narrow drawer, restored reading position |
| [Branching and source jumps](branching.md) | Selection, quoted draft, source highlight and request cutoff |
| [Merging discussions](merges.md) | Draft, sent merge, incremental range, reverse merge and frozen source |
| [Source permissions and settings](permissions.md) | Appearance, permission dialog, request history and key storage |
| [Chats and persistence](chats.md) | Saved chat, restored draft and fresh chat |

## Proof rules

Inspect the relevant trace and numbered captures in the printed directory. Pair mutations with the saved state or recorded requests. Run every entry point listed for the behavior you claim. Record failures and skipped paths separately. If the fixture loses a required message, fail the journey and document the missing precondition in its Gotchas section.
