/* eslint-disable no-restricted-globals -- a Node dev tool, never part of the app bundle */
// Draws the launcher PNGs from design/logo/*.svg in a browser tab and saves them into android/app/src/main/res.
// Usage: node tools/rasterize-logo.mjs   then open http://127.0.0.1:8799/ in any browser; the page posts the PNGs back.
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const svg = (n) => readFileSync(`design/logo/${n}.svg`, 'utf8');
const RES = 'android/app/src/main/res';
const page = `<!doctype html><meta charset="utf-8"><body><pre id="log">working…</pre><script>
const SVGS = ${JSON.stringify({ fg: svg('icon-foreground'), full: svg('logo'), mono: svg('notification') })};
const D = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const img = (s) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s); });
const png = (size, draw) => { const c = document.createElement('canvas'); c.width = c.height = size; draw(c.getContext('2d'), size); return c.toDataURL('image/png').split(',')[1]; };
const send = (path, b64) => fetch('/save?path=' + encodeURIComponent(path), { method: 'POST', body: b64 });
(async () => {
  const [fg, full, mono] = await Promise.all([img(SVGS.fg), img(SVGS.full), img(SVGS.mono)]);
  for (const [d, k] of Object.entries(D)) {
    const a = Math.round(108 * k), l = Math.round(48 * k);
    await send('mipmap-' + d + '/ic_launcher_foreground.png', png(a, (x, s) => x.drawImage(fg, 0, 0, s, s)));
    // themed icon: white silhouette inside the 66 % safe zone
    await send('mipmap-' + d + '/ic_launcher_monochrome.png', png(a, (x, s) => { const m = s * 0.5; x.drawImage(mono, (s - m) / 2, (s - m) / 2, m, m); }));
    await send('mipmap-' + d + '/ic_launcher.png', png(l, (x, s) => { x.beginPath(); x.roundRect(0, 0, s, s, s * 0.18); x.clip(); x.drawImage(full, -s * 0.2, -s * 0.2, s * 1.4, s * 1.4); }));
    await send('mipmap-' + d + '/ic_launcher_round.png', png(l, (x, s) => { x.beginPath(); x.arc(s / 2, s / 2, s / 2, 0, Math.PI * 2); x.clip(); x.drawImage(full, -s * 0.2, -s * 0.2, s * 1.4, s * 1.4); }));
  }
  document.getElementById('log').textContent = 'done';
  await fetch('/done');
})();
</script>`;
const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname === '/') { res.setHeader('content-type', 'text/html'); res.end(page); return; }
  if (url.pathname === '/save' && req.method === 'POST') {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const rel = url.searchParams.get('path') ?? '';
      if (!/^mipmap-[a-z]+\/ic_launcher[a-z_]*\.png$/.test(rel)) { res.statusCode = 400; res.end(); return; }
      mkdirSync(`${RES}/${rel.split('/')[0]}`, { recursive: true });
      writeFileSync(`${RES}/${rel}`, Buffer.from(Buffer.concat(chunks).toString(), 'base64'));
      res.end('ok');
    });
    return;
  }
  if (url.pathname === '/done') { res.end('ok'); console.log('all saved'); setTimeout(() => process.exit(0), 200); return; }
  res.statusCode = 404; res.end();
});
server.listen(8799, '127.0.0.1', () => console.log('open http://127.0.0.1:8799/'));
