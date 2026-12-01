// QA US-E13-10 client: the button, the dialog, the typed word, cancel/Esc, double submit, failure and partial failure, the device wipe,
// the other parent's data, keyboard order, both languages. Written from the story and design/copy.md; infrastructure shared with
// the developers' UI harness (family-harness: real sync controller over FakeBackend, in-memory storage), expectations are QA's own.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, test, vi } from 'vitest';
import { FakeAuth, TEST_USER } from '../../../../src/domain/auth/index.ts';
import { storeKeysFor } from '../../../../src/domain/storage/keys.ts';
import { FakeBackend } from '../../../../src/domain/sync/fake-port.ts';
import { SyncPortError } from '../../../../src/domain/sync/types.ts';
import { liveEnvelope } from '../../../../src/domain/sync/envelope.ts';
import { extractRecords } from '../../../../src/domain/sync/records.ts';
import { en } from '../../../../src/i18n/en.ts';
import { ja } from '../../../../src/i18n/ja.ts';
import { AuthRoot, type AccountEnv } from '../../../../src/ui/auth/AuthRoot.tsx';
import { clearFreshJoin } from '../../../../src/ui/sync/family/join-session.ts';
import { resetConsentPrompt } from '../../../../src/ui/sync/consent-prompt.ts';
import { DEVICE_A, NOW_MS, makeDevice, storeWithData, type FamilyDevice } from '../../ui/family-harness.tsx';

const WORD = ja['family.typed.word'];
const UID = TEST_USER.uid;

