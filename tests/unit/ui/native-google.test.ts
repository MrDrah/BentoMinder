// US-E13-09 Google sign-in on Android: the native chooser returns an ID token that the Firebase adapter exchanges.
import { describe, expect, it, vi } from 'vitest';
import { mapNativeGoogleError, withNativeGoogle, type SocialLoginPlugin } from '../../../src/adapters/native/google-sign-in.ts';
import type { AuthPort, SignInResult } from '../../../src/domain/auth/types.ts';

const USER = { uid: 'u1', displayName: 'A', email: 'a@example.com', photoUrl: null, emailVerified: true, provider: 'google' as const };

function setup(login: SocialLoginPlugin['login'], token?: (t: string) => Promise<SignInResult>) {
  const initialize = vi.fn(() => Promise.resolve());
  const plugin: SocialLoginPlugin = { initialize, login };
  const base = {
    signInWithGoogle: () => Promise.resolve({ ok: false, error: 'other' } as SignInResult),
    signInWithGoogleToken: token ?? (() => Promise.resolve({ ok: true, user: USER } as SignInResult)),
  } as unknown as AuthPort;
  const warn = vi.fn();
  const auth = withNativeGoogle(base, 'web-client-id', { load: () => Promise.resolve(plugin), isOnline: () => true, warn });
  return { auth, initialize, warn };
}

describe('US-E13-09 native Google sign-in', () => {
  it('US-E13-09/AC1 initialises once with the web client id, then exchanges the ID token for the Firebase session', async () => {
    const exchange = vi.fn(() => Promise.resolve({ ok: true, user: USER } as SignInResult));
    const { auth, initialize } = setup(() => Promise.resolve({ result: { idToken: 'tok' } }), exchange);
    expect(await auth.signInWithGoogle()).toEqual({ ok: true, user: USER });
    await auth.signInWithGoogle();
    expect(initialize).toHaveBeenCalledTimes(1);
    expect(initialize).toHaveBeenCalledWith({ google: { webClientId: 'web-client-id' } });
    expect(exchange).toHaveBeenCalledWith('tok');
  });

  it('US-E13-09/AC2 closing the chooser is "cancelled" and logs nothing', async () => {
    const { auth, warn } = setup(() => Promise.reject(new Error('User cancelled the sign-in')));
    expect(await auth.signInWithGoogle()).toEqual({ ok: false, error: 'cancelled' });
    expect(warn).not.toHaveBeenCalled();
  });

  it('US-E13-09/AC3 a missing token or a plugin failure is a plain error and the log holds no account data', async () => {
    const noToken = setup(() => Promise.resolve({ result: { idToken: null } }));
    expect(await noToken.auth.signInWithGoogle()).toEqual({ ok: false, error: 'other' });
    const broken = setup(() => Promise.reject(new Error('secret@example.com rejected')));
    expect(await broken.auth.signInWithGoogle()).toEqual({ ok: false, error: 'other' });
    expect(JSON.stringify(broken.warn.mock.calls)).not.toContain('secret@example.com');
  });

  it('US-E13-09/AC3 offline is told apart', () => {
    expect(mapNativeGoogleError(new Error('Network error'), true)).toBe('offline');
    expect(mapNativeGoogleError(new Error('x'), false)).toBe('offline');
    expect(mapNativeGoogleError(new Error('x'), true)).toBe('other');
  });

  it('US-E13-09/AC3 an auth adapter without the token exchange answers plainly', async () => {
    const plugin: SocialLoginPlugin = { initialize: () => Promise.resolve(), login: () => Promise.resolve({ result: { idToken: 'tok' } }) };
    const base = { signInWithGoogle: () => Promise.resolve({ ok: false, error: 'other' }) } as unknown as AuthPort;
    const auth = withNativeGoogle(base, 'id', { load: () => Promise.resolve(plugin) });
    expect(await auth.signInWithGoogle()).toEqual({ ok: false, error: 'other' });
  });
});
