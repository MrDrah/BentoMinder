# QA report: US-E13-10 Delete my account (independent pass, 2026-12-01)

Scope: server `account.delete`, the Settings button and dialog, the device wipe, `public/account-deletion.html`, copy consistency.
Tests were derived from the story, `docs/ba/data-contract.md`, `design/copy.md`, `docs/legal/privacy-policy.md`; only the infrastructure (fake Firestore, request-pipeline rig, `family-harness`, fake backend) is shared with the developers' tests.

## Result

Go for the feature as built, with 0 open P1/P2. 5 open P3 and 1 open P4, all with a failing-by-design test (`test.fails`) that turns red when the defect is fixed (then remove `test.fails`).

| Suite | File | Tests |
|---|---|---|
| Server security, isolation | `tests/unit/qa/e15/US-E13-10-server-security.test.ts` | 15 pass, 1 expected-fail |
| Server data, repeatability, concurrency | `tests/unit/qa/e15/US-E13-10-server-data.test.ts` | 28 pass, 3 expected-fail |
| Client (jsdom, real sync controller over FakeBackend) | `tests/unit/qa/e15/US-E13-10-client.test.tsx` | 23 pass, 1 expected-fail |
| Public page and copy consistency | `tests/unit/qa/e15/US-E13-10-public-page.test.tsx` | 10 pass, 2 expected-fail |
| E2E, real `functions/src/sync` pipeline over fake Firestore; 390 and 1280; light and dark | `tests/e2e/qa/del-account-qa.spec.ts` (config `playwright.del.config.ts`) | 12 specs x 2 projects = 24 pass |

Total: 76 unit pass + 7 expected-fail, 24 e2e pass. `npx vitest run tests/unit/qa`: 702 pass, 9 expected-fail (2 older). eslint and `npm run typecheck` clean for these files.
Placement note: the files sit in `tests/unit/qa/e15/` because `vitest.config.ts` (not mine to edit) only includes `qa/e14`, `qa/e15`, `qa/e13-email`, `qa/ui-refresh`; a new `qa/e13-delete` folder would silently not run.

## Defects

| ID | Sev | Title | Steps | Expected | Actual | Test |
|---|---|---|---|---|---|---|
| E13D-D01 | P3 | A deleted account's token stays valid for up to an hour | `createAdminVerifier` calls `verifyIdToken(token, false)` (documented as open question Q7). After `account.delete`, replay the same token on any operation | AC8 "refuses a request without a valid token": a token of a user that no longer exists is refused, so no data is re-created for a deleted uid (proxy counter on `extract`, `family.create` for an allow-listed uid) | Accepted until the token expires | `US-E13-10-server-security` `E13D-D01` **accepted P3** (Q7, ADR 016 addendum). |
| E13D-D02 | P3 | Invite documents keep the deleted account's uid | Parent 1 creates family and invite, parent 2 redeems; parent 2 deletes the account (also: leaver created the active invite while the family has room) | AC4 "the parent's own records ... are deleted": no document names the uid except record authorship | `invites/<hash>` keeps `usedBy` / `createdBy` = uid; an invite the leaver created stays active and redeemable | `US-E13-10-server-data` two `E13D-D02` tests **fixed (cycle 1)**: account.delete now deletes invites created or redeemed by the uid; tests now normal. |
| E13D-D03 | P3 | Member of a family in `deleting` state can never delete the account | Index `{member, familyId}` while `families/<id>.status = 'deleting'` (not reachable through the API today: the family delete marks other members `ended` in the same transaction; reachable only by a crash plus manual repair) | 200, account removed | 410 `MEMBERSHIP_ENDED` from `leaveFamily` (only `NOT_MEMBER` is caught) | `US-E13-10-server-data` `E13D-D03` **fixed (cycle 1)**: `MEMBERSHIP_ENDED` is caught like `NOT_MEMBER`, own records and Auth user are still removed. |
| E13D-D04 | P3 | Public page tells English readers to type the Japanese word | Open `account-deletion.html`, read the English step 3 | Names the word the English dialog asks for ("Delete", `family.typed.word`) | Says "the Japanese word 「削除する」"; the English dialog accepts only "Delete" | `US-E13-10-public-page` `E13D-D04` | fixed by the Orchestrator|
| E13D-D05 | P4 | Privacy policy section 5 still has the account-deletion placeholder | Read `docs/legal/privacy-policy.md` section 5 (ja line 39, en line 86) | Real text naming the in-app button and `account-deletion.html` | Bracketed "must exist before the Play listing goes live" placeholder | `US-E13-10-public-page` `E13D-D05` |
| E13D-D06 | P3 | Client treats `MEMBERSHIP_ENDED` as success for account deletion | Script the port to reply `membership-ended` to `deleteAccount` (the server does this in D03) | Plain error, device data kept (the account still exists) | Shared `cloudStep` returns "goal reached"; device wiped, signed out, server account and Auth user remain | `US-E13-10-client` `E13D-D06` **fixed (cycle 1)**: for account deletion the client no longer treats `membership-ended` as success. |

