// QA US-E13-10 e2e: the real sync request pipeline (functions/src/sync) over a fake Firestore answers the e2e build's sync base, so the
// client's request is judged by the real server rules (token, confirmation, order). Covers AC1 AC2 AC3 AC4 AC5 AC6 AC7 AC8 AC9, keyboard-only,
// both themes, 390 and 1280 (projects), URL/back button, and the public page at 360 px.
import AxeBuilder from '@axe-core/playwright';
import { createHash } from 'node:crypto';
import { expect, test, type Browser, type Page, type Route } from '@playwright/test';
import { parseAllowList } from '../../../server/core/hosted-policy.ts';
import { DEFAULT_SYNC_CONFIG } from '../../../functions/src/sync/config.ts';
import { handleSync, type SyncDeps } from '../../../functions/src/sync/service.ts';
import { FakeFirestore } from '../../unit/functions/sync/fake-firestore.ts';
import { expectNoSeriousAxe, STATE_V1 } from '../helpers.ts';

const BASE = 'https://sync.qa-del.test';
const ORIGIN = 'http://localhost:4173';
const A = { uid: 'test-uid-001', displayName: 'Test Parent', email: 'parent-a@example.test', photoUrl: null };
const B = 'test-uid-002';

interface World {
  db: FakeFirestore;
  authDeleted: string[];
  requests: Array<{ op: string; status: number; body: string }>;
  failDelete: number; // how many account.delete calls answer 503 before the real server is asked
}
const world = (): World => ({ db: new FakeFirestore(), authDeleted: [], requests: [], failDelete: 0 });

function deps(w: World): SyncDeps {
  let n = 0;
  return {
    db: w.db,
    config: DEFAULT_SYNC_CONFIG,
    nowMs: () => Date.now(),
    random: (k: number) => Uint8Array.from(createHash('sha256').update(`qa-del-${++n}`).digest().subarray(0, k)),
    allowList: parseAllowList(`${A.uid},${B}`),
    verifier: async (token: string) => {
      const m = /^fake-id-token-(.+)-\d+$/.exec(token);
      return m === null ? null : { uid: m[1]!, email: undefined, emailVerified: true };
    },
    allowedOrigins: [ORIGIN],
    log: () => undefined,
    deleteAuthUser: async (uid: string) => {
      w.authDeleted.push(uid);
    },
  };
}

async function serve(route: Route, w: World): Promise<void> {
  const r = route.request();
  const url = new URL(r.url());
  const op = url.pathname.split('/').pop() ?? '';
  const body = r.postData() ?? '';
  if (op === 'account.delete' && r.method() === 'POST' && w.failDelete > 0) {
    w.failDelete -= 1;
    w.requests.push({ op, status: 503, body });
    return route.fulfill({ status: 503, headers: { 'access-control-allow-origin': ORIGIN, 'content-type': 'application/json' }, body: '{"ok":false,"error":"UNAVAILABLE"}' });
  }
  const res = await handleSync({ method: r.method(), path: url.pathname, query: url.searchParams, headers: r.headers(), readBody: () => Promise.resolve(new TextEncoder().encode(body)) }, deps(w));
  w.requests.push({ op, status: res.status, body });
  const { 'content-length': _l, ...headers } = res.headers;
  void _l;
  await route.fulfill({ status: res.status, headers, body: typeof res.body === 'string' ? res.body : '' });
}