afterEach(() => {
  resetConsentPrompt();
  clearFreshJoin();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

interface Mounted {
  device: FamilyDevice;
  backend: FakeBackend;
  auth: FakeAuth;
  cancelAll: ReturnType<typeof vi.fn>;
  familyId: string | null;
}

/** The whole shell, signed in as the test parent. `inFamily`: the parent already belongs to a family (with the other parent when `second`). */
async function mount(o: { sync?: boolean; inFamily?: boolean; second?: boolean } = {}): Promise<Mounted> {
  const backend = new FakeBackend({ nowMs: () => NOW_MS });
  let familyId: string | null = null;
  if (o.inFamily === true) {
    const me = backend.portFor(UID);
    familyId = (await me.createFamily({ version: 1 })).familyId;
    if (o.second === true) {
      await me.createInvite();
      const m = (await me.readMembership(true)) as { invite?: { code: string } | null };
      await backend.portFor('u-other').redeemInvite(m.invite?.code ?? '', { version: 1 });
      const other = backend.portFor('u-other');
      const recs = [...extractRecords(storeWithData(DEVICE_A, familyId))].slice(0, 3).map(([, r]) => liveEnvelope({ kind: r.kind, key: r.key, payloadJson: r.payloadJson, updatedAt: '2026-11-14T15:00:00+09:00', updatedBy: 'x', deviceId: DEVICE_A }));
      await other.push(recs);
    }
  }
  const device = makeDevice({ backend, uid: UID, familyId });
  const auth = new FakeAuth({ user: TEST_USER });
  const cancelAll = vi.fn(() => Promise.resolve());
  const openAccount = (): Promise<AccountEnv> =>
    Promise.resolve({
      repository: device.repository,
      clock: { now: () => NOW_MS as never },
      newDeviceId: () => '3f1c9a52-7d4e-4b8a-9c21-5e6f7a8b9c0d',
      services: device.services,
      cancelReminders: cancelAll,
      sync: o.sync === false ? null : device.controller,
    });
  window.location.hash = '#/settings';
  render(<AuthRoot auth={auth} accountOf={(u) => u.uid} openAccount={openAccount} splashDelayMs={5} splashMinMs={10} />);
  return { device, backend, auth, cancelAll, familyId };
}

const open = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(await screen.findByTestId('account-delete'));
  return screen.findByTestId('dialog-delete-account');
};
const confirmBtn = (d: HTMLElement) => within(d).getByTestId('dialog-delete-account-confirm');
const input = (d: HTMLElement) => within(d).getByTestId('input-typed-confirm') as HTMLInputElement;
const ops = (m: Mounted, op: string) => m.device.callOps().filter((o) => o === op).length;

describe('US-E13-10/AC1 the button and the dialog', () => {
  it('US-E13-10/AC1 the button is in the account card, after sign-out, and only when sync exists in this build', async () => {
    const m = await mount();
    const card = await screen.findByTestId('settings-account');
    expect(within(card).getByTestId('account-delete')).toHaveTextContent('アカウントを削除');
    const btns = within(card).getAllByRole('button');
    expect(btns.indexOf(within(card).getByTestId('account-delete'))).toBeGreaterThan(btns.indexOf(within(card).getByTestId('account-sign-out')));
    expect(m.device.callOps()).not.toContain('deleteAccount'); // opening Settings never deletes
  });

  it('US-E13-10/AC1 without sync in the build (no server operation to call) the button is absent while sign-out stays', async () => {
    await mount({ sync: false });
    expect(await screen.findByTestId('account-sign-out')).toBeInTheDocument();
    expect(screen.queryByTestId('account-delete')).toBeNull();
  });

  it('US-E13-10/AC1 the dialog is an alertdialog with the plain list: sign-in account, family data (last member / only leave), reminders and this device, cannot be undone', async () => {
    const user = userEvent.setup();
    await mount();
    const d = await open(user);
    expect(d).toHaveAttribute('role', 'alertdialog');
    expect(d).toHaveAttribute('aria-modal', 'true');
    expect(d).toHaveAccessibleName('アカウントを削除しますか？');
    const text = d.textContent ?? '';
    for (const k of ['auth.account.delete.intro', 'auth.account.delete.account', 'auth.account.delete.family', 'auth.account.delete.device', 'auth.account.delete.undone'] as const) expect(text, k).toContain(ja[k]);
    expect(within(d).getAllByRole('listitem')).toHaveLength(3);
    // the two cases of AC1 are both stated
    expect(text).toContain('最後のメンバー');
    expect(text).toContain('抜けるだけ');
    expect(d).toHaveAccessibleDescription(expect.stringContaining('元に戻せません'));
  });

  it('US-E13-10/AC1 English: the dialog and the word to type are English; typing the English word unlocks it; the client still sends the Japanese constant to the server', async () => {
    const user = userEvent.setup();
    const m = await mount();
    await user.click(await screen.findByTestId('lang-toggle-en'));
    const d = await open(user);
    expect(d).toHaveAccessibleName(en['auth.account.delete.title']);
    expect(d.textContent).toContain(en['auth.account.delete.family']);
    expect(d.textContent).toContain(en['auth.account.delete.undone']);
    expect(d.textContent).not.toMatch(/[ぁ-んァ-ン]/); // no Japanese leaks into the English dialog (the word shown is "Delete")
    expect(within(d).getByText('Delete', { selector: 'strong' })).toBeInTheDocument();
    expect(input(d)).toHaveAttribute('lang', 'en');
    const spy = vi.spyOn(m.device.port, 'deleteAccount');
    await user.type(input(d), 'Delete');
    expect(confirmBtn(d)).not.toHaveAttribute('aria-disabled');
    await user.click(confirmBtn(d));
    await screen.findByTestId('screen-login');
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]![0]).toBe('削除する'); // the user is never asked to type Japanese; the server's constant is the client's job
  });

  it('US-E13-10/AC1 the English word does not unlock the Japanese dialog and vice versa', async () => {
    const user = userEvent.setup();
    await mount();
    const d = await open(user);
    await user.type(input(d), 'Delete');
    expect(confirmBtn(d)).toHaveAttribute('aria-disabled', 'true');
  });
});

