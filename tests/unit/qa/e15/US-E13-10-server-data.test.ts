// QA US-E13-10 (account.delete): DATA COMPLETENESS (AC3-AC5), REPEATABILITY (AC7) and CONCURRENCY, derived from the story and the data
// contract (docs/ba/data-contract.md section 14: accounts, members, records, invites, proxyLimits, inviteAttempts, syncLimits).
// Defect IDs (E13D-xx) are listed in tests/reports/qa-e13-delete-account.md. Open defects are `test.fails`.
import { describe, expect, it, test } from 'vitest';
import { accountKey } from '../../../../server/core/hosted-policy.ts';
import type { SyncDb, SyncTx } from '../../../../functions/src/sync/types.ts';
import type { SyncDeps } from '../../../../functions/src/sync/service.ts';
import { path } from '../../../../functions/src/sync/store.ts';
import { createFamilyOf, familyOfTwo, fixtureEnvelopes, makeRig, UID1, UID2, UID3, type Rig } from './qa-rig.ts';

const WORD = '削除する';
const env = fixtureEnvelopes();
const profile = env['profile_profile']!;
const menu = env['menu_2026-11']!;
const proxyDoc = (uid: string): string => `proxyLimits/${accountKey(uid)}`;
const perAccount = (uid: string): string[] => [path.account(uid), proxyDoc(uid), path.attempts(uid), path.limits(uid)];
const docsJson = (rig: Rig): string => JSON.stringify([...rig.db.docs.entries()].sort(([a], [b]) => (a < b ? -1 : 1)));

function seedOwn(rig: Rig, uid: string): void {
  rig.db.seed(proxyDoc(uid), { extract: { hour: [1], dayKey: '2026-11-10', dayCount: 1 } });
  rig.db.seed(path.attempts(uid), { fails: [1] });
  rig.db.seed(path.limits(uid), { windowStart: 1, writes: 1 });
}
const del = (rig: Rig, uid: string, deps?: SyncDeps) => rig.call('account.delete', uid, { confirmation: WORD }, {}, deps);

/** Residue of a uid: every stored document that names it (path or JSON), split into allowed (record authorship) and the rest. */
function residue(rig: Rig, uid: string): { authorship: string[]; other: string[] } {
  const hits = rig.db.mentioning(uid);
  const isRecord = (p: string): boolean => /^families\/[^/]+\/records\//.test(p);
  return { authorship: hits.filter(isRecord), other: hits.filter((p) => !isRecord(p)) };
}

describe('US-E13-10/AC3 the last member: nothing of the account or the family remains', () => {
  it('US-E13-10/AC3 every Firestore path of the account (index, member, family, records, invites of every state, proxy counter, attempts, limits) is gone', async () => {
    const rig = makeRig();
    const fam = await createFamilyOf(rig, UID1);
    await rig.ok('records.push', UID1, { records: [profile, menu] });
    await rig.ok('invite.create', UID1);
    await rig.ok('invite.create', UID1); // the first one is cancelled, the second is active
    await rig.ok('records.push', UID1, { records: [{ ...menu, updatedAt: '2026-11-10T11:00:00+09:00', updatedAtMs: Date.parse('2026-11-10T11:00:00+09:00') } as never] }).catch(() => undefined);
    seedOwn(rig, UID1);
    rig.db.seed('families/other-unrelated', { status: 'active' }); // a neighbour that must stay
    expect((await del(rig, UID1)).body).toMatchObject({ ok: true, deleted: true });
    expect(rig.db.mentioning(UID1)).toEqual([]);
    expect(rig.db.mentioning(fam)).toEqual([]);
    for (const p of perAccount(UID1)) expect(rig.db.get(p), p).toBeUndefined();
    expect(rig.db.paths('invites')).toEqual([]);
    expect(rig.db.get('families/other-unrelated')).toBeDefined();
    expect(rig.authDeleted).toEqual([UID1]);
  });

  it('US-E13-10/AC3 a tombstone and a large record set of the family are removed too (more than one bulk chunk)', async () => {
    const rig = makeRig();
    const fam = await createFamilyOf(rig, UID1);
    for (let i = 0; i < 620; i += 1) rig.db.seed(`families/${fam}/records/bulk_${i}`, { kind: 'x', key: String(i), updatedBy: UID1, seq: i + 2, bytes: 10 });
    await del(rig, UID1);
    expect(rig.db.mentioning(fam)).toEqual([]);
    expect(rig.db.paths('families')).toEqual([]);
  });

  it('US-E13-10/AC3 the family of the deleted account is not readable or writable by anyone afterwards (a removed uid and a stranger are refused)', async () => {
    const rig = makeRig();
    await familyOfTwo(rig);
    await del(rig, UID1);
    await del(rig, UID2);
    for (const uid of [UID1, UID2, UID3]) {
      expect((await rig.call('records.pull', uid, { cursor: 0 })).status).not.toBe(200);
      expect((await rig.call('records.push', uid, { records: [profile] })).status).not.toBe(200);
    }
  });
});

