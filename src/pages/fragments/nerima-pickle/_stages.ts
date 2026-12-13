/**
 * 練馬ピックルの紹介ページ（src/pages/nerima-pickle.astro）で、4つの段を順に見せる動く図。
 * 紹介ページと、2段目からの図の断片（[n].astro）の両方で使うので、ここに置く（名前が _ で始まるファイルは、ページにならない）。
 *
 * 見せるのは、練習の記録にある1回の練習会（SESSION_KEY）の4つの段から、1本ずつ選んだドリル（回は書き手と決めた 2026-12-07。段の名前は src/config/nerima-pickle.ts。
 * どのドリルを選ぶかは私が決めた。書き手はこの図で紹介ページの公開を決めた 2026-12-07）。選び方: 段が上がるごとに、練習役の立つ所・打つ前の流れ・人数が試合に近づくことが、図だけで分かるもの。
 * - 基礎: drp001（トランから、球出しの球をストレートに落とす。2人・2手）
 * - 応用: drp002（トランから、球出しの球をクロスに落とす。コースがクロスになる）
 * - 実戦形式: drp003 の serve（サーブ → リターン → 3rdドロップ。球出しではなく、試合と同じ3球の流れ）
 * - 対戦形式: gam005 の drop（3段目と同じ3球のあと、1対1でキッチンに上がるまで）
 * 3段目と4段目はどちらもサーブ・リターン・3rdドロップの3球で始まる（ただし、サーブを打つ人は、3段目は手前、4段目は奥）。
 * 12/12 前半の記録を実際にやった内容に直したので、応用と対戦形式の図を、実際にやったドリルに替えた（書き手が決めた 2026-12-13。前は drp003・gam013）。
 * そのため、上の選び方（立つ所・人数が試合に近づく）は、基礎と応用（どちらもトラン）、実戦形式と対戦形式（どちらも2人）では成り立たない。
 *
 * 見せる手の範囲（from・to）はトップページの帯（src/config/hero.ts）と同じ決まりで、図の手の番号（1から数える）で書く。
 * 段・ドリル・派生形が練習の記録のその回の段に入っていないとき、範囲の書き方がおかしいときは、ビルドを止める。
 */
import { getCollection } from 'astro:content';
import { blocks, drillName, type CatalogDrill } from '../../../lib/menu';
import { resolveVariants } from '../../../lib/drill-variants';
import { PRACTICE_HISTORY, sessionIds, sessionMenu } from '../../../data/practice-history';
import type { Diagram } from '../../../content.config';
import { NP_STAGE_LABELS } from '../../../config/nerima-pickle';

/** 見せる練習会の回の id（練習の記録の回の id。短い URL /m/<id>/ にも使う） */
export const SESSION_KEY = '2026-12-12';

/**
 * このページの図だけの再生の速さ（何倍速か）。書き手の指摘（2026-12-07）: 1手1手が遅く、じっと見ていられない。パッと見て分かるように。
 * ドリルのページの図は今までどおり（PM が決めた）。図のデータの playbackRate（court-anim.ts が図の時計をこの倍率で進める。
 * 手と手の間・範囲の終わりの止まりも同じ倍率で短くなる）に掛けて渡すので、描画の共通のファイルは変えない。
 * 2.2倍は速すぎて追えなかった（書き手の指摘 2026-12-07）ので 1.6倍にした。
 * 3段目と4段目には、さらに段ごとの倍率（PICKS の speed）を掛ける（書き手が決めた 2026-12-12。下の PICKS）。
 */
const PLAYBACK_RATE = 1.6;

/**
 * 4つの段。段の名前は src/config/nerima-pickle.ts（書き手が決めた 2026-12-07。練習の記録の見出しも同じ名前にそろえた）。
 * 練習の記録のその回の段の見出しは「<テーマの短い名前><丸数字> <段の名前>」なので、照らし合わせる見出し（の頭）も段の名前から作る。
 *
 * 1周を短くする決まり（書き手が決めた 2026-12-12。書き手の指摘: 4つの段を一通り見るのに時間がかかる。リールを撮ったときと同じ形にする）:
 * - 1段目と2段目は球出しからドロップまでの1往復（2手）を1回だけ見せる（plays: 1）。前は2回見せていた。
 * - 3段目と4段目は PLAYBACK_RATE の 1.5倍で再生する（speed: 1.5。1.6 × 1.5 = 2.4倍速）。見せる手の範囲と回数は変えない。
 * 1段を見せる時間（400px の幅で、前の応用 drp003・対戦形式 gam013 のときに測った。今は測り直していない）は、基礎 約2.2秒・応用 約2.6秒・実戦形式 約2.9秒・対戦形式 約4.7秒で、1周 約12.4秒。
 * 前は 基礎 約4.4秒・応用 約5.2秒・実戦形式 約4.4秒・対戦形式 約7.0秒で、1周 約20.9秒だった。
 */
const HEADING_TOPIC = '3rdドロップ';
const PICKS = [
	{ item: 'drp001', from: 1, to: 2, plays: 1, speed: 1 },
	{ item: 'drp002', from: 1, to: 2, plays: 1, speed: 1 },
	{ item: 'drp003.serve', from: 1, to: 3, plays: 1, speed: 1.5 },
	// サーブ・リターン・3rdドロップのあと、キッチンに着くまで（4手目）
	{ item: 'gam005.drop', from: 1, to: 4, plays: 1, speed: 1.5 },
];
if (PICKS.length !== NP_STAGE_LABELS.length)
	throw new Error('練馬ピックルの紹介ページ: 段の名前（src/config/nerima-pickle.ts）と段（_stages.ts の PICKS）の数が合わない');
