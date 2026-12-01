// Android Google sign-in (the popup cannot run in a WebView): the system account chooser (Credential Manager,
// through @capgo/capacitor-social-login) returns a Google ID token, which the Firebase auth adapter turns into
// the same Firebase session as the popup does on the web. The plugin is a lazy chunk, loaded on the parent's tap.
import type { AuthPort, SignInErrorKind, SignInResult } from '../../domain/auth/types.ts';

/** The slice of the plugin used here (so tests plug in a fake). */
export interface SocialLoginPlugin {
  initialize(options: { google: { webClientId: string } }): Promise<void>;
  login(options: { provider: 'google'; options: Record<string, never> }): Promise<{ result: { idToken?: string | null } }>;
}

const loadPlugin = async (): Promise<SocialLoginPlugin> => (await import('@capgo/capacitor-social-login')).SocialLogin as unknown as SocialLoginPlugin;

/** The plugin rejects with a message; the parent closing the chooser is not an error to show. */
export function mapNativeGoogleError(err: unknown, online: boolean): SignInErrorKind {
  const text = (typeof err === 'object' && err !== null && 'message' in err ? String((err as { message: unknown }).message) : String(err)).toLowerCase();
  if (text.includes('cancel') || text.includes('dismiss')) return 'cancelled';
  if (text.includes('network') || !online) return 'offline';
  return 'other';
}

export function withNativeGoogle(auth: AuthPort, webClientId: string, deps: { load?: () => Promise<SocialLoginPlugin>; isOnline?: () => boolean; warn?: (m: string) => void } = {}): AuthPort {
  const load = deps.load ?? loadPlugin;
  const isOnline = deps.isOnline ?? (() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const warn = deps.warn ?? ((m: string) => console.warn(m));
  let ready: Promise<SocialLoginPlugin> | null = null;
  const plugin = (): Promise<SocialLoginPlugin> => {
    ready ??= load()
      .then(async (p) => {
        await p.initialize({ google: { webClientId } });
        return p;
      })
      .catch((err: unknown) => {
        ready = null;
        throw err;
      });
    return ready;
  };
  return {
    ...auth,
    async signInWithGoogle(): Promise<SignInResult> {
      if (auth.signInWithGoogleToken === undefined) return { ok: false, error: 'other' };
      try {
        const p = await plugin();
        const res = await p.login({ provider: 'google', options: {} });
        const idToken = res.result.idToken;
        if (typeof idToken !== 'string' || idToken === '') return { ok: false, error: 'other' };
        return await auth.signInWithGoogleToken(idToken);
      } catch (err) {
        const kind = mapNativeGoogleError(err, isOnline());
        if (kind !== 'cancelled') warn('Native Google sign-in failed'); // no account data in the log
        return { ok: false, error: kind };
      }
    },
  };
}