describe('US-E13-10/AC4 not the last member', () => {
  it('US-E13-10/AC4 the other member keeps the family, the shared records, the access, the count; the leaver and own per-account documents are gone', async () => {
    const rig = makeRig();
    const fam = await familyOfTwo(rig);
    await rig.ok('records.push', UID1, { records: [profile] });
    await rig.ok('records.push', UID2, { records: [menu] });
    seedOwn(rig, UID1);
    seedOwn(rig, UID2);
    const keep = JSON.stringify([rig.db.get(path.account(UID1)), rig.db.get(`families/${fam}/members/${UID1}`), rig.db.get(proxyDoc(UID1)), rig.db.get(path.attempts(UID1)), rig.db.get(path.limits(UID1))]);
    expect((await del(rig, UID2)).status).toBe(200);
    for (const p of perAccount(UID2)) expect(rig.db.get(p), p).toBeUndefined();
    expect(rig.db.get(`families/${fam}/members/${UID2}`)).toBeUndefined();
    expect(rig.db.get(`families/${fam}`)).toMatchObject({ status: 'active', memberCount: 1 });
    expect(JSON.stringify([rig.db.get(path.account(UID1)), rig.db.get(`families/${fam}/members/${UID1}`), rig.db.get(proxyDoc(UID1)), rig.db.get(path.attempts(UID1)), rig.db.get(path.limits(UID1))])).toBe(keep);
    const pulled = (await rig.ok('records.pull', UID1, { cursor: 0 })) as { envelopes: Array<{ kind: string }> };
    expect(pulled.envelopes.map((e) => e.kind).sort()).toEqual(['menu', 'profile']); // both parents' records stay: they are the family's
    expect((await rig.call('records.push', UID1, { records: [profile] })).status).toBe(200);
    // the family can take a new member again (the seat is free)
    const { code } = await rig.ok('invite.create', UID1);
    await rig.ok('invite.redeem', UID3, { code, consentVersion: 1 });
    expect(rig.db.get(`families/${fam}`)).toMatchObject({ memberCount: 2 });
  });

  // E13D-D02 (P3): the invite documents keep the uid of the deleted account (`usedBy`, `createdBy`) after the account is deleted.
  // AC4 says "the parent's own records ... are deleted"; a uid is the one identifier the account had. Record authorship (`updatedBy`)
  // is accepted as an observation (E13D-O02) because the family's records keep their winner stamp.
  test('E13D-D02 after a non-last member deletes the account, no document other than record authorship names the uid (invite usedBy/createdBy remain)', async () => {
    const rig = makeRig();
    await familyOfTwo(rig); // UID1 created the invite, UID2 redeemed it
    await rig.ok('records.push', UID2, { records: [menu] });
    await del(rig, UID2);
    expect(residue(rig, UID2).other).toEqual([]);
  });

  test('E13D-D02 the creator of an invite that leaves leaves no uid or valid code behind (an active invite created by the deleted account)', async () => {
    const rig = makeRig({ maxMembers: 3 });
    await createFamilyOf(rig, UID1);
    const first = await rig.ok('invite.create', UID1);
    await rig.ok('invite.redeem', UID2, { code: first.code, consentVersion: 1 });
    await rig.ok('invite.create', UID1); // active, created by UID1
    await del(rig, UID1);
    expect(residue(rig, UID1).other).toEqual([]);
  });

  it('US-E13-10/AC4 OBSERVATION E13D-O02 the deleted member\'s record authorship (updatedBy) stays on shared records; the records themselves are the family\'s and stay', async () => {
    const rig = makeRig();
    await familyOfTwo(rig);
    await rig.ok('records.push', UID2, { records: [menu] });
    await del(rig, UID2);
    const r = residue(rig, UID2);
    expect(r.authorship).toHaveLength(1);
  });

  it('US-E13-10/AC4 OBSERVATION E13D-O03 (changed by the D02 fix) an invite created by the leaving member is deleted with the account; the family can create a new one', async () => {
    const rig = makeRig({ maxMembers: 3 });
    const fam = await createFamilyOf(rig, UID1);
    const first = await rig.ok('invite.create', UID1);
    await rig.ok('invite.redeem', UID2, { code: first.code, consentVersion: 1 });
    const second = await rig.ok('invite.create', UID1);
    await del(rig, UID1);
    expect((await rig.call('invite.redeem', UID3, { code: second.code, consentVersion: 1 })).status).toBe(400);
    const fresh = await rig.ok('invite.create', UID2);
    const joined = await rig.call('invite.redeem', UID3, { code: fresh.code, consentVersion: 1 });
    expect(joined.status).toBe(200);
    expect(joined.body['familyId']).toBe(fam);
  });

  it('US-E13-10/AC4 both parents delete, in either order: the family and every per-account document are gone', async () => {
    for (const order of [[UID1, UID2], [UID2, UID1]] as const) {
      const rig = makeRig();
      await familyOfTwo(rig);
      await rig.ok('records.push', UID1, { records: [profile] });
      for (const u of order) seedOwn(rig, u);
      for (const u of order) expect((await del(rig, u)).status).toBe(200);
      expect(rig.db.paths('families', 'invites')).toEqual([]);
      for (const u of order) for (const p of perAccount(u)) expect(rig.db.get(p), p).toBeUndefined();
      expect(rig.db.docs.size).toBe(0);
    }
  });
});