async function parent(browser: Browser, w: World): Promise<Page> {
  const use = test.info().project.use;
  const context = await browser.newContext({
    baseURL: ORIGIN,
    ...(use.viewport === undefined ? {} : { viewport: use.viewport }),
    ...(use.hasTouch === undefined ? {} : { hasTouch: use.hasTouch }),
    ...(use.isMobile === undefined ? {} : { isMobile: use.isMobile }),
    ...(use.timezoneId === undefined ? {} : { timezoneId: use.timezoneId }),
    ...(use.locale === undefined ? {} : { locale: use.locale }),
  });
  await context.route(`${BASE}/**`, (route) => serve(route, w));
  const page = await context.newPage();
  const entries = { 'bentominder.fake-auth': JSON.stringify(A), 'bentominder.fake-sync-base': BASE, [`bentominder.${A.uid}.state`]: STATE_V1.replace(/"local"/g, `"${A.uid}"`) };
  await page.addInitScript((e) => {
    if (window.sessionStorage.getItem('qa-del-seeded') !== null) return;
    window.sessionStorage.setItem('qa-del-seeded', '1');
    for (const [k, v] of Object.entries(e)) window.localStorage.setItem(k, v);
  }, entries);
  return page;
}

/** Calls the real server as `uid` (the fake token form the e2e build uses). */
async function asServer(w: World, uid: string, op: string, body: unknown): Promise<Record<string, unknown>> {
  const res = await handleSync({ method: 'POST', path: `/v1/${op}`, query: new URLSearchParams(), headers: { authorization: `Bearer fake-id-token-${uid}-1` }, readBody: () => Promise.resolve(new TextEncoder().encode(JSON.stringify(body))) }, deps(w));
  return JSON.parse(res.body as string) as Record<string, unknown>;
}

const wordOf = async (page: Page): Promise<string> => (await page.getByTestId('dialog-delete-account').locator('label strong').textContent()) ?? '';
const hasState = (page: Page): Promise<boolean> => page.evaluate((k) => window.localStorage.getItem(k) !== null, `bentominder.${A.uid}.state`);

test('US-E13-10/AC5 AC6 AC7 AC8 no family: a 503 first, the plain error, nothing removed; the retry is judged by the real server, the account is gone and the login screen opens', async ({ browser }) => {
  const w = world();
  w.failDelete = 20; // the client may retry a temporary failure by itself; the outage lasts longer than that
  const page = await parent(browser, w);
  await page.goto('./#/settings');
  await page.getByTestId('account-delete').click();
  await page.getByTestId('input-typed-confirm').fill(await wordOf(page));
  await page.getByTestId('dialog-delete-account-confirm').click();
  // the client retries a temporary failure by itself (waits of 1 s, 3 s, 6 s, observation E13D-O06) before showing the error
  await expect(page.getByTestId('dialog-error')).toHaveText(/削除できませんでした|couldn.t delete/i, { timeout: 25_000 });
  expect(await hasState(page)).toBe(true);
  expect(w.authDeleted).toEqual([]);
  w.failDelete = 0; // the outage is over
  await page.getByTestId('dialog-delete-account-confirm').click();
  await expect(page.getByTestId('screen-login')).toBeVisible();
  expect(await hasState(page)).toBe(false);
  const del = w.requests.filter((r) => r.op === 'account.delete');
  expect(del.at(-1)!.status).toBe(200);
  expect(del.slice(0, -1).every((d) => d.status === 503)).toBe(true);
  expect(del.length).toBeLessThanOrEqual(5); // a bounded number of automatic tries
  expect(JSON.parse(del.at(-1)!.body)).toEqual({ confirmation: '削除する' }); // whatever the UI language: the server's constant
  expect(w.authDeleted).toEqual([A.uid]);
  expect(w.db.mentioning(A.uid)).toEqual([]);
});