describe('US-E13-10/AC2 the typed confirmation, cancel and Esc', () => {
  it('US-E13-10/AC2 the button is disabled until the word is exactly there: empty, partial, wrong, doubled, and the word inside text do not unlock; clearing re-locks', async () => {
    const user = userEvent.setup();
    const m = await mount();
    const d = await open(user);
    expect(confirmBtn(d)).toHaveAttribute('aria-disabled', 'true');
    for (const v of ['削除', '削除す', 'さくじょ', '削除するする', '削除する。', 'x削除する', '削除 する', 'delete']) {
      await user.clear(input(d));
      await user.type(input(d), v);
      expect(confirmBtn(d), v).toHaveAttribute('aria-disabled', 'true');
      await user.click(confirmBtn(d));
    }
    expect(ops(m, 'deleteAccount')).toBe(0);
    await user.clear(input(d));
    await user.type(input(d), WORD);
    expect(confirmBtn(d)).not.toHaveAttribute('aria-disabled');
    await user.clear(input(d));
    expect(confirmBtn(d)).toHaveAttribute('aria-disabled', 'true');
  });

  it('US-E13-10/AC2 Enter in the input does nothing while locked, and unlocks-and-submits once only when the word matches', async () => {
    const user = userEvent.setup();
    const m = await mount();
    const d = await open(user);
    await user.type(input(d), '削除{Enter}');
    expect(ops(m, 'deleteAccount')).toBe(0);
    await user.type(input(d), 'する');
    await user.keyboard('{Enter}');
    await screen.findByTestId('screen-login');
    expect(ops(m, 'deleteAccount')).toBe(1);
  });

  it('US-E13-10/AC2 an input composed with an IME is checked when the composition ends, never half-way', async () => {
    const user = userEvent.setup();
    await mount();
    const d = await open(user);
    const el = input(d);
    fireEvent.compositionStart(el);
    fireEvent.change(el, { target: { value: WORD } });
    expect(confirmBtn(d)).toHaveAttribute('aria-disabled', 'true'); // still composing
    fireEvent.compositionEnd(el, { data: WORD });
    expect(confirmBtn(d)).not.toHaveAttribute('aria-disabled');
  });

  it('US-E13-10/AC2 Cancel, Esc and a tap on the backdrop each close it with nothing changed (no call, data, session, reminders), and reopening starts locked and empty', async () => {
    const user = userEvent.setup();
    const m = await mount();
    const before = JSON.stringify(m.device.stored());
    const closers = [
      async (d: HTMLElement) => user.click(within(d).getByTestId('dialog-delete-account-cancel')),
      async () => user.keyboard('{Escape}'),
      async (d: HTMLElement) => user.click(d.parentElement!),
    ];
    for (const close of closers) {
      const d = await open(user);
      await user.type(input(d), WORD);
      await close(d);
      await waitFor(() => expect(screen.queryByTestId('dialog-delete-account')).toBeNull());
      expect(screen.getByTestId('account-delete')).toHaveFocus();
    }
    expect(ops(m, 'deleteAccount')).toBe(0);
    expect(JSON.stringify(m.device.stored())).toBe(before);
    expect(m.cancelAll).not.toHaveBeenCalled();
    expect(m.auth.calls.signOut).toBe(0);
    expect(m.backend.deletedAccounts.size).toBe(0);
    const again = await open(user);
    expect(input(again).value).toBe('');
    expect(confirmBtn(again)).toHaveAttribute('aria-disabled', 'true');
  });

  it('US-E13-10/AC2 keyboard: the dialog opens on Cancel (the safe choice), Tab stays inside, Shift+Tab wraps, nothing outside is reachable', async () => {
    const user = userEvent.setup();
    await mount();
    const d = await open(user);
    expect(within(d).getByTestId('dialog-delete-account-cancel')).toHaveFocus();
    const seen = new Set<Element>();
    for (let i = 0; i < 8; i += 1) {
      await user.tab();
      expect(d.contains(document.activeElement), `tab ${i}`).toBe(true);
      seen.add(document.activeElement!);
    }
    expect(seen.has(input(d))).toBe(true);
    await user.tab({ shift: true });
    expect(d.contains(document.activeElement)).toBe(true);
    // a locked confirm is announced as disabled and points at the hint
    expect(confirmBtn(d)).toHaveAttribute('aria-describedby');
  });

  it('US-E13-10/AC2 the destructive confirm comes after the input and before Cancel in reading order, the label names the action', async () => {
    const user = userEvent.setup();
    await mount();
    const d = await open(user);
    const order = [...d.querySelectorAll('input, button')].map((e) => e.getAttribute('data-testid'));
    expect(order).toEqual(['input-typed-confirm', 'dialog-delete-account-confirm', 'dialog-delete-account-cancel']);
    expect(confirmBtn(d)).toHaveTextContent(ja['auth.account.delete.confirm']);
  });
});

