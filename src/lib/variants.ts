/**
 * 派生形の軸（書き手と決めた 2026-12-02）。
 *
 * 派生形は、軸（「打ち方」「手」など）の並びで表す。1つ目の軸がメイン、2つ目がサブ。軸ごとに選択肢（key・name）があり、
 * 選んだ組み合わせ（軸ごとに1つ）が1つの派生形になる。図で描いている組み合わせは、軸ごとに1つ default で決める。
 * - データ（src/content.config.ts）では、`axes` に軸を並べ、`variants` に組み合わせごとの中身（図・球出し・コツなど）を `key: punch.bh` のように書く。
 *   軸の名前（段の見出し）はドリルごとに書く。よく使う軸は `use: hand` のように名前で呼べる（AXIS_PRESETS）。
 * - 今までの1段の派生形（`axes` を書かず、`variants` に key・name・default を書く形）は、軸が1つのドリルとして読む（normalizeAxes）。
 * - 中身を探す順は「選んだ組み合わせ → 後ろの軸から順に外したもの（メインだけ）→ 本体」（lookupKeys）。図・人数・配置・球出し・やり方・
 *   練習のコツ・もしもの場面・note も、この順で探す。
 * - URL（?variant=・メニューの `ID.キー`）は、選んだキーをメインから順に点でつなぐ（`flick.bh`）。図で描いている組み合わせは書かない。
 *   後ろの軸を省いたときは、その軸の default を選んだものとして読む（今までの `fh` は、軸が1つのドリルではそのまま読める）。
 * - 練習メニューでの名前は「ドリル名（メイン・サブ）」。「制限なし」の軸は名前に出さず、全部が制限なしなら括弧を付けない（comboName）。
 *
 * この中の関数は、ページを作るとき（Astro）と、練習メニュー・ビルダーの画面（ブラウザ）の両方で使う。
 */

/** 軸の数の上限。ビルドでこれより多い軸を書くと止まる（ここを変えれば増やせる。切り替えの段も軸の数だけ並ぶ） */
export const MAX_AXES = 2;

/** 制限のない選択肢の名前。練習メニューの名前では、この選択肢の軸は出さない（書き手と決めた 2026-12-02） */
export const FREE_NAME = '制限なし';

export interface AxisOption {
	key: string;
	name: string;
	/** 図はこの選択肢で描いている（軸ごとにちょうど1つ） */
	default?: boolean;
}

export interface Axis {
	/** 段の見出し（例: 打ち方・手）。軸が1つのドリルでは書かなくてよい（見出しを出さない） */
	label?: string;
	options: AxisOption[];
}

/**
 * よく使う軸。データでは `{ use: hand, label: 手, default: free }` のように呼ぶ。
 * キーは今のデータで多いもの（制限なし free・フォア fh・バック bh）に合わせた
 */
export const AXIS_PRESETS = {
	hand: [
		{ key: 'free', name: FREE_NAME },
		{ key: 'fh', name: 'フォア' },
		{ key: 'bh', name: 'バック' },
	],
} as const satisfies Record<string, readonly { key: string; name: string }[]>;
export type AxisPresetName = keyof typeof AXIS_PRESETS;

/** データに書いた軸（src/content.config.ts）: 選択肢を並べる形か、よく使う軸を名前で呼ぶ形 */
export type RawAxis = { label?: string; options: AxisOption[] } | { use: AxisPresetName; label?: string; default: string };

/** 軸を、選択肢を並べた形にそろえる。軸を書かないドリルは、派生形の並び（key・name・default）を1つの軸として読む */
export function normalizeAxes(axes: RawAxis[] | undefined, variants: { key: string; name?: string; default?: boolean }[]): Axis[] {
	if (axes) {
		return axes.map((a) =>
			'use' in a
				? { label: a.label, options: AXIS_PRESETS[a.use].map((o) => ({ ...o, default: o.key === a.default })) }
				: { label: a.label, options: a.options },
		);
	}
	if (variants.length === 0) return [];
	return [{ options: variants.map((v) => ({ key: v.key, name: v.name ?? v.key, default: v.default })) }];
}

/** ドリルの派生形の軸（選択肢を並べた形。派生形のないドリルは空） */
export const drillAxes = (d: { axes?: RawAxis[]; variants: { key: string; name?: string; default?: boolean }[] }): Axis[] => normalizeAxes(d.axes, d.variants);

