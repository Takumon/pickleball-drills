// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import preact from '@astrojs/preact';
import { existsSync, readdirSync } from 'node:fs';
import { categories } from './src/config/categories.ts';

// サイドバーのカテゴリ名の後ろに、ドリルの数を小さく出す（custom.css の .drill-count）。
// 設定を読むときに数えるので、ドリルを足したら開発サーバーを起動し直す
/** @param {string} code カテゴリの記号 */
const drillCount = (code) => {
	const dir = `src/content/docs/drills/${code}`;
	return existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith('.md')).length : 0;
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
		// 4th007・4th008・4th009 は 4th010 の派生形（打ち方 flick・roll・punch × 手）にまとめた（書き手 2026-12-02）。
		// 移り先は古いドリルの図の派生形（フォア）。古いページを ?variant=bh 付きで開いたときは、src/pages/3xx.astro が手の軸を bh にして移る
		'/drills/4th/4th007': '/pickleball-drills/drills/4th/4th010/?variant=flick.fh',
		'/drills/4th/4th008': '/pickleball-drills/drills/4th/4th010/?variant=roll.fh',
		'/drills/4th/4th009': '/pickleball-drills/drills/4th/4th010/?variant=punch.fh',
		// lob007 は lob004 の派生形（ロブの向き cross × 手）、gam011 は gam006 の派生形（始め方 smash × 得点）にまとめた（書き手 2026-12-02）
		'/drills/lob/lob007': '/pickleball-drills/drills/lob/lob004/?variant=cross.fh',
		'/drills/gam/gam011': '/pickleball-drills/drills/gam/gam006/?variant=smash.normal',
	},
	// 古いページの移り先の案内を src/pages/3xx.astro で作る（開いた URL の ?variant= を、まとめた先の派生形に読み替えて移るため）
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
			],
		}),
	],
});
