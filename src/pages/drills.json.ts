/**
 * ドリルの一覧データ。メニュー表示とビルダーが読み込む。
 * 並びはカテゴリの順 → 表示順（sidebar.order）。
 */
import { getCollection } from 'astro:content';
import { categories } from '../config/categories';
import type { CatalogDrill } from '../lib/menu';
import { rallyLabel } from '../config/drill-display';
import { drillPeople } from '../lib/drill-people';
import { drillAxes } from '../lib/variants';

export async function GET() {
	const base = import.meta.env.BASE_URL.replace(/\/$/, '');
	const docs = await getCollection('docs', (e) => !!e.data.drill);
	const catIndex = (code: string) => categories.findIndex((c) => c.code === code);
	const list: CatalogDrill[] = docs
		.map((e) => {
			const d = e.data.drill!;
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
				// 派生形の軸（src/lib/variants.ts）。軸ごとに、デフォルト（図で描いている選択肢）を先頭に並べる。ビルダーでは最初の選択肢がデフォルトと分かるように
				axes: drillAxes(d).map((a) => ({
					label: a.label,
					options: [...a.options].sort((x, y) => Number(!!y.default) - Number(!!x.default)).map((o) => ({ key: o.key, name: o.name, default: o.default })),
				})),
				builderDefault: d.builderDefault,
			};
		})
		.sort((a, b) => catIndex(a.category) - catIndex(b.category) || a.order - b.order || a.id.localeCompare(b.id));
	return new Response(JSON.stringify(list), { headers: { 'content-type': 'application/json; charset=utf-8' } });
}