describe('US-E13-10/AC3 AC4 AC5 AC6 what a success leaves, on the device and for the other parent', () => {
  it('US-E13-10/AC5 AC6 no family: the call is made once, all of this account\'s local keys are gone, reminders cancelled, signed out, login screen, no way back to Settings', async () => {
    const user = userEvent.setup();
    const m = await mount();
    const d = await open(user);
    await user.type(input(d), WORD);
    await user.click(confirmBtn(d));
    expect(await screen.findByTestId('screen-login')).toBeInTheDocument();
    expect(ops(m, 'deleteAccount')).toBe(1);
    const keys = [...m.device.storage.data.keys()].filter((k) => k.includes(UID));
    expect(m.device.storage.data.get(storeKeysFor(UID).state), JSON.stringify(keys)).toBeUndefined();
    expect(m.cancelAll).toHaveBeenCalled();
    expect(m.auth.calls.signOut).toBe(1);
    expect(screen.queryByTestId('account-delete')).toBeNull();
    expect(m.backend.deletedAccounts.has(UID)).toBe(true);
  });

  it('US-E13-10/AC4 AC6 a parent whose family has a second parent: the family and the other parent\'s records on the server are untouched by the local wipe (nothing is sent as a deletion)', async () => {
    const user = userEvent.setup();
    const m = await mount({ inFamily: true, second: true });
    const fam = m.backend.families.get(m.familyId!)!;
    await waitFor(() => expect(fam.records.size).toBeGreaterThan(0));
    await new Promise((r) => setTimeout(r, 200)); // the first sync cycle of the device settles
    const before = [...fam.records.keys()];
    const d = await open(user);
    await user.type(input(d), WORD);
    await user.click(confirmBtn(d));
    await screen.findByTestId('screen-login');
    await new Promise((r) => setTimeout(r, 50)); // let any trailing sync cycle run
    expect(m.backend.families.has(m.familyId!)).toBe(true);
    expect([...fam.members.keys()]).toEqual(['u-other']);
    for (const k of before) expect(fam.records.get(k)?.deletedAt, k).toBeUndefined(); // every record of the family is still there and live
    for (const r of fam.records.values()) expect(r.deletedAt).toBeUndefined(); // no tombstones from the leaver's wipe
    expect(m.backend.deletedAccounts.has(UID)).toBe(true);
    expect(m.backend.accounts.get('u-other')).toMatchObject({ status: 'member' });
  });

  it('US-E13-10/AC3 AC6 a parent who is the only member: the family is gone on the server, the device is wiped, login screen', async () => {
    const user = userEvent.setup();
    const m = await mount({ inFamily: true });
    const d = await open(user);
    await user.type(input(d), WORD);
    await user.click(confirmBtn(d));
    await screen.findByTestId('screen-login');
    expect(m.backend.families.size).toBe(0);
    expect(m.backend.accounts.size).toBe(0);
    expect(m.device.storage.data.get(storeKeysFor(UID).state)).toBeUndefined();
  });
});

