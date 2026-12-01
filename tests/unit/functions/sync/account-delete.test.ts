// US-E13-10 server slice: the `account.delete` operation, against the fake Firestore and a fake Auth-user port.
import { describe, expect, it } from 'vitest';
import { accountKey } from '../../../../server/core/hosted-policy.ts';
import { path } from '../../../../functions/src/sync/store.ts';
import { createFamilyOf, familyOfTwo, fixtureEnvelopes, makeRig, UID1, UID2, UID3, type Rig } from './harness.ts';

const CONFIRM = '削除する';
const env = fixtureEnvelopes();
const profile = env['profile_profile']!;

const proxyDoc = (uid: string): string => `proxyLimits/${accountKey(uid)}`;
/** Per-account records that a user may have: index, proxy counter, invite attempts, sync limits. */
const ownDocs = (uid: string): string[] => [path.account(uid), proxyDoc(uid), path.attempts(uid), path.limits(uid)];

function seedOwn(rig: Rig, uid: string): void {
  rig.db.seed(proxyDoc(uid), { extract: { hour: [1], dayKey: '2026-11-10', dayCount: 1 } });
  rig.db.seed(path.attempts(uid), { fails: [1] });
  rig.db.seed(path.limits(uid), { windowStart: 1, writes: 1 });
}
const gone = (rig: Rig, uid: string): void => {
  for (const p of ownDocs(uid)) expect(rig.db.get(p), p).toBeUndefined();
};

