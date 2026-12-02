/**
 * 練習メニューの URL 形式（メニュー表示とビルダーで共通）。
 *
 *   /?v=1&theme=テーマ&total=120&m=h:リセット,rst001:2x5,drp001.fh:2x5,b:5,x60:のこりゲーム
 *
 * - v: 形式の版（今は 1）。theme: テーマ（任意）。total: 練習全体の時間（分、任意）。
 * - m: メニューの中身。カンマ区切りの項目の列。
 *   - `drp001:2x5`   ドリル（2分×5セット）。派生形は `drp001.fh:2x5`。軸が2つの派生形は、選んだキーをメインから点でつなぐ `4th010.flick.bh:2x5`（src/lib/variants.ts）
 *   - `h:見出し`      ブロックの見出し
 *   - `b:5`          休憩（分）
 *   - `x60:本文` / `x:本文`  自由記述（分数は任意）
 * クエリの名前は大文字・小文字を区別せずに読む。
 */

import { comboKey, comboName, comboOf, comboUrlKey, FREE_NAME, parseCombo, renameSpec, type Axis } from './variants';

export type MenuItem =
	| { kind: 'drill'; id: string; variant?: string; min: number; sets: number }
	| { kind: 'heading'; text: string }
	| { kind: 'break'; min: number }
	| { kind: 'note'; text: string; min?: number };

export interface Menu {
	theme?: string;
	total?: number;
	items: MenuItem[];
}

export const MENU_VERSION = 1;

/** 項目1つを文字列にする（URL のエンコードは呼び出し側の URLSearchParams に任せる） */
function itemToToken(it: MenuItem): string {
	switch (it.kind) {
		case 'drill':
			return `${it.id}${it.variant ? `.${it.variant}` : ''}:${trim(it.min)}x${it.sets}`;
		case 'heading':
			return `h:${clean(it.text)}`;
		case 'break':
			return `b:${trim(it.min)}`;
		case 'note':
			return `x${it.min ? trim(it.min) : ''}:${clean(it.text)}`;
	}
}

/** 区切りのカンマが本文に入ると読めなくなるので、全角の読点に置き換える */
const clean = (s: string) => s.replace(/,/g, '、').trim();
const trim = (n: number) => String(Math.round(n * 10) / 10);

/**
 * 付け替えたドリルの ID の読み替え（古いメニューの URL を新しい ID で読む）。
 * vdk001 は、カテゴリ vdk をなくしてディンクに入れたので dnk013 になった（書き手 2026-12-01）。
 * rst005・rst006 は rst004「トランでリセット」の派生形（low・smash）にまとめた（書き手 2026-12-01）。
 * lob006 は lob001「スマッシュ」の派生形 cross、rst007 は rst003「トランでリセットラリー」の派生形 side、spd005 は spd003「2人でファイヤーファイト」の派生形 speedup、vly006 は vly003「8の字ボレー」の派生形 tran、drp004・drp005 は drp003「クロスドロップ」の派生形 return・serve にまとめた（書き手 2026-12-02）。
 * 4th007・4th008・4th009 は 4th010「4thを高さで打ち分け」の派生形（打ち方 flick・roll・punch × 手）にまとめた（書き手 2026-12-02）。
 * 値は「ID」か「ID.派生形」（派生形は、古いドリルの図の派生形に当たるもの。軸が2つなら 4th010.flick.fh）。
 * lob007 は lob004 の派生形（ロブの向き cross × 手）、gam011 は gam006 の派生形（始め方 smash × 得点）にまとめた（書き手 2026-12-02）。
 * メニューの URL に古いドリルの派生形のキーがあるときは、読み替えた派生形の後ろの軸をそのキーにする（4th009.bh → 4th010.punch.bh。renameSpec）
 * 前にメインの軸を足したドリル（lob004・gam006）の古い1段の派生形のキー（lob004.bh・gam006.kitchen）は、parseCombo が後ろの軸に当てて読む
 */
