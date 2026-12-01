// US-E13-10: delete my account. The dialog, the typed confirmation, the order (cloud first, then the device, then the
// session), the failure path and the hidden state when sync is not available. FakeAuth + the fake sync backend, no network.
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHttpSyncPort, DELETE_CONFIRMATION } from '../../../src/adapters/web/sync-http.ts';
import { FakeAuth, TEST_USER } from '../../../src/domain/auth/index.ts';
import { storeKeysFor } from '../../../src/domain/storage/keys.ts';
import { FakeBackend } from '../../../src/domain/sync/fake-port.ts';
import { SyncPortError } from '../../../src/domain/sync/types.ts';
import { en } from '../../../src/i18n/en.ts';
import { ja } from '../../../src/i18n/ja.ts';
import { AuthRoot, type AccountEnv } from '../../../src/ui/auth/AuthRoot.tsx';
import { clearFreshJoin } from '../../../src/ui/sync/family/join-session.ts';
import { resetConsentPrompt } from '../../../src/ui/sync/consent-prompt.ts';
import { NOW_MS, makeDevice, renderWithController, stubController, type FamilyDevice } from './family-harness.tsx';
import { storeV1 } from '../helpers/fixtures.ts';

const WORD = ja['family.typed.word'];

afterEach(() => {
  resetConsentPrompt();
  clearFreshJoin();
  vi.restoreAllMocks();
});

interface Mounted {
  device: FamilyDevice;
  backend: FakeBackend;
  auth: FakeAuth;
  cancelAll: ReturnType<typeof vi.fn>;
}

/** The whole shell for the signed-in test parent, with a real sync controller over the fake backend. */
function mountShell(options: { sync?: boolean } = {}): Mounted {
  const backend = new FakeBackend({ nowMs: () => NOW_MS });
  const device = makeDevice({ backend, uid: TEST_USER.uid });
  const auth = new FakeAuth({ user: TEST_USER });
  const cancelAll = vi.fn(() => Promise.resolve());
  const openAccount = (): Promise<AccountEnv> =>
    Promise.resolve({
      repository: device.repository,
      clock: { now: () => NOW_MS as never },
      newDeviceId: () => '3f1c9a52-7d4e-4b8a-9c21-5e6f7a8b9c0d',
      services: device.services,
      cancelReminders: cancelAll,
      sync: options.sync === false ? null : device.controller,
    });
  window.location.hash = '#/settings';
  render(<AuthRoot auth={auth} accountOf={(u) => u.uid} openAccount={openAccount} splashDelayMs={5} splashMinMs={10} />);
  return { device, backend, auth, cancelAll };
}

async function openDialog() {
  await userEvent.click(await screen.findByTestId('account-delete'));
  return screen.findByTestId('dialog-delete-account');
}

describe('US-E13-10/AC1 where it is and what it says', () => {
  it('US-E13-10/AC1 the account card has 「アカウントを削除」 when signed in and sync is available', async () => {
    mountShell();
    const button = await screen.findByTestId('account-delete');
    expect(button).toHaveTextContent('アカウントを削除');
    expect(button).toHaveTextContent(ja['auth.account.delete']);
    expect(screen.getByTestId('settings-account')).toContainElement(button);
  });

  it('US-E13-10/AC1 hidden state: with no sync in this build the button is not there', async () => {
    mountShell({ sync: false });
    await screen.findByTestId('account-sign-out');
    expect(screen.queryByTestId('account-delete')).toBeNull();
  });

  it('US-E13-10/AC1 hidden state: a controller that is not enabled hides it too', async () => {
    const stub = stubController({ enabled: false });
    renderWithController(stub.controller, { store: storeV1(), hash: '#/settings' });
    await screen.findByTestId('screen-settings');
    expect(screen.queryByTestId('account-delete')).toBeNull();
  });

  it('US-E13-10/AC1 the dialog lists what is deleted: the account, the family data (last member or only leave), the reminders and this device, and says it cannot be undone', async () => {
    mountShell();
    const dialog = await openDialog();
    expect(dialog).toHaveAttribute('role', 'alertdialog');
    expect(within(dialog).getByRole('heading')).toHaveTextContent('アカウントを削除しますか？');
    const text = dialog.textContent ?? '';
    for (const key of ['auth.account.delete.account', 'auth.account.delete.family', 'auth.account.delete.device', 'auth.account.delete.undone'] as const) expect(text).toContain(ja[key]);
    expect(text).toContain('最後のメンバー');
    expect(text).toContain('家族から抜けるだけ');
    expect(text).toContain('リマインド');
    expect(text).toContain('この端末のデータ');
    expect(text).toContain('元に戻せません');
    expect(within(dialog).getAllByRole('listitem')).toHaveLength(3);
  });

  it('US-E13-10/AC1 English copy exists for every row', () => {
    for (const key of Object.keys(ja).filter((k) => k.startsWith('auth.account.delete'))) expect(en).toHaveProperty([key]);
  });
});

