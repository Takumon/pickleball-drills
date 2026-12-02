/**
 * ドリルの派生形ごとの中身（ページを作るときに使う）。
 * 派生形は1段だけで、ボタン1つ＝そのまま練習できる形（書き手と決めた 2026-12-02）。
 * 中身は「派生形 → 本体」の順に探す（派生形に書いた項目だけ、本体の内容を上書きする）。
 */
import type { Diagram, Drill } from '../content.config';

type Situation = Drill['situations'][number];

export interface ResolvedVariant {
	key: string;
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
	/** 派生形が自分の図を持つか（持たなければ本体の図を使う） */
	ownDiagram: boolean;
	situations: Situation[];
}

/** 空の文字列は書いていないものとする */
const or = (v: string | undefined, base: string) => (v ? v : base);

/** 派生形ごとの中身（派生形のないドリルは空） */
export function resolveVariants(drill: Drill): ResolvedVariant[] {
	return drill.variants.map((v) => ({
		key: v.key,
		name: v.name,
		isDefault: v.default,
		scene: or(v.scene, drill.scene),
		purpose: or(v.purpose, drill.purpose),
		focus: or(v.focus, drill.focus),
		setup: or(v.setup, drill.setup),
		feed: or(v.feed, drill.feed),
		steps: v.steps ?? drill.steps,
		points: v.points ?? drill.points,
		note: v.note,
		diagram: v.diagram ?? drill.diagram,
		ownDiagram: !!v.diagram,
		situations: v.situations ?? drill.situations,
	}));
}

/**
 * 派生形ごとの中身を、同じ中身どうしでまとめる（同じ文や図を何度も書かないため）。
 * keys は派生形のキーを空白で区切ったもの（CSS の ~= で選ぶ）。isDefault は図で描いている派生形を含むか
 */
export function groupVariants<T>(variants: ResolvedVariant[], pick: (v: ResolvedVariant) => T) {
	const groups = new Map<string, { keys: string[]; value: T; isDefault: boolean }>();
	for (const v of variants) {
		const value = pick(v);
		const id = JSON.stringify(value);
		const g = groups.get(id) ?? { keys: [], value, isDefault: false };
		g.keys.push(v.key);
		g.isDefault ||= v.isDefault;
		groups.set(id, g);
	}
	return [...groups.values()].map((g) => ({ ...g, keys: g.keys.join(' ') }));
}
