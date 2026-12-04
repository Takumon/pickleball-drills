/**
 * ビルダーの「ドリルを探す」だけが読むデータ（ドリルの ID ごとの説明・練習の目的・やり方の最初の3つ・共有の画像）。
 * 一覧の行の説明と、マウスを乗せたときの中身のカードに使う。並びや名前などは /drills.json から読む。
 * /drills.json はメニュー表示も読む（体育館でスマホで開く）ので、ビルダーしか使わないものはこちらに分け、メニュー表示を重くしない。
 */
import { existsSync, readFileSync } from 'node:fs';
import { getCollection } from 'astro:content';
import type { CatalogPeek } from '../lib/menu';

/** カードに出すやり方の数 */
const PEEK_STEPS = 3;

export async function GET() {
	const base = import.meta.env.BASE_URL.replace(/\/$/, '');
	// 共有の画像の URL は、ドリル一覧の小さな図と同じ作り方（src/components/DrillIndex.astro。画像を作り直したら ?v= が変わる）
	const manifest: Record<string, string> = existsSync('public/og/manifest.json') ? JSON.parse(readFileSync('public/og/manifest.json', 'utf8')) : {};
	const docs = await getCollection('docs', (e) => !!e.data.drill);
	const peeks: Record<string, CatalogPeek> = {};
	for (const e of docs.sort((a, b) => a.data.drill!.id.localeCompare(b.data.drill!.id))) {
		const d = e.data.drill!;
		// 図で描いている派生形が練習の目的・やり方を上書きしていれば、そちらを使う（ドリルのページを開いたときに出る中身。src/lib/drill-variants.ts）
		const dv = d.variants.find((v) => v.default);
		const steps = dv?.steps ?? d.steps;
		const hash = manifest[d.id];
		peeks[d.id] = {
			description: e.data.description,
			focus: dv?.focus || d.focus,
			steps: steps.slice(0, PEEK_STEPS),
			stepCount: steps.length,
			// カードは共有の画像の右の図の枠だけを見せるので、図のないドリル（枠が空）には入れない（カードは画像の代わりに名前を出す）
			og: d.diagram && existsSync(`public/og/${d.id}.png`) ? `${base}/og/${d.id}.png${hash ? `?v=${hash.slice(0, 8)}` : ''}` : undefined,
		};
	}
	return new Response(JSON.stringify(peeks), { headers: { 'content-type': 'application/json; charset=utf-8' } });
}
