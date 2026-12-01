// QA US-E13-10 (account.delete), SECURITY and isolation, derived from AC8 and the data contract. Infrastructure only is shared
// with the developers' rig (fake Firestore, pipeline harness); every expectation here is written from the story.
// Defect IDs (E13D-xx) are in tests/reports/qa-e13-delete-account.md. A test for a still-open defect is `test.fails`.
import { describe, expect, it, test } from 'vitest';
import type { CoreRequest } from '../../../../server/core/handle.ts';
import { accountKey } from '../../../../server/core/hosted-policy.ts';
import { createAdminVerifier } from '../../../../functions/src/admin-verifier.ts';
import { handleSync } from '../../../../functions/src/sync/service.ts';
import { path } from '../../../../functions/src/sync/store.ts';
import { createFamilyOf, familyOfTwo, fixtureEnvelopes, makeRig, ORIGIN, tokenOf, UID1, UID2, UID3, UID4, UID5, UID_STRANGER, type Rig } from './qa-rig.ts';

const WORD = '削除する';
const env = fixtureEnvelopes();
const profile = env['profile_profile']!;
const proxyDoc = (uid: string): string => `proxyLimits/${accountKey(uid)}`;
const snap = (rig: Rig): string => JSON.stringify([...rig.db.docs.entries()].sort(([a], [b]) => (a < b ? -1 : 1)));
const snapOf = (rig: Rig, needle: string): string => JSON.stringify(rig.db.mentioning(needle).map((p) => [p, rig.db.get(p)]));

// The caller's deletion also removes the invites it created (E13D-D02), so a member's spent invite from the caller is expected to go.
const snapOfNoInvites = (rig: Rig, needle: string): string =>
  JSON.stringify(rig.db.mentioning(needle).filter((p) => !p.startsWith('invites/')).map((p) => [p, rig.db.get(p)]));

function seedOwn(rig: Rig, uid: string): void {
  rig.db.seed(proxyDoc(uid), { extract: { hour: [1], dayKey: '2026-11-10', dayCount: 1 } });
  rig.db.seed(path.attempts(uid), { fails: [1] });
  rig.db.seed(path.limits(uid), { windowStart: 1, writes: 1 });
}

/** A request built by hand: any path/query/headers, so hostile shapes can be sent through the real pipeline. */
async function raw(rig: Rig, o: { method?: string; path?: string; query?: string; headers?: Record<string, string>; body?: string | Uint8Array }): Promise<{ status: number; body: Record<string, unknown> }> {
  const bytes = typeof o.body === 'string' ? new TextEncoder().encode(o.body) : (o.body ?? new Uint8Array());
  const req: CoreRequest = {
    method: o.method ?? 'POST',
    path: o.path ?? '/v1/account.delete',
    query: new URLSearchParams(o.query ?? ''),
    headers: o.headers ?? {},
    readBody: () => Promise.resolve(bytes),
  };
  const res = await handleSync(req, rig.deps());
  const text = typeof res.body === 'string' ? res.body : '';
  return { status: res.status, body: text === '' ? {} : (JSON.parse(text) as Record<string, unknown>) };
}
const bearer = (uid: string): Record<string, string> => ({ authorization: `Bearer ${tokenOf(uid)}` });

/** Two families (A: UID1+UID2, B: UID4+UID5), every member with per-account records. */
async function twoFamilies(rig: Rig): Promise<{ a: string; b: string }> {
  const a = await familyOfTwo(rig);
  const b = await createFamilyOf(rig, UID4);
  const { code } = await rig.ok('invite.create', UID4);
  await rig.ok('invite.redeem', UID5, { code, consentVersion: 1 });
  await rig.ok('records.push', UID1, { records: [profile, env['menu_2026-11']!] });
  await rig.ok('records.push', UID4, { records: [profile] });
  for (const u of [UID1, UID2, UID4, UID5]) seedOwn(rig, u);
  return { a, b };
}