D03 + D06 together: the only server path to a 410 on `account.delete` is hidden by the client, so the parent is told it worked. Each alone is low risk; fixing either removes the chain. Suggested: catch any `SyncError` NOT_MEMBER/ENDED in `deleteAccount` (treat as nothing to leave) and let the client's `deleteAccount` rethrow `membership-ended`.

## Observations (not defects)

- E13D-O01: a hand-forged `accounts/<uid> = {status:'deleting', familyId:<other>}` would make `account.delete` wipe that family. Only a direct database write can plant it; rules deny all client access (checked).
- E13D-O02: record authorship `updatedBy` of the leaver stays on shared records (accepted by the brief). Records stay for the other parent.
- E13D-O03: an active invite created by the leaving member stays redeemable (the family's, not the person's). Its uid is covered by D02.
- E13D-O04: a replay for an already deleted account answers 200 and calls the Auth port again (idempotent by the adapter, `auth/user-not-found` is "done"); a no-account replay writes nothing.
- E13D-O05: the client unlocks on a lenient match (trim, NFKC, case: "　削除する " unlocks). The server is strict and the client always sends the exact constant; the English UI never asks for Japanese.
- E13D-O06: on a temporary failure the client retries by itself (1 s, 3 s, 6 s, dialog busy) before the plain error appears, so the error can take about 10 s.
- E13D-O07: "cannot be signed in again" (AC6) relies on the Firebase Auth user deletion; verified only against the fake Auth port and the adapter source.
- E13D-O08: the public page has two `h1` (one per language); axe is clean at 360 px in both themes.

## Verification matrix

| AC | Tests (name contains the ID) | Result |
|---|---|---|
| AC1 where and what it says | client: button in account card after sign-out, hidden without sync, dialog list and both cases, English copy and word, copy keys ja/en, copy.md row by row; e2e axe both themes, dialog fits viewport | pass (D04, D05 open on page/policy copy) |
| AC2 typed confirmation, Cancel | client: locked until exact word (8 wrong variants), Enter, IME composition, Cancel/Esc/backdrop change nothing and refocus the button, keyboard order and trap, offline; e2e keyboard-only journey, Esc | pass |
| AC3 last member | server: all paths gone (index, member, family, records, invites in every state, proxy counter, attempts, limits), 620 records, access refused afterwards; client: family gone, device wiped; e2e lone parent | pass |
| AC4 not last member | server: other member and records and seat intact, both delete in either order, both at once, cross-instance interleave, push in flight; client: no tombstones from the wipe; e2e second parent | pass (D02 open) |
| AC5 no family | server: no documents, ghost family, missing member doc, malformed index entries, `deleting` retry, not on allow-list; client and e2e no-family | pass (D03 open) |
| AC6 device cleaned | client: keys of the uid gone, reminders cancelled, signed out, login screen; e2e after delete Back/Forward/reload stay on login, no key of the uid left | pass (D06 open) |
| AC7 failure and repeat | server: failure injected before and after the commit of every Firestore step in 3 scenarios (18 runs) then retry equals the clean end state, Auth failure then retry, replay; client: 5 failure kinds, TypeError text hidden, wipe fails then retry without second server call, sign-out fails then retry, double tap/Enter; e2e 503s then retry | pass |
| AC8 safe by construction | server: body/query/header uid ignored, confirmation from body only, 33 wrong-word variants incl. full-width/whitespace/zero-width, no/bad/foreign/expired token, throwing verifier, unsafe uid, origin/method/route, hostile bodies, logs without uid/e-mail/word, isolation between families, concurrent calls; e2e hand-made cross-uid request refused | pass (D01 open) |
| AC9 public page | page: doctype, lang, viewport, no script/external, bilingual, mailto to the consent-text address and no other personal data, real UI labels, headings, dark colours; e2e 360 px no scroll, axe clean light and dark, no cookies or storage | pass (D04 open) |

## Not tested

Real firebase-admin (`deleteUser` error codes, `verifyIdToken` with a deleted user), real Firestore transaction contention (fake uses optimistic versions), native Android reminder cancellation (spy only), real Google/e-mail provider after deletion, the deployed page URL and the Play Data safety form, Back-button behaviour with the dialog open on a real device (only: no deletion, no error, no resumed dialog after reload).
