/**
 * トップページの帯の動く図（HeroCarousel.astro）に流すドリル。トップページ（index.astro）と、
 * 2枚目からの図の断片（[id].astro）の両方で使うので、ここに置く（名前が _ で始まるファイルは、ページにならない）。
 * 並べるドリル・派生形・見せる手の範囲と、その決まりは src/config/hero.ts（HERO_STORIES）に書く。
 */
import { getCollection } from 'astro:content';
import { categories } from '../../../config/categories';
import { HERO_STORIES } from '../../../config/hero';
import { resolveVariants } from '../../../lib/drill-variants';
import type { Diagram } from '../../../content.config';

export interface HeroSlide {
	id: string;
	title: string;
	category: string;
	/** ドリルのページ（派生形を決めたときは ?variant= 付き） */
	url: string;
	diagram: Diagram;
	/** 見せ始める手・見せ終わる手（1から数える。src/config/hero.ts） */
	from: number;
	to: number;
}

/** 帯の図（HERO_STORIES の順）。ドリル・派生形・図がないとき、手の範囲の書き方がおかしいときは、ビルドを止める */
export async function heroSlides(): Promise<HeroSlide[]> {
	const base = import.meta.env.BASE_URL.replace(/\/$/, '');
	const docs = await getCollection('docs', (e) => !!e.data.drill);
	// 断片のページ（/fragments/hero/<id>/）はドリル ID ごとに作るので、同じドリルを2回は並べない
	const dup = HERO_STORIES.find((s, i) => HERO_STORIES.findIndex((t) => t.id === s.id) !== i);
	if (dup) throw new Error(`トップページの帯: ${dup.id} が2回ある（src/config/hero.ts）`);
	return HERO_STORIES.map(({ id, variant, from, to }) => {
		const e = docs.find((x) => x.data.drill!.id === id);
		const d = e?.data.drill;
		if (!e || !d) throw new Error(`トップページの帯: ${id} のドリルがない（src/config/hero.ts）`);
		let diagram = d.diagram;
		let query = '';
		if (variant) {
			const v = resolveVariants(d).find((x) => x.key === variant);
			if (!v) throw new Error(`トップページの帯: ${id} に派生形 ${variant} がない（src/config/hero.ts）`);
			diagram = v.diagram;
			// 図で描いている派生形なら、ふつうのページの URL のまま
			if (!v.isDefault) query = `?variant=${variant}`;
		}
		if (!diagram) throw new Error(`トップページの帯: ${id} の図がない`);
		if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from)
			throw new Error(`トップページの帯: ${id} の手の範囲（from: ${from}, to: ${to}）は、1 ≦ from ≦ to の整数で書く（src/config/hero.ts）`);
		const category = categories.find((c) => c.code === d.category)?.label ?? '';
		return { id, title: e.data.title, category, url: `${base}/${e.id}/${query}`, diagram, from, to };
	});
}
