/**
 * ドリルの派生形を、組み合わせごとの中身にする（ページを作るときに使う。src/lib/variants.ts の決まり）。
 * 中身は「選んだ組み合わせ → 後ろの軸から順に外したもの（メインだけ）→ 本体」の順に探す。
 */
import type { Diagram, Drill } from '../content.config';
import { allCombos, drillAxes, comboKey, comboName, comboUrlKey, isDefaultCombo, lookupKeys, type Combo } from './variants';

type Entry = Drill['variants'][number];
type Situation = Drill['situations'][number];

export interface ResolvedCombo {
	/** 全部の軸のキーを点でつないだもの（例: punch.free。軸が1つなら fh） */
	key: string;
	/** URL に書くキー（図で描いている組み合わせは undefined） */
	urlKey: string | undefined;
	combo: Combo;
	name: string;
	isDefault: boolean;
	scene: string;
	purpose: string;
	focus: string;
	setup: string;
	feed: string;
	steps: string[];
	points: string[];
	note: string | undefined;
	diagram: Diagram | undefined;
	/** 図を持っていた派生形のキー（本体の図なら ''）。同じ図を使う組み合わせをまとめるのに使う */
	diagramFrom: string;
	situations: Situation[];
}

/** 探す順に、項目が書いてある派生形を探す。空の文字列は書いていないものとする */
function find<K extends keyof Entry>(entries: Entry[], c: Combo, field: K): { value: NonNullable<Entry[K]>; from: string } | undefined {
	for (const k of lookupKeys(c)) {
		const v = entries.find((e) => e.key === k)?.[field];
		if (v !== undefined && v !== null && v !== '') return { value: v as NonNullable<Entry[K]>, from: k };
	}
	return undefined;
}

/** 全部の組み合わせの中身（派生形のないドリルは空） */
export function resolveCombos(drill: Drill): ResolvedCombo[] {
	const e = drill.variants;
	return allCombos(drillAxes(drill)).map((c) => {
		const diagram = find(e, c, 'diagram');
		return {
			key: comboKey(c),
			urlKey: comboUrlKey(c),
			combo: c,
			name: comboName(c),
			isDefault: isDefaultCombo(c),
			scene: find(e, c, 'scene')?.value ?? drill.scene,
			purpose: find(e, c, 'purpose')?.value ?? drill.purpose,
			focus: find(e, c, 'focus')?.value ?? drill.focus,
			setup: find(e, c, 'setup')?.value ?? drill.setup,
			feed: find(e, c, 'feed')?.value ?? drill.feed,
			steps: find(e, c, 'steps')?.value ?? drill.steps,
			points: find(e, c, 'points')?.value ?? drill.points,
			note: find(e, c, 'note')?.value,
			diagram: diagram?.value ?? drill.diagram,
			diagramFrom: diagram?.from ?? '',
			situations: find(e, c, 'situations')?.value ?? drill.situations,
		};
	});
}

/**
 * 組み合わせごとの中身を、同じ中身どうしでまとめる（同じ文や図を何度も書かないため）。
 * keys は組み合わせのキーを空白で区切ったもの（CSS の ~= で選ぶ）。isDefault は図で描いている組み合わせを含むか
 */
export function groupCombos<T>(combos: ResolvedCombo[], pick: (c: ResolvedCombo) => T, id: (c: ResolvedCombo) => string = (c) => JSON.stringify(pick(c))) {
	const groups = new Map<string, { keys: string[]; value: T; isDefault: boolean; first: ResolvedCombo }>();
	for (const c of combos) {
		const k = id(c);
		const g = groups.get(k) ?? { keys: [], value: pick(c), isDefault: false, first: c };
		g.keys.push(c.key);
		g.isDefault ||= c.isDefault;
		groups.set(k, g);
	}
	return [...groups.values()].map((g) => ({ ...g, keys: g.keys.join(' ') }));
}
