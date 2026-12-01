// US-E13-10: delete my account, end to end on the e2e build (fake sign-in seam + the FakeBackend served over the real wire,
// the same set-up as e15-family.spec.ts). The first call fails once (the plain error, nothing removed), the second succeeds
// (device wiped, login screen).
import { expect, test, type Route } from '@playwright/test';
import { FakeBackend } from '../../src/domain/sync/fake-port.ts';
import { SyncPortError } from '../../src/domain/sync/types.ts';
import { expectNoSeriousAxe, STATE_V1 } from './helpers.ts';

const BASE = 'https://sync.e2e.test';
const USER = { uid: 'test-uid-001', displayName: 'Test Parent', email: 'parent@example.test', photoUrl: null };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'POST, OPTIONS' };

async function serve(route: Route, backend: FakeBackend, state: { failNextDelete: boolean; deleteBodies: unknown[] }): Promise<void> {
  const request = route.request();
  if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
  const uid = /^Bearer fake-id-token-(.+)-\d+$/.exec(request.headers()['authorization'] ?? '')?.[1];
  const op = new URL(request.url()).pathname.replace(/^\/v1\//, '');
  const json = (status: number, payload: Record<string, unknown>) => route.fulfill({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(payload) });
  if (uid === undefined) return json(401, { ok: false, error: 'UNAUTHENTICATED' });
  const port = backend.portFor(uid);
  try {
    switch (op) {
      case 'membership.get':
        return json(200, { ok: true, serverNowMs: Date.now(), status: 'none' });
      case 'account.delete':
        state.deleteBodies.push(request.postDataJSON());
        if (state.failNextDelete) {
          state.failNextDelete = false;
          return json(400, { ok: false, error: 'BAD_REQUEST' });
        }
        await port.deleteAccount(String((request.postDataJSON() as Record<string, unknown>)['confirmation']));
        return json(200, { ok: true, serverNowMs: Date.now(), deleted: true });
      default:
        return json(404, { ok: false, error: 'NOT_FOUND' });
    }
  } catch (err) {
    if (err instanceof SyncPortError) return json(400, { ok: false, error: 'BAD_REQUEST' });
    throw err;
  }
}

test('US-E13-10/AC1 AC2 AC6 AC7 delete my account: a failure keeps everything, the retry wipes the device and opens the login screen', async ({ page }) => {
  const backend = new FakeBackend({ nowMs: () => Date.now() });
  const state = { failNextDelete: true, deleteBodies: [] as unknown[] };
  await page.context().route(`${BASE}/**`, (route) => serve(route, backend, state));
  const entries = { 'bentominder.fake-auth': JSON.stringify(USER), 'bentominder.fake-sync-base': BASE, [`bentominder.${USER.uid}.state`]: STATE_V1.replace(/"local"/g, `"${USER.uid}"`) };
  await page.addInitScript((e) => {
    if (window.sessionStorage.getItem('e13-seeded') !== null) return;
    window.sessionStorage.setItem('e13-seeded', '1');
    for (const [k, v] of Object.entries(e)) window.localStorage.setItem(k, v);
  }, entries);

  await page.goto('./#/settings');
  await page.getByTestId('account-delete').click();
  const dialog = page.getByTestId('dialog-delete-account');
  await expect(dialog).toBeVisible();
  await expect(page.getByTestId('dialog-delete-account-cancel')).toBeFocused();
  await expectNoSeriousAxe(page, 'delete account dialog');

  const confirm = page.getByTestId('dialog-delete-account-confirm');
  await expect(confirm).toHaveAttribute('aria-disabled', 'true');
  const word = (await dialog.locator('label strong').textContent()) ?? '';
  await page.getByTestId('input-typed-confirm').fill(word);
  await expect(confirm).not.toHaveAttribute('aria-disabled', 'true');

  await confirm.click(); // the server fails once
  await expect(page.getByTestId('dialog-error')).toBeVisible();
  await expectNoSeriousAxe(page, 'delete account dialog, error');
  expect(await page.evaluate((k) => window.localStorage.getItem(k), `bentominder.${USER.uid}.state`)).not.toBeNull();
  await expect(page.getByTestId('screen-login')).toHaveCount(0);

  await confirm.click(); // the retry succeeds
  await expect(page.getByTestId('screen-login')).toBeVisible();
  expect(state.deleteBodies).toEqual([{ confirmation: '削除する' }, { confirmation: '削除する' }]);
  expect(await page.evaluate((k) => window.localStorage.getItem(k), `bentominder.${USER.uid}.state`)).toBeNull();
});