describe('US-E13-10 account.delete (server)', () => {
  it('US-E13-10/AC3 the last member: the family, its records, invites, markers, counters and the Auth user are all gone, reply deleted:true', async () => {
    const rig = makeRig();
    const famId = await createFamilyOf(rig, UID1);
    await rig.ok('records.push', UID1, { records: [profile, env['menu_2026-11']!] });
    await rig.ok('invite.create', UID1);
    seedOwn(rig, UID1);
    const r = await rig.call('account.delete', UID1, { confirmation: CONFIRM });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ ok: true, deleted: true });
    expect(rig.db.paths('families', 'invites')).toEqual([]);
    expect(rig.db.mentioning(famId)).toEqual([]);
    gone(rig, UID1);
    expect(rig.authDeleted).toEqual([UID1]);
  });

  it('US-E13-10/AC4 with a second member: the caller leaves, the family and the other member keep working; caller records and Auth user are gone', async () => {
    const rig = makeRig();
    const famId = await familyOfTwo(rig);
    await rig.ok('records.push', UID1, { records: [profile] });
    seedOwn(rig, UID2);
    seedOwn(rig, UID1);
    await rig.ok('account.delete', UID2, { confirmation: CONFIRM });
    expect(rig.db.get(`families/${famId}/members/${UID2}`)).toBeUndefined();
    expect(rig.db.get(`families/${famId}`)).toMatchObject({ memberCount: 1, status: 'active' });
    gone(rig, UID2);
    expect(rig.authDeleted).toEqual([UID2]);
    // the other member's access and own records are intact
    expect(((await rig.ok('records.pull', UID1, { cursor: 0 })) as { envelopes: unknown[] }).envelopes).toHaveLength(1);
    expect(rig.db.get(path.account(UID1))).toMatchObject({ status: 'member', familyId: famId });
    expect(rig.db.get(proxyDoc(UID1))).toBeDefined();
    expect(rig.db.get(path.attempts(UID1))).toBeDefined();
  });

  it('US-E13-10/AC5 an account with no family: index, counters and the Auth user are removed', async () => {
    const rig = makeRig();
    rig.db.seed(path.account(UID3), { status: 'ended', endedReason: 'removed', endedAt: 'x' });
    seedOwn(rig, UID3);
    const r = await rig.ok('account.delete', UID3, { confirmation: CONFIRM });
    expect(r).toMatchObject({ deleted: true });
    gone(rig, UID3);
    expect(rig.authDeleted).toEqual([UID3]);
    // and an account that never had any record
    expect(await rig.ok('account.delete', UID1, { confirmation: CONFIRM })).toMatchObject({ deleted: true });
    expect(rig.authDeleted).toEqual([UID3, UID1]);
  });

  it('US-E13-10/AC5 a missing or wrong confirmation text deletes nothing and never calls the Auth port', async () => {
    const rig = makeRig();
    await createFamilyOf(rig, UID1);
    seedOwn(rig, UID1);
    const before = JSON.stringify([...rig.db.docs.entries()].sort());
    for (const body of [undefined, {}, { confirmation: '' }, { confirmation: 'delete' }, { confirmation: ' 削除する' }, { confirmation: true }]) {
      const r = await rig.call('account.delete', UID1, body);
      expect(r).toMatchObject({ status: 409, body: { ok: false, error: 'CONFIRMATION_REQUIRED' } });
    }
    expect(JSON.stringify([...rig.db.docs.entries()].sort())).toBe(before);
    expect(rig.authDeleted).toEqual([]);
  });

  it('US-E13-10/AC7 a run whose Auth deletion failed is repeatable and then completes; a user already not found counts as done', async () => {
    const rig = makeRig();
    const famId = await createFamilyOf(rig, UID1);
    await rig.ok('records.push', UID1, { records: [profile] });
    seedOwn(rig, UID1);
    rig.authFailNext = new Error('auth unavailable');
    const first = await rig.call('account.delete', UID1, { confirmation: CONFIRM });
    expect(first.status).toBe(503);
    expect(rig.authDeleted).toEqual([]);
    expect(rig.db.mentioning(famId)).toEqual([]); // everything before the Auth user is already done
    const second = await rig.call('account.delete', UID1, { confirmation: CONFIRM });
    expect(second).toMatchObject({ status: 200, body: { deleted: true } });
    expect(rig.authDeleted).toEqual([UID1]);
    gone(rig, UID1);
  });

  it('US-E13-10/AC7 a retry finishes a family delete that stopped half way (status deleting)', async () => {
    const rig = makeRig();
    const famId = await createFamilyOf(rig, UID1);
    await rig.ok('records.push', UID1, { records: [profile] });
    rig.db.seed(path.account(UID1), { status: 'deleting', familyId: famId });
    rig.db.seed(path.family(famId), { ...rig.db.get(path.family(famId))!, status: 'deleting' });
    await rig.ok('account.delete', UID1, { confirmation: CONFIRM });
    expect(rig.db.mentioning(famId)).toEqual([]);
    gone(rig, UID1);
    expect(rig.authDeleted).toEqual([UID1]);
  });

  it('US-E13-10/AC8 no token and a bad token are refused with 401 and change nothing', async () => {
    const rig = makeRig();
    await createFamilyOf(rig, UID1);
    seedOwn(rig, UID1);
    const before = JSON.stringify([...rig.db.docs.entries()].sort());
    for (const headers of [{}, { authorization: 'Basic abc' }, { authorization: 'Bearer' }, { authorization: 'Bearer not-a-token' }]) {
      const r = await rig.call('account.delete', null, { confirmation: CONFIRM }, headers);
      expect(r).toMatchObject({ status: 401, body: { ok: false, error: 'UNAUTHENTICATED' } });
    }
    expect(JSON.stringify([...rig.db.docs.entries()].sort())).toBe(before);
    expect(rig.authDeleted).toEqual([]);
  });

  it('US-E13-10/AC8 a uid (or family id) in the body is ignored: only the token account is deleted', async () => {
    const rig = makeRig();
    const famId = await familyOfTwo(rig);
    seedOwn(rig, UID1);
    seedOwn(rig, UID2);
    await rig.ok('account.delete', UID2, { confirmation: CONFIRM, uid: UID1, userId: UID1, familyId: famId });
    expect(rig.authDeleted).toEqual([UID2]);
    expect(rig.db.get(path.account(UID1))).toMatchObject({ status: 'member', familyId: famId });
    expect(rig.db.get(proxyDoc(UID1))).toBeDefined();
    expect(rig.db.get(path.attempts(UID1))).toBeDefined();
    expect(rig.db.get(path.limits(UID1))).toBeDefined();
  });

  it('US-E13-10/AC8 the log lines hold no e-mail, name, uid or token, in the success and in the failing run', async () => {
    const rig = makeRig();
    await createFamilyOf(rig, UID1);
    rig.authFailNext = new Error('boom one@example.test');
    await rig.call('account.delete', UID1, { confirmation: CONFIRM });
    await rig.call('account.delete', UID1, { confirmation: CONFIRM });
    const text = rig.logs.join('\n');
    expect(rig.logs.length).toBeGreaterThanOrEqual(2);
    expect(text).toContain('op=account.delete');
    for (const secret of ['one@example.test', 'example.test', UID1, `tok-${UID1}`, 'boom', CONFIRM]) expect(text).not.toContain(secret);
  });

  it('US-E13-10/AC4 E13D-D02 the invites a leaving member created or redeemed are deleted with the account; the other member\'s invites stay; a repeat is harmless', async () => {
    const rig = makeRig({ maxMembers: 3 });
    await createFamilyOf(rig, UID1);
    const a = await rig.ok('invite.create', UID1);
    await rig.ok('invite.redeem', UID2, { code: a.code, consentVersion: 1 });
    await rig.ok('invite.create', UID2); // created by the leaver, active
    await rig.ok('invite.create', UID1); // created by the other member, active
    await rig.call('account.delete', UID2, { confirmation: CONFIRM });
    const left = rig.db.paths('invites').map((p) => rig.db.get(p)!);
    expect(left).toHaveLength(1);
    expect(left[0]).toMatchObject({ createdBy: UID1 });
    expect(JSON.stringify(left)).not.toContain(UID2);
    expect((await rig.call('account.delete', UID2, { confirmation: CONFIRM })).status).toBe(200);
  });

  it('US-E13-10/AC5 E13D-D03 a member whose family is `deleting` still gets own records and Auth user removed (no 410)', async () => {
    const rig = makeRig();
    const fam = await familyOfTwo(rig);
    rig.db.seed(`families/${fam}`, { ...rig.db.get(`families/${fam}`)!, status: 'deleting' });
    seedOwn(rig, UID2);
    const r = await rig.call('account.delete', UID2, { confirmation: CONFIRM });
    expect(r.status).toBe(200);
    gone(rig, UID2);
    expect(rig.authDeleted).toEqual([UID2]);
  });
});