describe('US-E13-10/AC7 failure, partial failure, double submit', () => {
  it('US-E13-10/AC7 each kind of port failure (server, offline, unauthenticated, throttled) shows the same plain text; nothing is removed; retry completes', async () => {
    for (const code of ['server', 'offline', 'unauthenticated', 'rate-limited', 'unknown'] as const) {
      const user = userEvent.setup();
      const m = await mount();
      m.device.port.script.push(new SyncPortError('refused', code as never));
      const d = await open(user);
      await user.type(input(d), WORD);
      await user.click(confirmBtn(d));
      expect(await within(d).findByTestId('dialog-error'), code).toHaveTextContent('削除できませんでした。もう一度お試しください。');
      expect(m.device.stored(), code).not.toBeNull();
      expect(m.cancelAll).not.toHaveBeenCalled();
      expect(m.auth.calls.signOut).toBe(0);
      expect(m.backend.deletedAccounts.size).toBe(0);
      expect(input(d).value).toBe(WORD); // the parent does not retype
      await user.click(confirmBtn(d));
      await screen.findByTestId('screen-login');
      expect(m.backend.deletedAccounts.has(UID)).toBe(true);
      document.body.innerHTML = '';
    }
  });

  // E13D-D06 (P3): the shared cloudStep treats MEMBERSHIP_ENDED as "goal reached" (right for leave and family delete). For account.delete the
  // goal is the sign-in account, so a 410 from the server (see E13D-D03) makes the app wipe the device and sign out while the account and the
  // Auth user still exist, and the parent is told nothing went wrong. Expected: the plain error, nothing removed.
  test.fails('E13D-D06 a MEMBERSHIP_ENDED reply to account.delete is not a success: the plain error is shown and the device keeps its data', async () => {
    const user = userEvent.setup();
    const m = await mount();
    m.device.port.script.push(new SyncPortError('membership-ended', 'family-deleted'));
    const d = await open(user);
    await user.type(input(d), WORD);
    await user.click(confirmBtn(d));
    expect(await within(d).findByTestId('dialog-error', {}, { timeout: 3000 })).toBeInTheDocument();
    expect(m.device.stored()).not.toBeNull();
  });

  it('US-E13-10/AC7 a thrown non-port error (network TypeError) is the same plain error, no stack or technical text in the dialog', async () => {
    const user = userEvent.setup();
    const m = await mount();
    vi.spyOn(m.device.port, 'deleteAccount').mockRejectedValueOnce(new TypeError('Failed to fetch https://x.example/v1/account.delete'));
    const d = await open(user);
    await user.type(input(d), WORD);
    await user.click(confirmBtn(d));
    const err = await within(d).findByTestId('dialog-error');
    expect(err.textContent).toBe('削除できませんでした。もう一度お試しください。');
    expect(d.textContent).not.toMatch(/Failed to fetch|TypeError|account\.delete/);
  });

  it('US-E13-10/AC7 the server succeeded but the device wipe fails: error shown, the retry does NOT call the server again, and finishes the wipe and the sign-out', async () => {
    const user = userEvent.setup();
    const m = await mount();
    const del = vi.spyOn(m.device.repository, 'deleteAll').mockRejectedValueOnce(new Error('quota'));
    const d = await open(user);
    await user.type(input(d), WORD);
    await user.click(confirmBtn(d));
    expect(await within(d).findByTestId('dialog-error')).toBeInTheDocument();
    expect(ops(m, 'deleteAccount')).toBe(1);
    expect(m.auth.calls.signOut).toBe(0);
    await user.click(confirmBtn(d));
    await screen.findByTestId('screen-login');
    expect(ops(m, 'deleteAccount')).toBe(1); // not asked twice
    expect(del).toHaveBeenCalledTimes(2);
    expect(m.device.storage.data.get(storeKeysFor(UID).state)).toBeUndefined();
  });

  it('US-E13-10/AC7 the wipe works but sign-out fails: the parent can retry and ends signed out; the server is not asked again', async () => {
    const user = userEvent.setup();
    const m = await mount();
    const so = vi.spyOn(m.auth, 'signOut').mockRejectedValueOnce(new Error('keystore'));
    const d = await open(user);
    await user.type(input(d), WORD);
    await user.click(confirmBtn(d));
    await within(d).findByTestId('dialog-error');
    await user.click(confirmBtn(d));
    await screen.findByTestId('screen-login');
    expect(ops(m, 'deleteAccount')).toBe(1);
    expect(so.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('US-E13-10/AC7 a double tap, a double Enter and a tap during the request send ONE request', async () => {
    const user = userEvent.setup();
    const m = await mount();
    let release: () => void = () => undefined;
    const real = m.device.port.deleteAccount.bind(m.device.port);
    const spy = vi.spyOn(m.device.port, 'deleteAccount').mockImplementation(async (c) => {
      await new Promise<void>((r) => (release = r));
      return real(c);
    });
    const d = await open(user);
    await user.type(input(d), WORD);
    await user.dblClick(confirmBtn(d));
    await user.keyboard('{Enter}{Enter}');
    await waitFor(() => expect(confirmBtn(d)).toHaveAttribute('aria-busy', 'true'));
    expect(within(d).getByTestId('dialog-busy-live')).toHaveTextContent(/.+/); // a status for assistive tech
    release();
    await screen.findByTestId('screen-login');
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('US-E13-10/AC7 offline: the confirm is locked with the network hint, the word does not unlock it, nothing is queued; back online it works', async () => {
    const user = userEvent.setup();
    const m = await mount();
    const d = await open(user);
    await user.type(input(d), WORD);
    m.device.setOnline(false);
    await waitFor(() => expect(confirmBtn(d)).toHaveAttribute('aria-disabled', 'true'));
    expect(within(d).getByTestId('dialog-offline')).toBeInTheDocument();
    await user.click(confirmBtn(d));
    expect(ops(m, 'deleteAccount')).toBe(0);
    m.device.setOnline(true);
    await waitFor(() => expect(confirmBtn(d)).not.toHaveAttribute('aria-disabled'));
    await user.click(confirmBtn(d));
    await screen.findByTestId('screen-login');
  });
});

describe('US-E13-10 hostile typing', () => {
  it('US-E13-10/AC2 emoji, markup and a very long string typed in the box are inert: the button stays locked and nothing is rendered as HTML', async () => {
    const user = userEvent.setup();
    const m = await mount();
    const d = await open(user);
    for (const v of ['<script>alert(1)</script>', '😀😀😀', 'あ'.repeat(5000), '"><img src=x onerror=alert(1)>']) {
      await user.clear(input(d));
      await user.click(input(d));
      await user.paste(v);
      expect(confirmBtn(d)).toHaveAttribute('aria-disabled', 'true');
    }
    expect(d.querySelector('img, script')).toBeNull();
    expect(ops(m, 'deleteAccount')).toBe(0);
  });

  it('US-E13-10/AC2 OBSERVATION E13D-O05 the client unlocks on a lenient match (trim, NFKC, case): " 削除する " unlocks; the server stays strict and the client always sends the exact constant', async () => {
    const user = userEvent.setup();
    const m = await mount();
    const spy = vi.spyOn(m.device.port, 'deleteAccount');
    const d = await open(user);
    await user.click(input(d));
    await user.paste('　削除する ');
    expect(confirmBtn(d)).not.toHaveAttribute('aria-disabled');
    await user.click(confirmBtn(d));
    await screen.findByTestId('screen-login');
    expect(spy.mock.calls[0]![0]).toBe('削除する');
  });
});

describe('US-E13-10 copy stays in step across languages', () => {
  it('US-E13-10/AC1 every auth.account.delete.* key exists in ja and en, none is empty, and the ja error is verbatim AC7', () => {
    const keys = Object.keys(ja).filter((k) => k.startsWith('auth.account.delete'));
    expect(keys.length).toBeGreaterThanOrEqual(8);
    for (const k of keys) {
      expect((en as Record<string, string>)[k], k).toBeTruthy();
      expect((ja as Record<string, string>)[k], k).toBeTruthy();
    }
    expect(ja['auth.account.delete.failed']).toBe('削除できませんでした。もう一度お試しください。');
    expect(ja['auth.account.delete']).toBe('アカウントを削除');
    expect(ja['family.typed.word']).toBe('削除する');
  });
});
