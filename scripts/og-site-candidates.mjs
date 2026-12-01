// サイト共通の共有画像（public/og/site.png）の案を画像にする。見比べるためだけで、本番の画像と manifest.json は変えない。
//
//   node scripts/og-site-candidates.mjs        全部の案を作る
//   node scripts/og-site-candidates.mjs 4 5    案4と案5だけ作る
//
// 案のページ（src/pages/og/site-candidates/[n].astro）を、OG_SITE_CANDIDATES を付けてビルドしたときだけ作り、
// ブラウザで撮って public/og/site-candidates/site-<n>.png（1200×630）に書き出す。開発用のページ /dev/og-site/ で見比べる。
// dist には案のページが残るが、デプロイは CI がビルドし直すので本番には入らない。
// 撮り方は scripts/og-images.mjs と同じ（この PC の Google Chrome、なければ playwright-core の Chromium）。
import { execSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';

const OUT = 'public/og/site-candidates';
const DIST = 'dist';
const BASE = '/pickleball-drills';
// 作る案の番号（引数で選べる。例: node scripts/og-site-candidates.mjs 4 5。書かなければ全部）
const ALL = ['1', '2', '3', '4', '5', '6', '7', '8'];
const CANDIDATES = process.argv.slice(2).length ? process.argv.slice(2) : ALL;

execSync('npx astro build', { stdio: 'ignore', env: { ...process.env, OG_SITE_CANDIDATES: '1' } });
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = createServer((req, res) => {
	const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
	if (!path.startsWith(BASE)) return res.writeHead(404).end();
	let file = join(DIST, path.slice(BASE.length));
	if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
	if (!existsSync(file)) return res.writeHead(404).end();
	res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const port = server.address().port;

const { chromium } = await import('playwright-core');
let browser;
try {
	browser = await chromium.launch({ channel: 'chrome' });
} catch {
	browser = await chromium.launch();
}
mkdirSync(OUT, { recursive: true });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
for (const n of CANDIDATES) {
	await page.goto(`http://127.0.0.1:${port}${BASE}/og/site-candidates/${n}/`, { waitUntil: 'networkidle' });
	await page.evaluate(() => document.fonts.ready);
	await page.screenshot({ path: join(OUT, `site-${n}.png`) });
}
await browser.close();
server.close();
console.log(`[og] サイト共通の画像の案を ${CANDIDATES.length} 枚作りました（${OUT}/）`);
