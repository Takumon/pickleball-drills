// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import preact from '@astrojs/preact';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { categories } from './src/config/categories.ts';

// サイドバーのカテゴリ名の後ろに、ドリルの数を小さく出す（custom.css の .drill-count）。
// 設定を読むときに数えるので、ドリルを足したら開発サーバーを起動し直す
/** @param {string} code カテゴリの記号 */
const drillCount = (code) => {
	const dir = `src/content/docs/drills/${code}`;
	return existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith('.md')).length : 0;
};

/**
 * トップページ（dist/index.html）の head の終わりに、ページのスクリプトが読み込むスクリプトの modulepreload を足す（書き手の指示 2026-12-03:
 * トップページの初期表示を速く）。図のスクリプト（court-anim など）は、ブラウザがページのスクリプトを読んで中を見るまで見つからず、
 * 読み込みが2〜3往復ぶん遅れて、1枚目の図が動き出すのを待たせていた。スタイルシートより後に置き、最初の表示は遅らせない。
 * ビルドのあとで、出来上がったスクリプトの import をたどって足す（Astro はページのスクリプトに modulepreload を付けないため）
 */
const preloadTopScripts = () => {
	let base = '/';
	return {
		name: 'preload-top-scripts',
		hooks: {
			/** @param {{ config: { base: string } }} opts */
			'astro:config:done': ({ config }) => {
				base = config.base.endsWith('/') ? config.base : `${config.base}/`;
			},
			/** @param {{ dir: URL }} opts */
			'astro:build:done': ({ dir }) => {
				const page = new URL('index.html', dir);
				if (!existsSync(page)) return;
				const html = readFileSync(page, 'utf8');
				const entries = [...html.matchAll(/<script type="module" src="([^"]+)"/g)].map((m) => m[1]);
				const seen = new Set(entries);
				/** @type {string[]} */
				const found = [];
				for (const queue = [...entries]; queue.length; ) {
					const src = /** @type {string} */ (queue.shift());
					if (!src.startsWith(base)) continue;
					const code = readFileSync(new URL(src.slice(base.length), dir), 'utf8');
					for (const m of code.matchAll(/(?:\bfrom|\bimport)\s*"(\.\/[^"]+\.js)"/g)) {
						const dep = new URL(m[1], `https://x${src}`).pathname;
						if (seen.has(dep)) continue;
						seen.add(dep);
						found.push(dep);
						queue.push(dep);
					}
				}
				if (found.length === 0) return;
				const links = found.map((s) => `<link rel="modulepreload" href="${s}">`).join('');
				writeFileSync(page, html.replace('</head>', `${links}</head>`));
			},
		},
	};
};

/** この設定が、エージェントの作業ツリー（.claude/worktrees/ の中）にあるか */
const inWorktree = new URL('.', import.meta.url).pathname.includes('/.claude/worktrees/');