export const RENAMED_IDS: Record<string, string> = { vdk001: 'dnk013', rst005: 'rst004.low', rst006: 'rst004.smash', lob006: 'lob001.cross', rst007: 'rst003.side', spd005: 'spd003.speedup', vly006: 'vly003.tran', drp004: 'drp003.return', drp005: 'drp003.serve', '4th007': '4th010.flick.fh', '4th008': '4th010.roll.fh', '4th009': '4th010.punch.fh', lob007: 'lob004.cross.fh', gam011: 'gam006.smash.normal' };

function tokenToItem(token: string): MenuItem | undefined {
	const t = token.trim();
	if (!t) return undefined;
	let m: RegExpMatchArray | null;
	if ((m = t.match(/^h:(.*)$/is))) return { kind: 'heading', text: m[1] };
	if ((m = t.match(/^b:(\d+(?:\.\d+)?)$/i))) return { kind: 'break', min: Number(m[1]) };
	if ((m = t.match(/^x(\d+(?:\.\d+)?)?:(.*)$/is))) return { kind: 'note', text: m[2], min: m[1] ? Number(m[1]) : undefined };
	if ((m = t.match(/^([a-z0-9]{3}\d{3})(?:\.([a-z0-9]+(?:\.[a-z0-9]+)*))?:(\d+(?:\.\d+)?)x(\d+)$/i))) {
		const id0 = m[1].toLowerCase();
		const spec = m[2]?.toLowerCase();
		const renamed = RENAMED_IDS[id0];
		if (!renamed) return { kind: 'drill', id: id0, variant: spec, min: Number(m[3]), sets: Number(m[4]) };
		const [id, ...target] = renamed.split('.');
		return { kind: 'drill', id, variant: renameSpec(target.join('.') || undefined, spec), min: Number(m[3]), sets: Number(m[4]) };
	}
	return undefined;
}

/** クエリ文字列（location.search）からメニューを読む。m がなければ undefined */
export function parseMenu(search: string): Menu | undefined {
	const raw = new URLSearchParams(search);
	const q = new Map<string, string>();
	raw.forEach((v, k) => q.set(k.toLowerCase(), v));
	const m = q.get('m');
	if (m === undefined) return undefined;
	const items = m
		.split(',')
		.map(tokenToItem)
		.filter((x): x is MenuItem => !!x);
	const total = Number(q.get('total'));
	return { theme: q.get('theme') || undefined, total: total > 0 ? total : undefined, items };
}

/** メニューをクエリ文字列（先頭の ? なし）にする */
export function menuToQuery(menu: Menu): string {
	const p = new URLSearchParams();
	p.set('v', String(MENU_VERSION));
	if (menu.theme?.trim()) p.set('theme', menu.theme.trim());
	if (menu.total) p.set('total', String(menu.total));
	p.set('m', menu.items.map(itemToToken).join(','));
	// URLSearchParams はカンマとコロンもエンコードするので、読みやすさのために戻す
	return p.toString().replace(/%2C/gi, ',').replace(/%3A/gi, ':');
}

/** 項目の分数（ドリルは 分×セット）。見出しは 0 */
export function itemMinutes(it: MenuItem): number {
	if (it.kind === 'drill') return it.min * it.sets;
	if (it.kind === 'break') return it.min;
	if (it.kind === 'note') return it.min ?? 0;
	return 0;
}

/** 見出しごとのまとまり（最初の見出しより前の項目は、見出しなしのまとまり） */
export function blocks(menu: Menu): { heading?: string; items: MenuItem[]; minutes: number }[] {
	const out: { heading?: string; items: MenuItem[]; minutes: number }[] = [];
	for (const it of menu.items) {
		if (it.kind === 'heading') out.push({ heading: it.text, items: [], minutes: 0 });
		else {
			if (out.length === 0) out.push({ items: [], minutes: 0 });
			const b = out[out.length - 1];
			b.items.push(it);
			b.minutes += itemMinutes(it);
		}
	}
	return out;
}

