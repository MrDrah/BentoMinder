// QA US-E13-10/AC9: the public account-deletion page (public/account-deletion.html) and its copy against the app, the privacy policy
// and design/copy.md. Parsed with the DOM; no network.
import { readFileSync } from 'node:fs';
import { describe, expect, it, test } from 'vitest';
import { en } from '../../../../src/i18n/en.ts';
import { ja } from '../../../../src/i18n/ja.ts';

const html = readFileSync('public/account-deletion.html', 'utf8');
const doc = new DOMParser().parseFromString(html, 'text/html');
const CONTACT = 'q.milavec+bentominder@gmail.com';
const jaText = (): string => [...doc.querySelectorAll('main > *')].filter((e) => e.closest('[lang="en"]') === null).map((e) => e.textContent ?? '').join('\n');
const enText = (): string => [...doc.querySelectorAll('main [lang="en"]')].map((e) => e.textContent ?? '').join('\n');

describe('US-E13-10/AC9 the public page', () => {
  it('US-E13-10/AC9 it is valid enough to be served as a page: doctype, lang on <html>, charset, viewport, a title, one main landmark, no scripts, no external requests', () => {
    expect(html.trimStart().toLowerCase().startsWith('<!doctype html>')).toBe(true);
    expect(doc.documentElement.getAttribute('lang')).toBe('ja');
    expect(doc.querySelector('meta[charset]')?.getAttribute('charset')?.toLowerCase()).toBe('utf-8');
    expect(doc.querySelector('meta[name="viewport"]')?.getAttribute('content')).toContain('width=device-width');
    expect(doc.title.length).toBeGreaterThan(5);
    expect(doc.querySelectorAll('main')).toHaveLength(1);
    expect(doc.querySelectorAll('script')).toHaveLength(0);
    expect(html).not.toMatch(/(?:src|href)=["']https?:\/\//i); // nothing is loaded from elsewhere (privacy, offline)
    expect(html).not.toMatch(/\son[a-z]+=/i);
  });

  it('US-E13-10/AC9 it is bilingual: Japanese by default, every English block carries lang="en", both languages cover how-in-app and how-by-e-mail', () => {
    expect(doc.querySelectorAll('[lang="en"]').length).toBeGreaterThanOrEqual(5);
    expect(jaText()).toContain('アカウントを削除');
    expect(jaText()).toContain('メール');
    expect(enText()).toContain('Delete account');
    expect(enText().toLowerCase()).toContain('e-mail');
    // no untagged English paragraphs hiding in the Japanese part
    for (const p of doc.querySelectorAll('main p, main li, main h1, main h2')) {
      if (p.closest('[lang="en"]') !== null) continue;
      expect(/[ぁ-んァ-ン一-龠]/.test(p.textContent ?? ''), (p.textContent ?? '').slice(0, 40)).toBe(true);
    }
  });

  it('US-E13-10/AC9 the e-mail way: a mailto link to the public contact address of the app\'s own consent text, in both languages, with a subject; no other address or personal data', () => {
    const links = [...doc.querySelectorAll('a[href^="mailto:"]')];
    expect(links.length).toBeGreaterThanOrEqual(2);
    for (const a of links) expect(decodeURIComponent(a.getAttribute('href')!.slice(7).split('?')[0]!)).toBe(CONTACT);
    expect(ja['consent.cloud.contact']).toContain(CONTACT); // the same address the app already publishes
    expect(en['consent.cloud.contact']).toContain(CONTACT);
    const emails = html.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? [];
    expect(new Set(emails)).toEqual(new Set([CONTACT]));
    expect(html).not.toMatch(/\+?\d{2,4}[-\s]\d{2,4}[-\s]\d{3,4}/); // no phone number
    expect(html).not.toMatch(/〒|郵便|address:|Street|Tokyo|東京都/i); // no postal address
    expect(html).not.toMatch(/\.(?:github|facebook|x|twitter)\.(?:com|io)/i);
  });

  it('US-E13-10/AC9 the in-app steps name the real labels: Settings, Account, Delete account, the typed word (ja)', () => {
    const j = jaText();
    expect(j).toContain(`「${ja['nav.settings']}」`);
    expect(j).toContain(`「${ja['auth.account.section']}」`);
    expect(j).toContain(`「${ja['auth.account.delete']}」`);
    expect(j).toContain(`「${ja['family.typed.word']}」`);
    expect(j).toContain(`「${ja['data.deleteAll']}」`);
    const e = enText();
    expect(e).toContain(`"${en['auth.account.delete']}"`);
    expect(e).toContain(en['auth.account.section']);
    expect(e).toContain(en['nav.settings']);
    expect(e).toContain(`"${en['data.deleteAll']}"`);
  });

  it('US-E13-10/AC9 what is deleted matches the dialog: sign-in account, family data when last member, otherwise only leaves, device data, cannot be undone', () => {
    const j = jaText();
    for (const k of ['ログイン用のアカウント', '最後の1人', '抜けるだけ', 'この端末のデータ', '元に戻せません']) expect(j, k).toContain(k);
    const e = enText().toLowerCase();
    for (const k of ['sign-in account', 'last member', 'only leave', 'on this device', 'cannot be undone']) expect(e, k).toContain(k);
  });

  // E13D-D04 (P3): the English steps tell an English user to type the Japanese word 「削除する」, but the English dialog asks for
  // "Delete" (family.typed.word in en.ts) and does not accept the Japanese word. An English reader following the page cannot unlock the button.
  test.fails('E13D-D04 the English step names the word the English dialog actually asks for', () => {
    const steps = [...doc.querySelectorAll('ol[lang="en"] li')].map((l) => l.textContent ?? '').join(' ');
    expect(steps).toContain(en['family.typed.word']);
    expect(steps).not.toContain('削除する');
  });

  it('US-E13-10/AC9 no layout that breaks at 360 px by construction: no fixed widths over 360, no tables, images are small and have empty alt', () => {
    const widths = [...html.matchAll(/(?<![-\w])width:\s*(\d+(?:\.\d+)?)px/g)].map((m) => Number(m[1]));
    expect(Math.max(0, ...widths)).toBeLessThanOrEqual(360);
    expect(doc.querySelectorAll('table, pre, iframe')).toHaveLength(0);
    for (const img of doc.querySelectorAll('img')) {
      expect(img.getAttribute('alt')).toBe('');
      expect(Number(img.getAttribute('width') ?? 0)).toBeLessThanOrEqual(64);
    }
    expect(html).toMatch(/max-width:\s*40rem/);
  });

  it('US-E13-10/AC9 headings are in order and the page has dark-mode colours (prefers-color-scheme) as the app does', () => {
    const levels = [...doc.querySelectorAll('h1, h2, h3')].map((h) => Number(h.tagName[1]));
    expect(levels[0]).toBe(1);
    for (let i = 1; i < levels.length; i += 1) expect(levels[i]! - levels[i - 1]!).toBeLessThanOrEqual(1);
    expect(html).toContain('prefers-color-scheme: dark');
  });

  it('US-E13-10/AC9 the page is served from the site root: it sits in public/ (copied to dist), and the favicon it links exists', () => {
    const icon = doc.querySelector('link[rel="icon"]')?.getAttribute('href') ?? '';
    expect(icon.startsWith('./')).toBe(true);
    expect(() => readFileSync(`public/${icon.slice(2)}`)).not.toThrow();
  });
});

describe('US-E13-10 copy consistency with docs/legal/privacy-policy.md section 5 and design/copy.md', () => {
  const policy = readFileSync('docs/legal/privacy-policy.md', 'utf8');
  const copy = readFileSync('design/copy.md', 'utf8');

  it('US-E13-10/AC1 every auth.account.delete.* string of the app is the string in design/copy.md (ja and en), row by row', () => {
    const rows = [...copy.matchAll(/^\|\s*(auth\.account\.delete[\w.]*)\s*\|\s*(.*?)\s*\|\s*(.*?)\s*\|/gm)];
    expect(rows.length).toBeGreaterThanOrEqual(8);
    for (const [, key, jaCell, enCell] of rows) {
      expect((ja as Record<string, string>)[key!], key).toBe(jaCell);
      expect((en as Record<string, string>)[key!], key).toBe(enCell);
    }
  });

  it('US-E13-10/AC1 the dialog says what policy section 5 says about the family data: the last member deletes it, otherwise the parent only leaves', () => {
    const s5 = policy.slice(policy.indexOf('### 5.'), policy.indexOf('### 6.'));
    expect(s5).toContain('家族を抜ける');
    expect(s5).toContain('サーバーのデータが削除されます');
    expect(ja['auth.account.delete.family']).toContain('最後のメンバー');
    expect(ja['auth.account.delete.family']).toContain('共有のデータはそのまま残ります');
  });

  // E13D-D05 (P4): the privacy policy still carries the build-time placeholder for the account deletion line although the feature
  // and the public page now exist (it is the text published for Google Play).
  test.fails('E13D-D05 privacy-policy.md section 5 no longer has the "[...]" placeholder for account deletion, in ja and en, and names the page', () => {
    for (const heading of ['### 5. 保存期間と削除', '### 5. Retention and deletion']) {
      const at = policy.indexOf(heading);
      const s5 = policy.slice(at, policy.indexOf('###', at + 5));
      expect(s5, heading).not.toMatch(/\[[^\]]*(?:必ず用意|Must exist)[^\]]*\]/);
      expect(s5, heading).toContain('account-deletion');
    }
  });
});