describe('US-E13-10/AC5 no family, odd states', () => {
  it('US-E13-10/AC5 account with no documents at all: 200, nothing is created, the sign-in is deleted', async () => {
    const rig = makeRig();
    const r = await del(rig, UID3);
    expect(r.status).toBe(200);
    expect(rig.db.docs.size).toBe(0);
    expect(rig.authDeleted).toEqual([UID3]);
  });

  it('US-E13-10/AC5 an index entry whose family document is missing: deleted without error, nothing else touched', async () => {
    const rig = makeRig();
    rig.db.seed(path.account(UID3), { status: 'member', familyId: 'ghost-family' });
    seedOwn(rig, UID3);
    rig.db.seed('families/real', { status: 'active', memberCount: 1 });
    expect((await del(rig, UID3)).status).toBe(200);
    expect(rig.db.docs.has('families/real')).toBe(true);
    expect(rig.db.mentioning(UID3)).toEqual([]);
    for (const p of perAccount(UID3)) expect(rig.db.get(p), p).toBeUndefined();
  });

  it('US-E13-10/AC5 an index entry whose member document is missing (family exists): deleted without error; the family is left as it was', async () => {
    const rig = makeRig();
    const fam = await createFamilyOf(rig, UID1);
    rig.db.seed(path.account(UID3), { status: 'member', familyId: fam });
    const before = JSON.stringify(rig.db.get(`families/${fam}`));
    expect((await del(rig, UID3)).status).toBe(200);
    expect(JSON.stringify(rig.db.get(`families/${fam}`))).toBe(before);
    expect(rig.db.get(path.account(UID3))).toBeUndefined();
  });

  it('US-E13-10/AC5 a malformed index entry (no familyId, wrong status type, junk fields) is treated as no family and removed', async () => {
    for (const junk of [{ status: 'member' }, { status: 'member', familyId: '' }, { status: 7 }, { foo: 'bar' }, { status: 'deleting', familyId: 5 }]) {
      const rig = makeRig();
      rig.db.seed(path.account(UID3), junk as never);
      expect((await del(rig, UID3)).status, JSON.stringify(junk)).toBe(200);
      expect(rig.db.get(path.account(UID3))).toBeUndefined();
    }
  });

  // E13D-D03 (P3): the account says `member` of a family whose document says `deleting` (a state a crashed or half-finished
  // family delete can leave for a second member in theory; the API writes `ended` for the others in the same transaction, so this is
  // not reachable today). The deletion then refuses with MEMBERSHIP_ENDED forever and the person can never delete the account in the app.
  test('E13D-D03 an index entry of status member pointing at a family in `deleting` state can still be deleted (not stuck on MEMBERSHIP_ENDED)', async () => {
    const rig = makeRig();
    const fam = await familyOfTwo(rig);
    rig.db.seed(`families/${fam}`, { ...rig.db.get(`families/${fam}`)!, status: 'deleting' });
    const r = await del(rig, UID2);
    expect(r.status).toBe(200);
  });

  it('US-E13-10/AC5 a `deleting` marker from an interrupted family delete: the retry finishes the family and the account', async () => {
    const rig = makeRig();
    const fam = await createFamilyOf(rig, UID1);
    await rig.ok('records.push', UID1, { records: [profile] });
    rig.db.seed(`families/${fam}`, { ...rig.db.get(`families/${fam}`)!, status: 'deleting' });
    rig.db.seed(path.account(UID1), { status: 'deleting', familyId: fam });
    seedOwn(rig, UID1);
    expect((await del(rig, UID1)).status).toBe(200);
    expect(rig.db.docs.size).toBe(0);
  });

  it('US-E13-10/AC5 the deleted uid can start again from nothing only by signing up as a new Auth user: no `ended` or other marker is left behind', async () => {
    const rig = makeRig();
    await familyOfTwo(rig);
    await del(rig, UID2);
    expect(rig.db.get(path.account(UID2))).toBeUndefined();
  });
});