// https://astro.build/config
export default defineConfig({
	site: 'https://takumon.github.io',
	base: '/pickleball-drills',
	// 付け替えたドリルの古いページの URL（移り先には base も付ける。vdk001 は、カテゴリ vdk をなくして dnk013 になった。書き手 2026-12-01）
	redirects: {
		'/drills/vdk/vdk001': '/pickleball-drills/drills/dnk/dnk013',
		// rst005・rst006 は rst004 の派生形（low・smash）にまとめた（書き手 2026-12-01）
		'/drills/rst/rst005': '/pickleball-drills/drills/rst/rst004/?variant=low',
		'/drills/rst/rst006': '/pickleball-drills/drills/rst/rst004/?variant=smash',
		// lob006・rst007・spd005 は、lob001・rst003・spd003 の派生形（cross・side・speedup）にまとめた（書き手 2026-12-02）
		'/drills/lob/lob006': '/pickleball-drills/drills/lob/lob001/?variant=cross',
		'/drills/rst/rst007': '/pickleball-drills/drills/rst/rst003/?variant=side',
		'/drills/spd/spd005': '/pickleball-drills/drills/spd/spd003/?variant=speedup',
		// vly006 は vly003 の派生形（tran）にまとめた（書き手 2026-12-02）
		'/drills/vly/vly006': '/pickleball-drills/drills/vly/vly003/?variant=tran',
		// drp004・drp005 は drp003 の派生形（return・serve）にまとめた（書き手 2026-12-02）
		'/drills/drp/drp004': '/pickleball-drills/drills/drp/drp003/?variant=return',
		'/drills/drp/drp005': '/pickleball-drills/drills/drp/drp003/?variant=serve',
		// lob007 は lob004 の派生形 cross（クロスにロブ）、gam011 は gam006 の派生形 smash（スマッシュのリセットから）にまとめた（書き手 2026-12-02）
		'/drills/lob/lob007': '/pickleball-drills/drills/lob/lob004/?variant=cross',
		'/drills/gam/gam011': '/pickleball-drills/drills/gam/gam006/?variant=smash',
	},
	// 古いページの移り先の案内を src/pages/3xx.astro で作る（古いページを ?variant= 付きで開いたときも、練習メニューと同じ読み替えで移るため）
	experimental: { redirectPage: true },
	vite: {
		server: {
			// エージェントの作業ツリー（.claude/worktrees/）は見張らない。そこでのビルドや設定の変更で、
			// 手元の開発サーバーが読み込み直しをして、ページが開けなくなったことがある（2026-11-29）。
			// 作業ツリーの中で動かす開発サーバーは、自分のファイルも同じ形の道にあるので外さない（外すと、ドリルを直しても反映されない）
			watch: { ignored: inWorktree ? [] : ['**/.claude/worktrees/**'] },
		},
	},
	integrations: [
		// ビルダー（/builder/）の画面部品にだけ使う
		preact(),
		preloadTopScripts(),
		starlight({
			title: 'ピックルボール ドリル集',
			// ヘッダーのサイト名の前に、サイトのアイコンと同じボールの絵を出す（題名の文字は残す）
			logo: { src: './src/assets/logo.svg', alt: '' },
			locales: {
				root: { label: '日本語', lang: 'ja' },
			},
			// ヘッダーの GitHub のアイコンは出さない（書き手向けで、外から来た人には要らない。書き手と決めた）
			// ドリルページの見出しは目次に出ない作りで、目次が役に立たないため表示しない（スマホの「目次」バーも消える）
			tableOfContents: false,
			// ヘッダーの検索は使わない（ドリルはカテゴリとサイドバーから押して探す。スマホで文字を打つのは手間。書き手と決めた）
			pagefind: false,
			// ページ下の「前へ」「次へ」は使わないので出さない
			pagination: false,
			customCss: ['./src/styles/custom.css'],
			// 共有のプレビュー画像（og:image）をドリルのページに足す
			routeMiddleware: './src/routeData.ts',
			// iPhone のホーム画面やブックマークのアイコン（npm run og で public/favicon.svg から作る）
			head: [{ tag: 'link', attrs: { rel: 'apple-touch-icon', href: '/pickleball-drills/apple-touch-icon.png' } }],
			components: {
				MarkdownContent: './src/components/MarkdownContent.astro',
				// 元の中身の下に、ライセンスの短い表記を足す（全部のページ）
				Footer: './src/components/Footer.astro',
				// 幅 50rem 以上で、左のサイドバーを閉じる・開くボタンを足す（Sidebar）。閉じておくかは描く前に head で決める（Head。書き手の希望 2026-12-02）
				Sidebar: './src/components/Sidebar.astro',
				Head: './src/components/Head.astro',
				// 端末の設定を見ずにダークで表示し、ライトを選んだ人だけライトにする。選び方は「ダーク」「ライト」の2つ（書き手が決めた 2026-12-04。src/scripts/theme.ts）
				ThemeProvider: './src/components/ThemeProvider.astro',
				ThemeSelect: './src/components/ThemeSelect.astro',
			},
			sidebar: [
				{ label: 'ドリル一覧', slug: 'drills' },
				...categories.map((c) => ({
					label: c.label,
					badge: { text: String(drillCount(c.code)), class: 'drill-count' },
					collapsed: true,
					items: [{ autogenerate: { directory: `drills/${c.code}` } }],
				})),
				// 図の見方・大原則・用語集は、ほぼ書き手しか見ないので、カテゴリのあとに置く（書き手と決めた）
				{ label: '図の見方', slug: 'legend' },
				{ label: '大原則', slug: 'principles' },
				{ label: '用語集', slug: 'glossary' },
				// 練習の記録も、図の見方・大原則・用語集と同じく、ほとんどの人には関係がないので、カテゴリのあと・一番下に置く（書き手の指摘 2026-12-03。前は「ドリル一覧」のすぐ下）。
				// src/pages/history/index.astro は docs のコレクションではないので link で書く。Starlight が base（/pickleball-drills）を付ける
				{ label: '練馬ピックルの練習メニュー', link: '/history/' },
			],
		}),
	],
});
