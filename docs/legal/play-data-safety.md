# Google Play: Data safety answers (draft, 2026-12-01)

Fill these into Play Console > App content > Data safety. Answers follow `docs/legal/privacy-policy.md`; if one changes, change both. Draft for the product owner's review; Google's wording of the form changes, so read each question as you go.

## Overview questions
- Does the app collect or share any of the required user data types? **Yes.**
- Is all of the user data collected by your app encrypted in transit? **Yes** (HTTPS everywhere; Firebase and the Cloud Functions use TLS).
- Do you provide a way for users to request that their data is deleted? **Yes**, but see "Open issue: account deletion" below before answering.

## Data types
| Play category | Collected | Shared | Purpose | Optional | Notes |
|---|---|---|---|---|---|
| Personal info > Email address | Yes | No | App functionality, Account management | No (needed to sign in) | Firebase Authentication |
| Personal info > Name | Yes | No | App functionality, Account management | Yes | Google sign-in display name; also stored in the family member record |
| Personal info > User IDs | Yes | No | App functionality, Account management | No | Firebase account ID |
| Health and fitness > Health info | Yes | No | App functionality | Yes (stored online only if the parent agrees to family sharing) | The child's allergies and diet |
| App activity > Other user-generated content | Yes | No | App functionality | Yes | Plans, decisions, menus, child profile and preferences |
| App info and performance > Diagnostics / Other | Yes | No | Fraud prevention, security, compliance | No | Usage counters (hashed account id) and server logs |
| Photos and videos, Location, Contacts, Financial info, Messages | No | | | | |
| Device or other IDs (advertising id) | No | | | | |

"Shared" = No: Google (Firebase, Cloud Functions, Firestore, Gemini) acts as a service provider processing on our behalf, which Play's definition of sharing excludes. The menu PDF goes to Gemini only after the parent's consent and contains no personal data of the family.

## Other App content declarations
- **Target audience:** adults (parents). Not directed at children, not in the Families programme.
- **Ads:** none.
- **Health app / financial features / government app:** no (it is a lunch planner; it stores allergy information but gives no medical advice).
- **Content rating:** everyone.

## Account deletion (Play policy): built 2026-12-01, pending deploy
Built as story US-E13-10: in-app "Delete account" (Settings > Account) and the public page `/account-deletion.html` (give this URL, https://mrdrah.github.io/BentoMinder/account-deletion.html, in the Data safety form). Answer "Yes" to the deletion questions only after the functions are redeployed and the feature is checked on a phone. History of the gap, kept for the record:
Play requires an app that lets people create an account to offer (a) an in-app way to delete the account and its data, and (b) a web page (its URL goes into the Data safety form) where a deletion can be requested.

**What exists today:** delete all data on the device; leave the family; delete the family's online data.
**What is missing:** deleting the sign-in account itself (the Firebase user and the `accounts/{uid}` record).

Recommended next slice: "Delete my account" in Settings (confirm, delete the family data if the last member, delete the Firebase user, wipe the device), plus a static web page `/account-deletion` with the steps and the contact address. Answer the deletion question in the form only after this slice, or the listing may be rejected.
