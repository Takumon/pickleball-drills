/**
 * ドリルの一覧データ。メニュー表示とビルダーが読み込む。
 * 並びはカテゴリの順 → 表示順（sidebar.order）。
 * description・focus・steps・og は、ビルダーの「ドリルを探す」で足す前に中身を思い出すためのもの（一覧の行と、マウスを乗せたときのカード）。
 * メニュー表示もスマホで読み込むので、やり方は最初の3つまでにし、大きくしすぎない。
 */
import { existsSync, readFileSync } from 'node:fs';
import { getCollection } from 'astro:content';
import { categories } from '../config/categories';
import type { CatalogDrill } from '../lib/menu';
import { rallyLabel } from '../config/drill-display';
import { drillPeople } from '../lib/drill-people';

/** ビルダーのカードに出すやり方の数 */
const PEEK_STEPS = 3;

export async function GET() {
	const base = import.meta.env.BASE_URL.replace(/\/$/, '');
	// 共有の画像の URL は、ドリル一覧の小さな図と同じ作り方（src/components/DrillIndex.astro。画像を作り直したら ?v= が変わる）
	const manifest: Record<string, string> = existsSync('public/og/manifest.json') ? JSON.parse(readFileSync('public/og/manifest.json', 'utf8')) : {};
	const docs = await getCollection('docs', (e) => !!e.data.drill);
	const catIndex = (code: string) => categories.findIndex((c) => c.code === code);
	const list: CatalogDrill[] = docs
		.map((e) => {
			const d = e.data.drill!;
			// 図で描いている派生形が練習の目的・やり方を上書きしていれば、そちらを使う（ドリルのページを開いたときに出る中身。src/lib/drill-variants.ts）
			const dv = d.variants.find((v) => v.default);
			const steps = dv?.steps ?? d.steps;
			const hash = manifest[d.id];
			return {
				id: d.id,
				title: e.data.title,
				rally: rallyLabel(d.diagram?.rally),
				category: d.category,
				categoryLabel: categories.find((c) => c.code === d.category)?.label ?? d.category,
				subCategories: d.subCategories ?? [],
				people: drillPeople(d),
				order: e.data.sidebar?.order ?? 999,
				url: `${base}/${e.id}/`,
				fragment: `${base}/fragments/${d.id}/`,
				// デフォルト（図で描いている派生形）を先頭に並べる。ビルダーでは最初の派生形がデフォルトと分かるように
				variants: [...d.variants]
					.sort((a, b) => Number(b.default) - Number(a.default))
					.map((v) => ({ key: v.key, name: v.name, default: v.default })),
				builderDefault: d.builderDefault,
				description: e.data.description,
				focus: dv?.focus || d.focus,
				steps: steps.slice(0, PEEK_STEPS),
				stepCount: steps.length,
				og: existsSync(`public/og/${d.id}.png`) ? `${base}/og/${d.id}.png${hash ? `?v=${hash.slice(0, 8)}` : ''}` : undefined,
			};
		})
		.sort((a, b) => catIndex(a.category) - catIndex(b.category) || a.order - b.order || a.id.localeCompare(b.id));
	return new Response(JSON.stringify(list), { headers: { 'content-type': 'application/json; charset=utf-8' } });
}