const STAGES = PICKS.map((p, i) => ({ ...p, label: NP_STAGE_LABELS[i], heading: `${HEADING_TOPIC}${'①②③④'[i]} ${NP_STAGE_LABELS[i]}` }));

export interface Stage {
	/** 段の名前（基礎・応用・実戦形式・対戦形式） */
	label: string;
	/** ドリルの名前（練習の記録・練習メニューと同じ決まり drillName） */
	name: string;
	/** ドリルのページ（派生形を決めたときは ?variant= 付き） */
	url: string;
	diagram: Diagram;
	from: number;
	to: number;
	/** 範囲を続けて何回再生してから次の段へ送るか（今はどの段も1回。上の PICKS の決まり） */
	plays: number;
}

export interface StagesData {
	theme: string;
	/** その回の練習メニュー（短い URL） */
	menuUrl: string;
	stages: Stage[];
}

export async function nerimaStages(): Promise<StagesData> {
	const base = import.meta.env.BASE_URL.replace(/\/$/, '');
	const where = '練馬ピックルの紹介ページ（src/pages/fragments/nerima-pickle/_stages.ts）';
	const i = sessionIds(PRACTICE_HISTORY).indexOf(SESSION_KEY);
	if (i < 0) throw new Error(`${where}: 練習の記録に回 ${SESSION_KEY} がない`);
	const menu = sessionMenu(PRACTICE_HISTORY[i]);
	if (!menu.theme) throw new Error(`${where}: 回 ${SESSION_KEY} にテーマがない`);
	const menuBlocks = blocks(menu);

	const docs = await getCollection('docs', (e) => !!e.data.drill);
	const byId = new Map<string, CatalogDrill>(
		docs.map((e) => {
			const d = e.data.drill!;
			return [
				d.id,
				{
					id: d.id,
					title: e.data.title,
					category: d.category,
					categoryLabel: d.category,
					order: 0,
					url: `${base}/${e.id}/`,
					fragment: '',
					variants: d.variants.map((v) => ({ key: v.key, name: v.name, default: v.default })),
				},
			];
		}),
	);

	const stages = STAGES.map(({ label, heading, item, from, to, plays, speed }) => {
		const [id, variant] = item.split('.');
		// その回の、見出しが heading で始まる段（同じ段が「対戦形式（1対1）」「対戦形式（1対2・4人）」のように分かれていてもよい）に、このドリルと派生形があるか
		const inBlock = menuBlocks.some(
			(b) =>
				b.heading?.startsWith(heading) &&
				b.items.some((it) => it.kind === 'drill' && it.id === id && (it.variant ?? undefined) === (variant ?? undefined)),
		);
		if (!inBlock) throw new Error(`${where}: 回 ${SESSION_KEY} の「${heading}」に ${item} がない`);
		const e = docs.find((x) => x.data.drill!.id === id);
		const d = e?.data.drill;
		if (!e || !d) throw new Error(`${where}: ${id} のドリルがない`);
		let diagram = d.diagram;
		let query = '';
		if (variant) {
			const v = resolveVariants(d).find((x) => x.key === variant);
			if (!v) throw new Error(`${where}: ${id} に派生形 ${variant} がない`);
			diagram = v.diagram;
			if (!v.isDefault) query = `?variant=${variant}`;
		}
		if (!diagram) throw new Error(`${where}: ${item} の図がない`);
		// 手の範囲の決まりは、トップページの帯（pages/fragments/hero/_slides.ts）と同じ
		const steps = [...new Set(diagram.shots.flatMap((s) => (s.n === undefined ? [] : [s.n])))].sort((a, b) => a - b);
		if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from || to > steps.length)
			throw new Error(`${where}: ${item} の手の範囲（from: ${from}, to: ${to}）は、1 ≦ from ≦ to ≦ 手の数（${steps.length}）の整数で書く`);
		const startsMid = (hand: number) => diagram.shots.some((s) => s.n === steps[hand - 1] && s.startAt !== undefined);
		if (startsMid(to + 1)) throw new Error(`${where}: ${item} の終わりの手 ${to} は、次の手（startAt）へ球を渡す手なので、終わりにできない`);
		if (startsMid(from)) throw new Error(`${where}: ${item} の始まりの手 ${from} は、前の手の球の途中から始まる手（startAt）なので、始まりにできない`);
		const name = drillName({ kind: 'drill', id, variant, min: 0, sets: 0 }, byId);
		// 再生の速さはこのページの速さ・段ごとの倍率・図のデータの速さを掛けたもの。court-anim.ts の上限（3倍）を超えないようにする
		const fast = { ...diagram, playbackRate: Math.min(3, PLAYBACK_RATE * speed * (diagram.playbackRate ?? 1)) };
		return { label, name, url: `${base}/${e.id}/${query}`, diagram: fast, from, to, plays };
	});
	return { theme: menu.theme, menuUrl: `${base}/m/${SESSION_KEY}/`, stages };
}
