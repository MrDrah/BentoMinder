// Settings account card and the sign-out confirm dialog (components §15.3, §15.4; US-E13-05).
import { useRef, useState } from 'react';
import { useApp } from '../app-store.tsx';
import { Dialog } from '../components/Controls.tsx';
import { ConfirmDialog } from '../sync/family/ConfirmDialog.tsx';
import { useFamily, useOnline } from '../sync/hooks.ts';
import { useAccount } from './account-context.tsx';

export function AccountSection() {
  const { t, startOver } = useApp();
  const account = useAccount();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [photoBroken, setPhotoBroken] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // US-E13-10/AC7: once the server has deleted the account, a retry (after a failed local step) does not ask it again.
  const cloudDone = useRef(false);
  const fam = useFamily(); // non-null only when sync is available in this build (the hosted app)
  const online = useOnline();
  if (account === null) return null;
  const { user } = account;

  /** US-E13-10: the cloud first; only after it succeeded the device is wiped, then the session ends (login screen). */
  const deleteAccount = async () => {
    if (fam === null) return;
    if (!cloudDone.current) {
      await fam.sync.family.deleteAccount();
      cloudDone.current = true;
    }
    await startOver();
    if (!(await account.signOut())) throw new Error('sign-out failed');
  };

  const name = (user.displayName ?? '').trim();
  const email = (user.email ?? '').trim();
  // US-E13-08/AC11: a password account has no photo; its e-mail is the name line and is not repeated.
  const isPassword = user.provider === 'password';
  const shownName = isPassword && email !== '' ? email : name !== '' ? name : email !== '' ? email : t('auth.account.noName');
  const initial = Array.from(isPassword ? email : name !== '' ? name : email)[0] ?? '';

  const confirm = async () => {
    setBusy(true);
    setFailed(false);
    const ok = await account.signOut();
    // On success the shell replaces this screen with the login screen; only a failure comes back here.
    if (!ok) {
      setBusy(false);
      setFailed(true);
    }
  };

  return (
    <section className="card account" aria-labelledby="settings-account-title" data-testid="settings-account">
      <h2 id="settings-account-title" className="card__title">
        {t('auth.account.section')}
      </h2>
      <div className="account__row">
        {!isPassword && user.photoUrl !== null && !photoBroken ? (
          // Decorative: the name is next to it (US-E13-05/AC1). Google's own image host, display only.
          <img className="account__avatar" src={user.photoUrl} alt="" referrerPolicy="no-referrer" onError={() => setPhotoBroken(true)} data-testid="account-avatar" />
        ) : (
          <span className="account__avatar account__avatar--initial" aria-hidden="true" data-testid="account-avatar">
            {initial}
          </span>
        )}
        <div className="account__text">
          <p className={`account__name${name === '' && email === '' ? ' account__name--empty' : ''}`} title={shownName} data-testid="account-name">
            {shownName}
          </p>
          {!isPassword && email !== '' && (
            <p className="account__email" title={email} data-testid="account-email">
              {email}
            </p>
          )}
          <p className="account__caption">{t(isPassword ? 'auth.account.password' : 'auth.account.google')}</p>
        </div>
      </div>
      <button type="button" className="btn btn--destructive-text btn--block account__signout" data-testid="account-sign-out" onClick={() => setAsking(true)}>
        {t('auth.signOut')}
      </button>
      {fam !== null && (
        <button type="button" className="btn btn--destructive-text btn--block account__delete" data-testid="account-delete" onClick={() => setDeleting(true)}>
          {t('auth.account.delete')}
        </button>
      )}
      {deleting && fam !== null && (
        <ConfirmDialog
          name="delete-account"
          title={t('auth.account.delete.title')}
          body={
            <>
              <p>{t('auth.account.delete.intro')}</p>
              <ul data-testid="delete-account-list">
                <li>{t('auth.account.delete.account')}</li>
                <li>{t('auth.account.delete.family')}</li>
                <li>{t('auth.account.delete.device')}</li>
              </ul>
              <p>{t('auth.account.delete.undone')}</p>
            </>
          }
          confirmLabel={t('auth.account.delete.confirm')}
          typed={t('family.typed.word')}
          needsNetwork
          online={online}
          errorText={t('auth.account.delete.failed')}
          onClose={() => setDeleting(false)}
          onConfirm={deleteAccount}
        />
      )}
      {asking && (
        <Dialog
          name="sign-out"
          alert
          lockWhileBusy
          busy={busy}
          title={t('auth.signOut.title')}
          body={<p>{t('auth.signOut.body')}</p>}
          confirmLabel={busy ? t('auth.signOut.busy') : t('auth.signOut.confirm')}
          cancelLabel={t('auth.signOut.cancel')}
          error={failed ? t('auth.signOut.failed') : null}
          errorTestId="dialog-sign-out-error"
          onConfirm={() => void confirm()}
          onCancel={() => {
            setAsking(false);
            setFailed(false);
          }}
        />
      )}
    </section>
  );
}
