/* eslint-disable no-restricted-globals -- a Node dev tool, never part of the app bundle */
// Draws the Google Play store graphics from design/logo/logo.svg in a browser tab and saves them to design/store/:
// icon-512.png (512x512) and feature-graphic.png (1024x500).
// Usage: node tools/store-graphics.mjs   then open http://127.0.0.1:8798/ in any browser; the page posts the PNGs back.
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const logo = readFileSync('design/logo/logo.svg', 'utf8');
const page = `<!doctype html><meta charset="utf-8"><body><pre id="log">working…</pre><script>
const LOGO = ${JSON.stringify(logo)};
const img = (s) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s); });
const canvas = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); return c.toDataURL('image/png').split(',')[1]; };
const send = (name, b64) => fetch('/save?name=' + name, { method: 'POST', body: b64 });
(async () => {
  const logoImg = await img(LOGO);
  // Play applies its own rounded mask: the icon is a full square.
  await send('icon-512.png', canvas(512, 512, (x, w, h) => x.drawImage(logoImg, 0, 0, w, h)));
  await send('feature-graphic.png', canvas(1024, 500, (x, w, h) => {
    x.fillStyle = '#F5D6A8'; x.fillRect(0, 0, w, h);
    x.drawImage(logoImg, 30, 40, 420, 420); // the logo background is the same cream, so it blends in
    x.fillStyle = '#1B2A4A'; x.textBaseline = 'alphabetic';
    x.font = 'bold 78px "Yu Gothic UI", "Meiryo", "Segoe UI", sans-serif'; x.fillText('BentoMinder', 474, 250);
    x.font = '600 46px "Yu Gothic UI", "Meiryo", "Segoe UI", sans-serif'; x.fillText('おべんとう、忘れない。', 484, 330);
    x.fillStyle = '#3F4B66'; x.font = '32px "Yu Gothic UI", "Meiryo", "Segoe UI", sans-serif'; x.fillText('給食とお弁当の予定を、家族で。', 486, 395);
  }));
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
      const name = url.searchParams.get('name') ?? '';
      if (!/^(icon-512|feature-graphic)\.png$/.test(name)) { res.statusCode = 400; res.end(); return; }
      mkdirSync('design/store', { recursive: true });
      writeFileSync(`design/store/${name}`, Buffer.from(Buffer.concat(chunks).toString(), 'base64'));
      res.end('ok');
    });
    return;
  }
  if (url.pathname === '/done') { res.end('ok'); console.log('all saved'); setTimeout(() => process.exit(0), 200); return; }
  res.statusCode = 404; res.end();
});
server.listen(8798, '127.0.0.1', () => console.log('open http://127.0.0.1:8798/'));