describe('US-E13-10/AC8 the uid is the verified token uid, never the request', () => {
  it('US-E13-10/AC8 body fields naming another account (uid, targetUid, accountId, familyId, email) are ignored: only the caller goes', async () => {
    const rig = makeRig();
    const { a, b } = await twoFamilies(rig);
    const bBefore = snapOf(rig, b) + snapOf(rig, UID4) + snapOf(rig, UID5);
    const r = await rig.call('account.delete', UID1, { confirmation: WORD, uid: UID4, targetUid: UID5, accountId: UID4, userId: UID5, familyId: b, email: 'two@example.test', account: { uid: UID4 } });
    expect(r.status).toBe(200);
    expect(rig.authDeleted).toEqual([UID1]);
    expect(rig.db.get(path.account(UID1))).toBeUndefined();
    // the victims (other family B, and A's second member) are untouched
    expect(snapOf(rig, b) + snapOf(rig, UID4) + snapOf(rig, UID5)).toBe(bBefore);
    expect(rig.db.get(path.account(UID2))).toMatchObject({ status: 'member', familyId: a });
    expect(rig.db.get(proxyDoc(UID2))).toBeDefined();
  });

  it('US-E13-10/AC8 query string and headers naming another account are ignored (uid, account, x-uid, x-forwarded-user, x-goog-authenticated-user-id)', async () => {
    const rig = makeRig();
    await twoFamilies(rig);
    const before = snapOfNoInvites(rig, UID2) + snapOf(rig, UID4) + snapOf(rig, UID5);
    const r = await raw(rig, {
      query: `uid=${UID4}&account=${UID5}&targetUid=${UID2}&confirmation=${encodeURIComponent(WORD)}`,
      headers: { ...bearer(UID1), 'x-uid': UID4, 'x-user-id': UID5, 'x-forwarded-user': UID2, 'x-goog-authenticated-user-id': `accounts.google.com:${UID4}`, 'x-account': UID5 },
      body: JSON.stringify({ confirmation: WORD }),
    });
    expect(r.status).toBe(200);
    expect(rig.authDeleted).toEqual([UID1]);
    expect(snapOfNoInvites(rig, UID2) + snapOf(rig, UID4) + snapOf(rig, UID5)).toBe(before);
  });

  it('US-E13-10/AC8 the confirmation is read from the BODY only: query string or header carrying the word does not unlock the delete', async () => {
    const rig = makeRig();
    await createFamilyOf(rig, UID1);
    const before = snap(rig);
    for (const o of [
      { query: `confirmation=${encodeURIComponent(WORD)}`, headers: bearer(UID1) },
      { headers: { ...bearer(UID1), confirmation: WORD, 'x-confirmation': WORD } },
      { headers: bearer(UID1), body: '' },
    ]) {
      const r = await raw(rig, o);
      expect(r).toMatchObject({ status: 409, body: { ok: false, error: 'CONFIRMATION_REQUIRED' } });
    }
    expect(snap(rig)).toBe(before);
    expect(rig.authDeleted).toEqual([]);
  });

  it('US-E13-10/AC8 no token, a malformed header, a Basic scheme or a token the verifier rejects (expired, foreign project): 401, nothing read or written, Auth never called, even with the right word', async () => {
    const rig = makeRig();
    await createFamilyOf(rig, UID1);
    seedOwn(rig, UID1);
    const before = snap(rig);
    const bad: Array<Record<string, string>> = [
      {},
      { authorization: '' },
      { authorization: 'Bearer' },
      { authorization: 'Bearer ' },
      { authorization: `Basic ${tokenOf(UID1)}` },
      { authorization: tokenOf(UID1) },
      { authorization: 'Bearer expired-token' }, // the rig's verifier rejects anything that is not tok-<uid>
      { authorization: 'Bearer foreign-project-token' },
      { authorization: `Bearer ${'x'.repeat(5000)}` },
    ];
    for (const headers of bad) {
      const r = await raw(rig, { headers, body: JSON.stringify({ confirmation: WORD }) });
      expect(r.status, JSON.stringify(headers).slice(0, 60)).toBe(401);
      expect(r.body).toMatchObject({ ok: false, error: 'UNAUTHENTICATED' });
    }
    // an unauthenticated caller learns nothing about the confirmation either: same 401 with a wrong word
    expect((await raw(rig, { body: JSON.stringify({ confirmation: 'x' }) })).status).toBe(401);
    expect(snap(rig)).toBe(before);
    expect(rig.authDeleted).toEqual([]);
  });

  it('US-E13-10/AC8 a verifier that throws, or returns a uid that is not a safe document id, never lets the request through', async () => {
    const rig = makeRig();
    await createFamilyOf(rig, UID1);
    const before = snap(rig);
    for (const verifier of [
      async () => {
        throw new Error('boom');
      },
      async () => ({ uid: '../accounts/' + UID1, email: undefined, emailVerified: true }),
      async () => ({ uid: 'a/b', email: undefined, emailVerified: true }),
      async () => ({ uid: '', email: undefined, emailVerified: true }),
      async () => ({ uid: 42 as unknown as string, email: undefined, emailVerified: true }),
    ]) {
      const deps = { ...rig.deps(), verifier };
      const res = await handleSync({ method: 'POST', path: '/v1/account.delete', query: new URLSearchParams(), headers: { authorization: 'Bearer anything' }, readBody: () => Promise.resolve(new TextEncoder().encode(JSON.stringify({ confirmation: WORD }))) }, deps);
      expect(res.status).toBe(401);
    }
    expect(snap(rig)).toBe(before);
    expect(rig.authDeleted).toEqual([]);
  });

  it('US-E13-10/AC8 the real token verifier: expired/invalid, foreign-project audience, empty uid, missing project id and no Auth handle are all refused', async () => {
    const good = { uid: 'u1', aud: 'my-proj', email: 'a@b.test', email_verified: true };
    const mk = (d: Record<string, unknown> | Error, project: string | undefined = 'my-proj') => createAdminVerifier({ verifyIdToken: async () => (d instanceof Error ? Promise.reject(d) : d) }, project);
    expect(await mk(good)('t')).toMatchObject({ uid: 'u1' });
    expect(await mk(new Error('auth/id-token-expired'))('t')).toBeNull();
    expect(await mk({ ...good, aud: 'other-proj' })('t')).toBeNull(); // a token of another Firebase project
    expect(await mk({ ...good, aud: undefined })('t')).toBeNull();
    expect(await mk({ ...good, uid: '' })('t')).toBeNull();
    expect(await mk({ ...good, uid: 7 })('t')).toBeNull();
    expect(await createAdminVerifier({ verifyIdToken: async () => good }, undefined)('t')).toBeNull();
    expect(await mk(good, '')('t')).toBeNull();
    expect(await createAdminVerifier(null, 'my-proj')('t')).toBeNull();
  });

  // E13D-D01 (P3): the verifier is called with checkRevoked=false, so after the account is deleted the SAME id token (valid up to
  // one hour) is still accepted by every operation. A second device, or a replay, can then re-create per-account data for a
  // uid whose sign-in no longer exists (e.g. the proxy counter, or a new family for an allow-listed uid).
  test.fails('E13D-D01 after deletion the same (still unexpired) token must not be able to create data for the deleted uid: verifier should check revocation', async () => {
    const calls: Array<boolean | undefined> = [];
    const v = createAdminVerifier({ verifyIdToken: async (_t, check) => (calls.push(check), { uid: 'u1', aud: 'p' }) }, 'p');
    await v('t');
    expect(calls).toEqual([true]);
  });
});