describe('US-E13-10/AC2 typed confirmation', () => {
  it('US-E13-10/AC2 opens on Cancel; the delete button stays disabled until the word is typed exactly (wrong words and spaces inside do not unlock it)', async () => {
    const user = userEvent.setup();
    mountShell();
    const dialog = await openDialog();
    expect(within(dialog).getByTestId('dialog-delete-account-cancel')).toHaveFocus();
    const confirm = within(dialog).getByTestId('dialog-delete-account-confirm');
    const input = within(dialog).getByTestId('input-typed-confirm');
    expect(confirm).toHaveAttribute('aria-disabled', 'true');
    for (const wrong of ['削除', '削除す', '消去する', '削 除 す る', 'さくじょする', '削除するよ']) {
      await user.clear(input);
      await user.type(input, wrong);
      expect(confirm).toHaveAttribute('aria-disabled', 'true');
    }
    await user.clear(input);
    await user.type(input, WORD);
    expect(confirm).not.toHaveAttribute('aria-disabled');
  });

  it('US-E13-10/AC2 a disabled confirm does nothing: no call to the server', async () => {
    const user = userEvent.setup();
    const m = mountShell();
    const dialog = await openDialog();
    await user.click(within(dialog).getByTestId('dialog-delete-account-confirm'));
    expect(m.device.callOps()).not.toContain('deleteAccount');
    expect(screen.getByTestId('dialog-delete-account')).toBeInTheDocument();
  });

  it('US-E13-10/AC2 Cancel closes the dialog and changes nothing; focus goes back to the button', async () => {
    const user = userEvent.setup();
    const m = mountShell();
    const dialog = await openDialog();
    await user.type(within(dialog).getByTestId('input-typed-confirm'), WORD);
    await user.click(within(dialog).getByTestId('dialog-delete-account-cancel'));
    expect(screen.queryByTestId('dialog-delete-account')).toBeNull();
    expect(screen.getByTestId('account-delete')).toHaveFocus();
    expect(m.device.callOps()).not.toContain('deleteAccount');
    expect(m.device.stored()).not.toBeNull();
    expect(m.cancelAll).not.toHaveBeenCalled();
    expect(m.auth.calls.signOut).toBe(0);
    expect(screen.getByTestId('screen-settings')).toBeInTheDocument();
  });

  it('US-E13-10/AC2 Esc cancels too', async () => {
    const user = userEvent.setup();
    const m = mountShell();
    await openDialog();
    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('dialog-delete-account')).toBeNull();
    expect(m.device.callOps()).not.toContain('deleteAccount');
  });

  it('US-E13-10/AC2 offline the confirm stays disabled with the network hint', async () => {
    const user = userEvent.setup();
    const m = mountShell();
    const dialog = await openDialog();
    m.device.setOnline(false);
    await user.type(within(dialog).getByTestId('input-typed-confirm'), WORD);
    await waitFor(() => expect(within(dialog).getByTestId('dialog-offline')).toBeInTheDocument());
    expect(within(dialog).getByTestId('dialog-delete-account-confirm')).toHaveAttribute('aria-disabled', 'true');
  });
});

describe('US-E13-10/AC3 AC4 AC5 AC6 the deletion', () => {
  it('US-E13-10/AC5 AC6 success calls deleteAccount once, wipes this device\'s data for the uid, cancels the reminders, signs out and opens the login screen', async () => {
    const user = userEvent.setup();
    const m = mountShell();
    expect(m.device.stored()).not.toBeNull();
    const dialog = await openDialog();
    await user.type(within(dialog).getByTestId('input-typed-confirm'), WORD);
    await user.click(within(dialog).getByTestId('dialog-delete-account-confirm'));
    expect(await screen.findByTestId('screen-login')).toBeInTheDocument();
    expect(m.device.callOps().filter((op) => op === 'deleteAccount')).toHaveLength(1);
    expect(m.backend.deletedAccounts.has(TEST_USER.uid)).toBe(true);
    expect(m.device.storage.data.get(storeKeysFor(TEST_USER.uid).state)).toBeUndefined();
    expect(m.cancelAll).toHaveBeenCalled();
    expect(m.auth.calls.signOut).toBe(1);
    expect(screen.queryByTestId('settings-account')).toBeNull();
  });

  it('US-E13-10/AC3 AC4 the family is deleted for the last member; with another member only this parent leaves (fake backend)', async () => {
    const backend = new FakeBackend({ nowMs: () => NOW_MS });
    const one = backend.portFor('u-one');
    const two = backend.portFor('u-two');
    const { familyId } = await one.createFamily({ version: 1 });
    await one.createInvite();
    const code = (await one.readMembership(true)) as { invite?: { code: string } | null };
    await two.redeemInvite(code.invite?.code ?? '', { version: 1 });
    await one.deleteAccount(DELETE_CONFIRMATION);
    expect(backend.families.has(familyId)).toBe(true); // the other member keeps the family
    expect([...(backend.families.get(familyId)?.members.keys() ?? [])]).toEqual(['u-two']);
    await two.deleteAccount(DELETE_CONFIRMATION);
    expect(backend.families.has(familyId)).toBe(false); // the last member: the family data goes
    expect(backend.accounts.size).toBe(0);
    await two.deleteAccount(DELETE_CONFIRMATION); // repeatable
    await expect(two.deleteAccount('x')).rejects.toBeInstanceOf(SyncPortError);
  });
});