/** 選んだ組み合わせ（軸ごとに1つの選択肢を、軸の順に並べたもの） */
export type Combo = AxisOption[];

export const defaultOption = (a: Axis): AxisOption => a.options.find((o) => o.default) ?? a.options[0];
export const defaultCombo = (axes: Axis[]): Combo => axes.map(defaultOption);
/** 組み合わせのキー（全部の軸のキーを点でつなぐ。例: punch.free・fh） */
export const comboKey = (c: Combo): string => c.map((o) => o.key).join('.');
export const isDefaultCombo = (c: Combo): boolean => c.every((o) => o.default);
/** URL・練習メニューに書くキー。図で描いている組み合わせ（全部の軸が default）は書かない（undefined） */
export const comboUrlKey = (c: Combo): string | undefined => (isDefaultCombo(c) ? undefined : comboKey(c));

/**
 * 派生形の指定（?variant= やメニューの `ID.キー` の点のあと）を、軸ごとの選択に読む。大文字・小文字は区別しない。
 * 1. メインの軸から順に当てる。後ろの軸を省いたときは、その軸の default を選んだものとする（punch → punch.free）。
 * 2. 1で読めないときは、後ろの軸に寄せて当て、前の軸は default にする（bh → straight.bh）。前にメインの軸を足したドリル
 *    （lob004 に「ロブの向き」、gam006 に「始め方」を足した。書き手 2026-12-02）の、古い1段の派生形の URL を読むため。
 * どちらでも読めない・軸より多いときは undefined
 */
export function parseCombo(axes: Axis[], spec: string | undefined | null): Combo | undefined {
	if (!spec || axes.length === 0) return undefined;
	const keys = spec.toLowerCase().split('.');
	if (keys.length > axes.length) return undefined;
	const pick = (offset: number): Combo | undefined => {
		const out: Combo = [];
		for (const [i, a] of axes.entries()) {
			const k = keys[i - offset];
			const o = k === undefined ? defaultOption(a) : a.options.find((x) => x.key === k);
			if (!o) return undefined;
			out.push(o);
		}
		return out;
	};
	return pick(0) ?? pick(axes.length - keys.length);
}

/** 選んだ組み合わせ（指定がない・読めないときは図で描いている組み合わせ） */
export const comboOf = (axes: Axis[], spec: string | undefined | null): Combo => parseCombo(axes, spec) ?? defaultCombo(axes);

/** 全部の組み合わせ（メインの軸の順 → サブの軸の順） */
export function allCombos(axes: Axis[]): Combo[] {
	if (axes.length === 0) return [];
	return axes.reduce<Combo[]>((acc, a) => acc.flatMap((c) => a.options.map((o) => [...c, o])), [[]]);
}

/**
 * 組み合わせの名前。「制限なし」の軸は出さず、残りをメインから順に「・」でつなぐ（例: フリック・バック）。
 * 全部が制限なしなら「制限なし」
 */
export function comboName(c: Combo): string {
	const names = c.map((o) => o.name).filter((n) => n !== FREE_NAME);
	return names.length > 0 ? names.join('・') : FREE_NAME;
}

/** 中身を探すキーの順: 選んだ組み合わせ → 後ろの軸から順に外したもの（例: punch.bh → punch）。最後に本体を見るのは呼ぶ側 */
export function lookupKeys(c: Combo): string[] {
	const keys = c.map((o) => o.key);
	return keys.map((_, i) => keys.slice(0, keys.length - i).join('.'));
}

/**
 * 付け替えた（まとめた）ドリルの古い派生形のキーを、読み替え先の派生形に当てる。
 * 読み替え先 `target`（例: punch.fh。古いドリルの図の派生形）の後ろの軸を、古いキーで置き換える（例: 古い bh → punch.bh）。
 * 古いキーがなければ読み替え先のまま。読み替え先に派生形がなければ、古いキーをそのまま使う
 */
export function renameSpec(target: string | undefined, old: string | undefined): string | undefined {
	if (!old) return target;
	const t = target ? target.split('.') : [];
	const o = old.split('.');
	return [...t.slice(0, Math.max(0, t.length - o.length)), ...o].join('.');
}