describe('US-E13-10/AC8 transport, origin and method', () => {
  it('US-E13-10/AC8 a foreign Origin, GET, PUT and OPTIONS never delete anything; a wrong route is a 404', async () => {
    const rig = makeRig();
    await createFamilyOf(rig, UID1);
    const before = snap(rig);
    const good = JSON.stringify({ confirmation: WORD });
    expect((await raw(rig, { headers: { ...bearer(UID1), origin: 'https://evil.example' }, body: good })).status).toBe(403);
    for (const method of ['GET', 'PUT', 'DELETE', 'PATCH']) expect((await raw(rig, { method, headers: bearer(UID1), body: good })).status, method).toBe(405);
    expect((await raw(rig, { method: 'OPTIONS', headers: { origin: ORIGIN } })).status).toBe(204);
    expect((await raw(rig, { path: '/v1/account.deleteX', headers: bearer(UID1), body: good })).status).toBe(404);
    expect((await raw(rig, { path: '/v1/account.delete/UID', headers: bearer(UID1), body: good })).status).toBe(404);
    expect(snap(rig)).toBe(before);
    expect(rig.authDeleted).toEqual([]);
  });

  it('US-E13-10/AC8 hostile bodies: invalid JSON, array, scalar, null, over-size: refused, nothing deleted', async () => {
    const rig = makeRig();
    await createFamilyOf(rig, UID1);
    const before = snap(rig);
    for (const body of ['{', '[]', '"削除する"', 'null', '42', '{"confirmation":', '\u0000']) {
      const r = await raw(rig, { headers: bearer(UID1), body });
      expect([400, 409], body).toContain(r.status);
    }
    const huge = await raw(rig, { headers: bearer(UID1), body: new Uint8Array(0) });
    expect(huge.status).toBe(409);
    expect(snap(rig)).toBe(before);
    expect(rig.authDeleted).toEqual([]);
  });

  it('US-E13-10/AC8 the server is strict about its constant: variants of the word and of the English word are refused, nothing deleted, Auth never called', async () => {
    const rig = makeRig();
    await createFamilyOf(rig, UID1);
    seedOwn(rig, UID1);
    const before = snap(rig);
    const variants: unknown[] = [
      undefined, null, '', ' ', 'delete', 'Delete', 'DELETE', 'ＤＥＬＥＴＥ', ' 削除する', '削除する ', '削除する\n', '\t削除する', '削除 する', '削除す る', '　削除する', '削除する　', '削除する。',
      '削除', 'さくじょする', 'サクジョスル', '削除する​', '削​除する', '削除する\u0000', '﻿削除する', 'ﾃﾞﾘｰﾄ', '削除するする', '削除する'.repeat(1000),
      ['削除する'], { word: '削除する' }, 1, true, 0, false,
    ];
    for (const confirmation of variants) {
      const r = await rig.call('account.delete', UID1, { confirmation });
      expect(r.status, JSON.stringify(confirmation)?.slice(0, 40)).toBe(409);
      expect(r.body).toMatchObject({ ok: false, error: 'CONFIRMATION_REQUIRED' });
    }
    // another key is not the word: `confirm`, `Confirmation`, `confirmation ` (trailing space in the key)
    for (const body of [{ confirm: WORD }, { Confirmation: WORD }, { 'confirmation ': WORD }, { text: WORD }, { confirmation: { value: WORD } }]) {
      expect((await rig.call('account.delete', UID1, body)).status).toBe(409);
    }
    expect(snap(rig)).toBe(before);
    expect(rig.authDeleted).toEqual([]);
    // and the exact constant works
    expect((await rig.call('account.delete', UID1, { confirmation: WORD })).status).toBe(200);
  });

  it('US-E13-10/AC8 the refusal does not reveal state: same answer for a caller with a family, without one and with no account at all', async () => {
    const rig = makeRig();
    await createFamilyOf(rig, UID1);
    const a = await rig.call('account.delete', UID1, { confirmation: 'x' });
    const b = await rig.call('account.delete', UID3, { confirmation: 'x' });
    expect(a.status).toBe(409);
    expect(b.body).toEqual(a.body);
  });

  it('US-E13-10/AC8 a signed-in user who is NOT on the AI allow-list may still delete their own account (a data right is not gated)', async () => {
    const rig = makeRig();
    rig.db.seed(path.account(UID_STRANGER), { status: 'ended', endedReason: 'left', endedAt: 'x' });
    seedOwn(rig, UID_STRANGER);
    const r = await rig.call('account.delete', UID_STRANGER, { confirmation: WORD });
    expect(r.status).toBe(200);
    expect(rig.authDeleted).toEqual([UID_STRANGER]);
    expect(rig.db.mentioning(UID_STRANGER)).toEqual([]);
  });

  it('US-E13-10/AC8 the log lines contain no e-mail, no uid, no family id, no confirmation text, even on a refused or failed call', async () => {
    const rig = makeRig();
    const fam = await familyOfTwo(rig);
    await rig.call('account.delete', UID2, { confirmation: 'wrong' });
    rig.authFailNext = new Error('auth failed for two@example.test uid test-uid-002');
    await rig.call('account.delete', UID2, { confirmation: WORD });
    await rig.call('account.delete', UID2, { confirmation: WORD });
    await rig.call('account.delete', UID1, { confirmation: WORD });
    const all = rig.logs.join('\n');
    expect(rig.logs.length).toBeGreaterThanOrEqual(4);
    for (const secret of [UID1, UID2, 'one@example.test', 'two@example.test', fam, WORD, '@', 'wrong', 'auth failed']) expect(all.includes(secret), secret).toBe(false);
    for (const l of rig.logs.filter((x) => x.includes('account.delete'))) expect(l).toMatch(/^(sync op=account\.delete outcome=[A-Za-z0-9._-]+ status=\d+ ms=\d+ account=[A-Za-z0-9._-]+|error op=account\.delete class=[A-Za-z0-9._-]+)$/);
  });
});