describe('US-E13-10/AC7 repeatability: a failure at any step, then a retry, ends in the same state as an uninterrupted run', () => {
  type Scenario = { name: string; build: () => Promise<{ rig: Rig; uid: string }> };
  const scenarios: Scenario[] = [
    {
      name: 'last member with records, invite, counters',
      build: async () => {
        const rig = makeRig();
        await createFamilyOf(rig, UID1);
        await rig.ok('records.push', UID1, { records: [profile, menu] });
        await rig.ok('invite.create', UID1);
        seedOwn(rig, UID1);
        return { rig, uid: UID1 };
      },
    },
    {
      name: 'second member leaves',
      build: async () => {
        const rig = makeRig();
        await familyOfTwo(rig);
        await rig.ok('records.push', UID2, { records: [menu] });
        seedOwn(rig, UID2);
        return { rig, uid: UID2 };
      },
    },
    {
      name: 'no family',
      build: async () => {
        const rig = makeRig();
        rig.db.seed(path.account(UID3), { status: 'ended', endedReason: 'left', endedAt: 'x' });
        seedOwn(rig, UID3);
        return { rig, uid: UID3 };
      },
    },
  ];

  /** A database that counts operations and can throw at the n-th one: before it runs ('before'), or after it has committed ('after', the reply was lost). */
  function flaky(rig: Rig, failAt: number, mode: 'before' | 'after'): { deps: SyncDeps; ops: () => number } {
    let n = 0;
    const inner = rig.db;
    const hit = async <T>(run: () => Promise<T>): Promise<T> => {
      n += 1;
      const me = n;
      if (me === failAt && mode === 'before') throw new Error('UNAVAILABLE');
      const v = await run();
      if (me === failAt && mode === 'after') throw new Error('UNAVAILABLE');
      return v;
    };
    const db: SyncDb = {
      runTransaction: <T,>(fn: (tx: SyncTx) => Promise<T>) => hit(() => inner.runTransaction(fn)),
      query: (c, s) => hit(() => inner.query(c, s)),
      recursiveDelete: (p) => hit(() => inner.recursiveDelete(p)),
    };
    return { deps: { ...rig.deps(), db }, ops: () => n };
  }

  for (const sc of scenarios) {
    for (const mode of ['before', 'after'] as const) {
      it(`US-E13-10/AC7 ${sc.name}: a database failure ${mode === 'before' ? 'before' : 'after the commit of'} each step, then a retry, completes with the clean end state`, async () => {
        const clean = await sc.build();
        const probe = flaky(clean.rig, 0, 'before');
        expect((await del(clean.rig, clean.uid, probe.deps)).status).toBe(200);
        const total = probe.ops();
        const endState = docsJson(clean.rig);
        expect(total).toBeGreaterThanOrEqual(2);
        for (let step = 1; step <= total; step += 1) {
          const { rig, uid } = await sc.build();
          const f = flaky(rig, step, mode);
          const first = await del(rig, uid, f.deps);
          expect(first.status, `step ${step} must fail visibly (not claim success)`).toBe(503);
          expect(first.body).toEqual({ ok: false, error: 'UNAVAILABLE' });
          expect(rig.authDeleted, `step ${step}: the Auth user is deleted last, never before a failed step`).toEqual([]);
          // the parent can still sign in and ask again (Auth user not deleted); the retry completes
          const second = await del(rig, uid);
          expect(second.status, `retry after failure at step ${step}`).toBe(200);
          expect(second.body).toMatchObject({ deleted: true });
          expect(docsJson(rig), `step ${step}`).toBe(endState);
          expect(rig.authDeleted).toEqual([uid]);
        }
      });
    }
  }

  it('US-E13-10/AC7 the Auth deletion fails (outage, quota): 503, all Firestore data already gone, retry deletes the Auth user and answers deleted:true; the error text is not leaked', async () => {
    const rig = makeRig();
    await createFamilyOf(rig, UID1);
    seedOwn(rig, UID1);
    rig.authFailNext = new Error('auth/internal-error for test-uid-001 one@example.test');
    const first = await del(rig, UID1);
    expect(first.status).toBe(503);
    expect(JSON.stringify(first.body)).not.toMatch(/test-uid|example|internal/);
    expect(rig.db.docs.size).toBe(0);
    expect(rig.authDeleted).toEqual([]);
    expect((await del(rig, UID1)).status).toBe(200);
    expect(rig.authDeleted).toEqual([UID1]);
    expect(rig.logs.join('\n')).not.toMatch(/example|test-uid/);
  });

  it('US-E13-10/AC7 the Auth port reporting an already-deleted user must resolve (contract of deleteAuthUser): a replay after full success is 200 and creates nothing', async () => {
    const rig = makeRig();
    await createFamilyOf(rig, UID1);
    await del(rig, UID1);
    const after = docsJson(rig);
    for (let i = 0; i < 3; i += 1) expect((await del(rig, UID1)).body).toMatchObject({ ok: true, deleted: true });
    expect(docsJson(rig)).toBe(after);
  });

  it('US-E13-10/AC7 the real Auth adapter treats only auth/user-not-found as done (static check of functions/src/index.ts)', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync('functions/src/index.ts', 'utf8');
    const block = src.slice(src.indexOf('deleteAuthUser'), src.indexOf('deleteAuthUser') + 400);
    expect(block).toContain("'auth/user-not-found'");
    expect(block).toContain('throw e');
    expect(block).toMatch(/deleteUser\(uid\)/);
  });
});