test('US-E13-10/AC4 AC6 AC8 with a second parent: this parent leaves, the other keeps the family, records and access', async ({ browser }) => {
  const w = world();
  const fam = (await asServer(w, A.uid, 'family.create', { consentVersion: 1 }))['familyId'] as string;
  const invite = (await asServer(w, A.uid, 'invite.create', {}))['code'] as string;
  await asServer(w, B, 'invite.redeem', { code: invite, consentVersion: 1 });
  const page = await parent(browser, w);
  await page.goto('./#/settings');
  // the app may ask something first (adoption of the family data); the delete button is in the account card regardless
  await expect(page.getByTestId('account-delete')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('account-delete').click();
  await page.getByTestId('input-typed-confirm').fill(await wordOf(page));
  await page.getByTestId('dialog-delete-account-confirm').click();
  await expect(page.getByTestId('screen-login')).toBeVisible({ timeout: 15_000 });
  expect(w.authDeleted).toEqual([A.uid]);
  expect(w.db.get(`families/${fam}`)).toMatchObject({ status: 'active', memberCount: 1 });
  expect(w.db.get(`families/${fam}/members/${B}`)).toBeDefined();
  expect(w.db.get(`families/${fam}/members/${A.uid}`)).toBeUndefined();
  expect(w.db.get(`accounts/${B}`)).toMatchObject({ status: 'member', familyId: fam });
  const mem = await asServer(w, B, 'membership.get', {});
  expect(mem['status']).toBe('member');
});

test('US-E13-10/AC3 a lone parent in a family: the whole family is deleted on the server', async ({ browser }) => {
  const w = world();
  const fam = (await asServer(w, A.uid, 'family.create', { consentVersion: 1 }))['familyId'] as string;
  const page = await parent(browser, w);
  await page.goto('./#/settings');
  await expect(page.getByTestId('account-delete')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('account-delete').click();
  await page.getByTestId('input-typed-confirm').fill(await wordOf(page));
  await page.getByTestId('dialog-delete-account-confirm').click();
  await expect(page.getByTestId('screen-login')).toBeVisible({ timeout: 15_000 });
  expect(w.db.mentioning(fam)).toEqual([]);
  expect(w.db.mentioning(A.uid)).toEqual([]);
});

test('US-E13-10/AC2 keyboard only: Tab to the button, Enter, type, Tab to the delete button, Enter; Esc cancels without a request and returns focus to the button', async ({ browser }) => {
  const w = world();
  const page = await parent(browser, w);
  await page.goto('./#/settings');
  const btn = page.getByTestId('account-delete');
  await btn.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('dialog-delete-account')).toBeVisible();
  await expect(page.getByTestId('dialog-delete-account-cancel')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('dialog-delete-account')).toHaveCount(0);
  await expect(btn).toBeFocused();
  expect(w.requests.filter((r) => r.op === 'account.delete')).toEqual([]);
  expect(await hasState(page)).toBe(true);

  await page.keyboard.press('Enter');
  const word = await wordOf(page);
  await page.keyboard.press('Tab'); // from Cancel: wraps within the dialog to the input
  await expect(page.getByTestId('input-typed-confirm')).toBeFocused();
  await page.keyboard.type(word);
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('dialog-delete-account-confirm')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('screen-login')).toBeVisible();
  expect(w.authDeleted).toEqual([A.uid]);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`US-E13-10/AC1 axe 0 serious/critical on the account card and the dialog (${scheme} theme), and the dialog text is readable`, async ({ browser }) => {
    const w = world();
    const page = await parent(browser, w);
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('./#/settings');
    await expectNoSeriousAxe(page, `settings ${scheme}`);
    await page.getByTestId('account-delete').click();
    await expect(page.getByTestId('dialog-delete-account')).toBeVisible();
    await expectNoSeriousAxe(page, `delete dialog ${scheme}`);
    await page.getByTestId('input-typed-confirm').fill('x');
    await expectNoSeriousAxe(page, `delete dialog typed ${scheme}`);
    const box = await page.getByTestId('dialog-delete-account').boundingBox();
    const vp = page.viewportSize()!;
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(vp.width); // no horizontal overflow of the dialog
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

test('US-E13-10/AC2 URL and back button: opening the dialog does not change the route; Back with the dialog open deletes nothing and leaves a usable app', async ({ browser }) => {
  const w = world();
  const page = await parent(browser, w);
  await page.goto('./#/settings');
  await page.goto('./#/settings'); // two entries so Back has somewhere to go
  const url = page.url();
  await page.getByTestId('account-delete').click();
  expect(page.url()).toBe(url);
  await page.goBack();
  await page.waitForTimeout(300);
  expect(w.requests.filter((r) => r.op === 'account.delete')).toEqual([]);
  expect(await hasState(page)).toBe(true);
  await expect(page.locator('body')).not.toContainText('Unexpected');
  await page.goto('./#/settings');
  await page.reload();
  await expect(page.getByTestId('dialog-delete-account')).toHaveCount(0); // a reload never resumes a half-confirmed deletion
});

test('US-E13-10/AC6 after the deletion the same URL and Back do not show the old data: the login screen stays, the account cannot be re-entered by Back', async ({ browser }) => {
  const w = world();
  const page = await parent(browser, w);
  await page.goto('./#/settings');
  await page.getByTestId('account-delete').click();
  await page.getByTestId('input-typed-confirm').fill(await wordOf(page));
  await page.getByTestId('dialog-delete-account-confirm').click();
  await expect(page.getByTestId('screen-login')).toBeVisible();
  await page.goBack();
  await page.goForward();
  await page.reload();
  await expect(page.getByTestId('screen-login')).toBeVisible();
  await expect(page.getByTestId('settings-account')).toHaveCount(0);
  expect(await hasState(page)).toBe(false);
  const leftovers = await page.evaluate(() => Object.keys(window.localStorage).filter((k) => k.includes('test-uid-001')));
  expect(leftovers).toEqual([]);
});

test('US-E13-10/AC8 a hand-made request from the page context with another uid in the body and the wrong word is refused by the real server and changes nothing', async ({ browser }) => {
  const w = world();
  await asServer(w, B, 'family.create', { consentVersion: 1 });
  const before = JSON.stringify([...w.db.docs.entries()]);
  const page = await parent(browser, w);
  await page.goto('./#/settings');
  const status = await page.evaluate(async (base) => {
    const r = await fetch(`${base}/v1/account.delete?uid=test-uid-002`, { method: 'POST', headers: { authorization: 'Bearer fake-id-token-test-uid-001-1', 'content-type': 'application/json' }, body: JSON.stringify({ uid: 'test-uid-002', confirmation: 'delete' }) });
    return r.status;
  }, BASE);
  expect(status).toBe(409);
  expect(JSON.stringify([...w.db.docs.entries()])).toBe(before);
  expect(w.authDeleted).toEqual([]);
});

// ---- AC9 the public page -------------------------------------------------------------------------------------------------------------------

for (const scheme of ['light', 'dark'] as const) {
  test(`US-E13-10/AC9 public page at 360 px (${scheme}): no horizontal scroll, axe 0 serious/critical, both languages and the mailto links are there`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 360, height: 740 }, colorScheme: scheme, baseURL: ORIGIN });
    const page = await context.newPage();
    const res = await page.goto('./account-deletion.html');
    expect(res?.status()).toBe(200);
    expect(res?.headers()['content-type']).toContain('text/html');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= 360)).toBe(true);
    await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
    await expect(page.locator('h1')).toHaveCount(2);
    await expect(page.locator('a[href^="mailto:"]')).toHaveCount(2);
    for (const link of await page.locator('a[href^="mailto:"]').all()) await expect(link).toBeVisible();
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
    // text is not clipped: the long address wraps or fits inside the viewport
    for (const a of await page.locator('a[href^="mailto:"]').all()) {
      const b = await a.boundingBox();
      expect(b!.x + b!.width).toBeLessThanOrEqual(360 + 1);
    }
    await context.close();
  });
}

test('US-E13-10/AC9 the page is reachable with no sign-in and sets no storage or cookies', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: ORIGIN });
  const page = await context.newPage();
  const requests: string[] = [];
  page.on('request', (r) => requests.push(new URL(r.url()).origin));
  await page.goto('./account-deletion.html');
  expect(new Set(requests)).toEqual(new Set([ORIGIN]));
  expect(await context.cookies()).toEqual([]);
  expect(await page.evaluate(() => window.localStorage.length + window.sessionStorage.length)).toBe(0);
  await context.close();
});
