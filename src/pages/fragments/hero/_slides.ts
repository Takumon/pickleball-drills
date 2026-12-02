/**
 * トップページのカルーセル（HeroCarousel.astro）に並べるドリル。トップページ（index.astro）と、
 * 2枚目からの図の断片（[id].astro）の両方で使うので、ここに置く（名前が _ で始まるファイルは、ページにならない）。
 */
import { getCollection } from 'astro:content';
import { categories } from '../../../config/categories';
import type { Diagram } from '../../../content.config';

// 帯の動く図はカテゴリごとの代表を横にめくるカルーセルにする（書き手と決めた 2026-11-30。前は spd002 の1本だけで、名前もリンクも付けなかった）。
// 各カードにドリル名とページへのリンクを付ける。
// 並べる順のねらい（書き手と決めた 2026-12-02）: 見る人（メンバーとサークルの外の人）に、まず「図が動いて、試合の速い展開が分かる」と感じてもらい、
// 次に「4人でにぎやかに続ける基礎練習」、そのあと「点やルールがあるゲーム形式」を、キッチンだけで動くもの → コート全体を使うものの順に見せる。
// 「練習（ドリル）から試合形式へ」「近い所から広い所へ」と、めくるほど練習の幅が広がるように並べる。
// 1. spd002: 1枚目のまま（書き手と決めた 2026-11-30）。4種類の球（ディンク・スピードアップ・カウンター・リセット）で、試合の速い展開が一目で分かる
// 2. dnk005: 4人が4つの球を同時に打ち合い、1つずつ減って失敗するまでが動く。基礎練習でも4人でにぎやかに続けられると伝わる
// 3. gam001: 点の目盛りが動き、勝ち負けが決まるまでが見える。ゲーム形式の入口（キッチンだけで動く）
// 4. gam004: コーンに当てたら勝ち。的とルールがあるゲーム形式（キッチンだけで動く）
// 5. gam009: ディンクからロブで下げ、7/11 で勝負。前後に大きく動く（コート全体）
// 6. gam010: キッチンとベースラインのキャット&マウス。走らされる側の動きが大きい（コート全体）。最後に一番動きの大きい図を置く
// 外したもの: drp006（ストローク → 5thドロップ）と lob003（ロブ → 下がってボレー）は、書き手が外すと決めた（2026-12-02）
export const HERO_IDS = ['spd002', 'dnk005', 'gam001', 'gam004', 'gam009', 'gam010'];

export interface HeroSlide {
	id: string;
	title: string;
	category: string;
	url: string;
	diagram: Diagram;
}

/** カルーセルのカード（HERO_IDS の順） */
export async function heroSlides(): Promise<HeroSlide[]> {
	const base = import.meta.env.BASE_URL.replace(/\/$/, '');
	const docs = await getCollection('docs', (e) => !!e.data.drill);
	return HERO_IDS.map((id) => {
		const e = docs.find((x) => x.data.drill!.id === id);
		const d = e?.data.drill;
		if (!e || !d?.diagram) throw new Error(`トップページ: ${id} の図がない`);
		const category = categories.find((c) => c.code === d.category)?.label ?? '';
		return { id, title: e.data.title, category, url: `${base}/${e.id}/`, diagram: d.diagram };
	});
}