export const totalMinutes = (menu: Menu) => menu.items.reduce((s, it) => s + itemMinutes(it), 0);

/** ドリルの一覧データ（/drills.json）の1件 */
export interface CatalogDrill {
	id: string;
	title: string;
	/** ラリーかどうかの印（「ラリー」「ラリーなし」） */
	rally?: string;
	category: string;
	categoryLabel: string;
	/** サブカテゴリ（ビルダーのカテゴリの絞り込みで、メインと同じように当てはまる） */
	subCategories?: string[];
	/** 人数（1組の人数。メインの図から数えたもの。範囲のドリルは min と max が違う）。図のないドリルはなし */
	people?: { min: number; max: number };
	order: number;
	url: string;
	fragment: string;
	/**
	 * 派生形の軸（src/lib/variants.ts。1つ目がメイン）。選択肢の default は図で描いているもの。全部の軸で default を選んだときは、メニューに派生形を書かない。
	 * 派生形のないドリルは空
	 */
	axes: Axis[];
	/** ビルダーで足したときの初期値 */
	builderDefault?: { min: number; sets: number };
}

/** 分数の表示（例: 2 → "2分"、1.5 → "1.5分"） */
export const fmtMin = (n: number) => `${trim(n)}分`;

/**
 * メニューで選んだ派生形。図で描いている組み合わせ（全部の軸が default）や、指定がない・読めないときは undefined。
 * key は全部の軸のキーを点でつないだもの（開いた中身の文の差し替えに使う）、urlKey はドリルのページの ?variant= に渡すもの
 */
export function chosenVariant(it: Extract<MenuItem, { kind: 'drill' }>, d: CatalogDrill | undefined) {
	const c = d && parseCombo(d.axes, it.variant);
	const urlKey = c && comboUrlKey(c);
	return c && urlKey ? { key: comboKey(c), urlKey, name: comboName(c) } : undefined;
}

/**
 * ドリルの表示名。派生形のあるドリルは、選んだ組み合わせ（指定がなければ default）の名前をいつも括弧で付ける（「ドリル名（メイン・サブ）」）。
 * 「制限なし」の軸は名前に出さず、全部の軸が「制限なし」のときは括弧を付けない（書き手と決めた 2026-12-02。comboName）。派生形のないドリルは題名だけ
 */
export function drillName(it: Extract<MenuItem, { kind: 'drill' }>, byId: Map<string, CatalogDrill>): string {
	const d = byId.get(it.id);
	if (!d) return `見つからないドリル（${it.id}）`;
	if (d.axes.length === 0) return d.title;
	const name = comboName(comboOf(d.axes, it.variant));
	return name !== FREE_NAME ? `${d.title}（${name}）` : d.title;
}

/** チャットに投稿する文章（今の投稿に近い形）。最後にメニューのURLを付ける */
export function menuToText(menu: Menu, byId: Map<string, CatalogDrill>, url: string): string {
	const lines: string[] = [];
	if (menu.theme?.trim()) lines.push(`テーマ：${menu.theme.trim()}`, '');
	for (const b of blocks(menu)) {
		if (b.heading !== undefined) lines.push(`■ ${b.heading}${b.minutes ? ` ${trim(b.minutes)}分` : ''}`);
		for (const it of b.items) {
			if (it.kind === 'drill') lines.push(`・${drillName(it, byId)} ${trim(it.min)}min * ${it.sets}`);
			else if (it.kind === 'break') lines.push(`・休憩 ${trim(it.min)}分`);
			else if (it.kind === 'note') lines.push(`・${it.text}${it.min ? `（${trim(it.min)}分）` : ''}`);
		}
		lines.push('');
	}
	lines.push(url);
	return lines.join('\n');
}
