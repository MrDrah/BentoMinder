// account.delete (US-E13-10, ADR 016 addendum 2026-12-01): the caller's whole account. The uid is only the verified-token uid.
// Order (repeatable): family part (leave, or delete the family when last), own records, and the Auth user LAST, so a failure
// before the last step leaves the parent able to sign in and repeat.
import { LIMITS_COLLECTION } from '../firestore-limits.ts';
import { accountKey } from '../../../server/core/hosted-policy.ts';
import { readAccount } from './authorize.ts';
import { CONFIRM_TEXT, deleteFamily, leaveFamily } from './ops-membership.ts';
import type { SyncDeps } from './service.ts';
import { path } from './store.ts';
import { refuse, SyncError, type Caller, type Data } from './types.ts';

export async function deleteAccount(deps: SyncDeps, caller: Caller, body: Record<string, unknown>): Promise<Data> {
  if (body['confirmation'] !== CONFIRM_TEXT) throw refuse.confirmation('typed-confirmation'); // before anything is read or written
  const acct = await deps.db.runTransaction((tx) => readAccount(tx, caller.uid));
  if (acct.status === 'deleting') {
    await deleteFamily(deps, caller, body); // a retry: finishes the interrupted family delete
  } else if (acct.status === 'member') {
    try {
      await leaveFamily(deps, caller, body); // two or more members: leave; the last member: the family delete path
    } catch (e) {
      // an index entry whose family is already gone (NOT_MEMBER) or is being/has been deleted by someone else (MEMBERSHIP_ENDED):
      // nothing is left to leave; the own-records cleanup and the Auth user deletion still run (E13D-D03)
      if (!(e instanceof SyncError && (e.code === 'NOT_MEMBER' || e.code === 'MEMBERSHIP_ENDED'))) throw e;
    }
  }
  // Invite documents that name this uid: created by it, or redeemed by it (spent, so deleted rather than edited). Before the Auth
  // user goes and repeatable, so a retry still works (E13D-D02).
  for (const field of ['createdBy', 'usedBy']) {
    for (const row of await deps.db.query(path.invites, { where: { field, op: '==', value: caller.uid } })) await deps.db.recursiveDelete(row.path);
  }
  await deps.db.runTransaction(async (tx) => {
    tx.delete(path.account(caller.uid));
    tx.delete(`${LIMITS_COLLECTION}/${accountKey(caller.uid)}`);
    tx.delete(path.attempts(caller.uid));
    tx.delete(path.limits(caller.uid));
  });
  await deps.deleteAuthUser(caller.uid); // last; an already-missing user counts as done (see index.ts)
  return { deleted: true };
}