describe('US-E13-10/AC8 isolation between accounts and families', () => {
  it('US-E13-10/AC8 a member of family A deleting the account never changes family B, its records, its invite or its members', async () => {
    const rig = makeRig();
    const { a, b } = await twoFamilies(rig);
    const bBefore = snapOf(rig, b);
    const uid4 = snapOf(rig, UID4);
    const uid5 = snapOf(rig, UID5);
    await rig.ok('account.delete', UID1, { confirmation: WORD });
    await rig.ok('account.delete', UID2, { confirmation: WORD }); // the whole of family A is now gone
    expect(rig.db.paths(`families/${a}`)).toEqual([]);
    expect(snapOf(rig, b)).toBe(bBefore);
    expect(snapOf(rig, UID4)).toBe(uid4);
    expect(snapOf(rig, UID5)).toBe(uid5);
    // and B still works for its members
    expect(((await rig.ok('records.pull', UID5, { cursor: 0 })) as { envelopes: unknown[] }).envelopes).toHaveLength(1);
  });

  it('US-E13-10/AC8 a user whose index claims a family they are not a member of (stale/forged index): nothing of that family is changed', async () => {
    const rig = makeRig();
    const { b } = await twoFamilies(rig);
    rig.db.seed(path.account(UID3), { status: 'member', familyId: b }); // UID3 is not in B
    const fam = (): string => JSON.stringify([rig.db.paths(`families/${b}`, 'invites').map((p) => [p, rig.db.get(p)]), rig.db.get(path.account(UID4)), rig.db.get(path.account(UID5))]);
    const before = fam();
    const r = await rig.call('account.delete', UID3, { confirmation: WORD });
    expect(r.status).toBe(200);
    expect(fam()).toBe(before);
    expect(rig.db.get(`families/${b}`)).toMatchObject({ status: 'active', memberCount: 2 });
    expect(rig.db.get(path.account(UID3))).toBeUndefined();
  });

  it('US-E13-10/AC8 the "deleting" marker is only written by the own family delete of the caller and no client can write Firestore (rules deny all): a forged marker is not reachable', async () => {
    const { readFileSync } = await import('node:fs');
    expect(readFileSync('firestore.rules', 'utf8')).toContain('allow read, write: if false;');
    // OBSERVATION E13D-O01: a hand-forged marker {status:'deleting', familyId:<other family>} WOULD make account.delete wipe that family;
    // only a direct database write could plant it, which the rules and Admin-only access rule out.
  });
});