describe('US-E13-10 concurrency', () => {
  it('US-E13-10/AC8 two parallel calls for the same account (a double tap, two devices): both succeed, final state is clean, nothing is resurrected', async () => {
    const rig = makeRig();
    await createFamilyOf(rig, UID1);
    await rig.ok('records.push', UID1, { records: [profile] });
    seedOwn(rig, UID1);
    const [a, b, c] = await Promise.all([del(rig, UID1), del(rig, UID1), del(rig, UID1)]);
    expect([a.status, b.status, c.status]).toEqual([200, 200, 200]);
    expect(rig.db.docs.size).toBe(0);
    expect(rig.authDeleted.every((u) => u === UID1)).toBe(true);
  });

  it('US-E13-10/AC4 AC8 both members delete at the same moment: no orphan family, no residue, both answered 200', async () => {
    const rig = makeRig();
    await familyOfTwo(rig);
    await rig.ok('records.push', UID1, { records: [profile] });
    seedOwn(rig, UID1);
    seedOwn(rig, UID2);
    const [a, b] = await Promise.all([del(rig, UID1), del(rig, UID2)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(rig.db.paths('families', 'invites')).toEqual([]);
    expect(rig.db.docs.size).toBe(0);
  });

  it('US-E13-10/AC4 AC8 the other member deletes the account on another function instance exactly between the leaver\'s read and commit: consistent, nothing orphaned', async () => {
    const rig = makeRig();
    const fam = await familyOfTwo(rig);
    await rig.ok('records.push', UID1, { records: [profile] });
    let fired = false;
    const other = rig.deps();
    rig.db.beforeCommit = async () => {
      if (fired) return;
      fired = true;
      rig.db.beforeCommit = null;
      await del(rig, UID1, other);
    };
    const r = await del(rig, UID2);
    expect(r.status).toBe(200);
    expect(rig.db.mentioning(fam)).toEqual([]);
    expect(rig.db.docs.size).toBe(0);
  });

  it('US-E13-10/AC4 a record push by the remaining member while the other deletes: the push is accepted or refused cleanly, the family stays consistent', async () => {
    const rig = makeRig();
    const fam = await familyOfTwo(rig);
    const [d, p] = await Promise.all([del(rig, UID2), rig.call('records.push', UID1, { records: [profile, menu] })]);
    expect(d.status).toBe(200);
    expect(p.status).toBe(200);
    expect(rig.db.get(`families/${fam}`)).toMatchObject({ status: 'active', memberCount: 1 });
    expect(rig.db.get(`families/${fam}/members/${UID2}`)).toBeUndefined();
  });

  it('US-E13-10/AC8 a leaver\'s own pull/push in flight after the deletion is refused (no access survives)', async () => {
    const rig = makeRig();
    await familyOfTwo(rig);
    await del(rig, UID2);
    expect((await rig.call('records.push', UID2, { records: [profile] })).status).not.toBe(200);
    expect((await rig.call('records.pull', UID2, { cursor: 0 })).status).not.toBe(200);
    expect((await rig.call('membership.get', UID2)).body).toMatchObject({ status: 'none' });
  });
});

describe('US-E13-10 limits of the design (observations that are tested, not defects)', () => {
  it('OBSERVATION E13D-O04 a fresh account.delete after full success calls the Auth port again (idempotent by the adapter), a no-account replay writes nothing', async () => {
    const rig = makeRig();
    await del(rig, UID3);
    await del(rig, UID3);
    expect(rig.authDeleted).toEqual([UID3, UID3]);
    expect(rig.db.docs.size).toBe(0);
  });
});