describe('US-E13-10/AC7 failure', () => {
  it('US-E13-10/AC7 a failed call shows the plain error, removes nothing, and a second try succeeds', async () => {
    const user = userEvent.setup();
    const m = mountShell();
    m.device.port.script.push(new SyncPortError('refused', 'server'));
    const dialog = await openDialog();
    await user.type(within(dialog).getByTestId('input-typed-confirm'), WORD);
    const confirm = within(dialog).getByTestId('dialog-delete-account-confirm');
    await user.click(confirm);
    expect(await within(dialog).findByTestId('dialog-error')).toHaveTextContent('削除できませんでした。もう一度お試しください。');
    expect(m.device.stored()).not.toBeNull();
    expect(m.cancelAll).not.toHaveBeenCalled();
    expect(m.auth.calls.signOut).toBe(0);
    expect(m.backend.deletedAccounts.size).toBe(0);
    expect(screen.getByTestId('dialog-delete-account')).toBeInTheDocument();
    expect(confirm).not.toHaveAttribute('aria-disabled');
    await user.click(confirm);
    expect(await screen.findByTestId('screen-login')).toBeInTheDocument();
    expect(m.backend.deletedAccounts.has(TEST_USER.uid)).toBe(true);
    expect(m.device.storage.data.get(storeKeysFor(TEST_USER.uid).state)).toBeUndefined();
  });

  it('US-E13-10/AC7 E13D-D06 a membership-ended answer is not success: plain error, nothing removed, a retry works', async () => {
    const user = userEvent.setup();
    const m = mountShell();
    m.device.port.script.push(new SyncPortError('membership-ended', 'family-deleted'));
    const dialog = await openDialog();
    await user.type(within(dialog).getByTestId('input-typed-confirm'), WORD);
    const confirm = within(dialog).getByTestId('dialog-delete-account-confirm');
    await user.click(confirm);
    expect(await within(dialog).findByTestId('dialog-error')).toBeInTheDocument();
    expect(m.device.stored()).not.toBeNull();
    expect(m.auth.calls.signOut).toBe(0);
    expect(m.backend.deletedAccounts.size).toBe(0);
    await user.click(confirm);
    expect(await screen.findByTestId('screen-login')).toBeInTheDocument();
  });

  it('US-E13-10/AC7 busy: while the call runs both buttons are locked and a second tap does not send a second request', async () => {
    const user = userEvent.setup();
    const m = mountShell();
    let release: () => void = () => undefined;
    const real = m.device.port.deleteAccount.bind(m.device.port);
    vi.spyOn(m.device.port, 'deleteAccount').mockImplementation(async (c) => {
      await new Promise<void>((r) => (release = r));
      return real(c);
    });
    const dialog = await openDialog();
    await user.type(within(dialog).getByTestId('input-typed-confirm'), WORD);
    const confirm = within(dialog).getByTestId('dialog-delete-account-confirm');
    await user.click(confirm);
    await waitFor(() => expect(confirm).toHaveAttribute('aria-busy', 'true'));
    await user.click(confirm);
    await user.click(within(dialog).getByTestId('dialog-delete-account-cancel'));
    await user.keyboard('{Escape}');
    expect(screen.getByTestId('dialog-delete-account')).toBeInTheDocument();
    expect(m.device.port.deleteAccount).toHaveBeenCalledTimes(1);
    release();
    expect(await screen.findByTestId('screen-login')).toBeInTheDocument();
    expect(m.device.port.deleteAccount).toHaveBeenCalledTimes(1);
  });
});

describe('US-E13-10/AC3 the wire call', () => {
  it('US-E13-10/AC3 posts {confirmation: 削除する} to /v1/account.delete with the Bearer token and reads {deleted: true}', async () => {
    const auth = new FakeAuth({ user: TEST_USER });
    const seen: Array<{ url: string; auth: string | null; body: unknown }> = [];
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      seen.push({ url: String(input), auth: new Headers(init?.headers).get('authorization'), body: JSON.parse(String(init?.body ?? '{}')) });
      return new Response(JSON.stringify({ ok: true, serverNowMs: 1, deleted: true }), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    const base = 'https://asia-northeast1-demo.cloudfunctions.net/sync';
    const port = createHttpSyncPort({ base, getToken: (f) => auth.getIdToken(f), fetchImpl });
    await port.deleteAccount(DELETE_CONFIRMATION);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.url).toBe(`${base}/v1/account.delete`);
    expect(seen[0]?.auth?.startsWith('Bearer ')).toBe(true);
    expect(seen[0]?.body).toEqual({ confirmation: '削除する' });
  });
});
