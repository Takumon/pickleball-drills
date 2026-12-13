/**
 * ビルダーで作ったメニュー（保存したメニューの一覧）。ブラウザ（localStorage）にだけ残す（サーバーは持たない）。
 * ビルダーで組むメニューは、どれもこの一覧の1件で、開いているメニューを直すとそのまま保存する（Builder.tsx）。
 * メニューの中身は、メニュー表示のページと同じクエリ文字列（menuToQuery）で持つ。メニュー名がメニューの題（クエリの theme）になる。
 * 古いドリルの ID が入っていても、読むときに parseMenu が今の ID に読み替える（src/lib/menu.ts の RENAMED_IDS）。
 */
import { menuToQuery, parseMenu, totalMinutes, type Menu, type MenuItem } from './menu';

export interface SavedMenu {
	id: string;
	/** メニュー名。メニュー表示のページの題（theme）にもなる（menuTheme） */
	name: string;
	/** menuToQuery の結果（先頭の ? なし）。theme はいつも menuTheme(name) にそろえる（canonicalQuery） */
	query: string;
	/** 作った時刻（ミリ秒）。一覧はこの順（古いものが上）に並べ、いじっても動かさない */
	createdAt: number;
	/** 最後にいじった時刻（ミリ秒） */
	updatedAt: number;
}

export const SAVED_KEY = 'pickleball-drills:builder-saved';
/** 最後に開いたメニューの id（ページを開いたときに、そのメニューを開いた状態で始める） */
export const ACTIVE_KEY = 'pickleball-drills:builder-active';
/** 前の作りで、保存していない作業中のメニューを残していた所。新しい作りで初めて開いたときに一覧へ移し、そのあとは使わない */
export const LEGACY_WORK_KEY = 'pickleball-drills:builder';

/** 名前を空にしたとき・名前のないメニューを取り込んだときの名前 */
export const UNTITLED = '無題のメニュー';

/** メニュー名からメニューの題（theme）を決める。「無題のメニュー」は題にしない（練習を受ける人に「テーマ：無題のメニュー」と見せないため） */
export const menuTheme = (name: string): string | undefined => {
	const n = name.trim();
	return n && n !== UNTITLED ? n : undefined;
};

/** 名前を決める（空なら「無題のメニュー」） */
export const cleanName = (name: string) => name.trim() || UNTITLED;

/** 分と本数の上限（大きすぎる数は 1e+21 のように書かれ、メニューの URL として読めなくなるため） */
const MAX_NUM = 999;
/**
 * 分の数をメニューの URL の書き方（src/lib/menu.ts の trim: 0.1 分の単位）に合わせて丸める。
 * 丸めずに持つと、保存したクエリを読み直した値と違ってしまい、書き直しが起きる（自由記述の 0.04 分は x0: と書かれ、読み直すと x: になる）
 */
export const tidyMin = (v: number) => Math.min(MAX_NUM, Math.round(Math.max(0, Number.isFinite(v) ? v : 0) * 10) / 10);
/** 本数（1以上の整数） */
export const tidySets = (v: number) => Math.min(MAX_NUM, Math.max(1, Math.round(Number.isFinite(v) ? v : 1)));
/** メニューの行の数を、URL に書いて読み直しても変わらない値にそろえる（自由記述の 0 分は「分なし」） */
export function tidyItem(it: MenuItem): MenuItem {
	if (it.kind === 'drill') return { ...it, min: tidyMin(it.min), sets: tidySets(it.sets) };
	if (it.kind === 'break') return { ...it, min: tidyMin(it.min) };
	if (it.kind === 'note') {
		const min = it.min === undefined ? 0 : tidyMin(it.min);
		return { ...it, min: min > 0 ? min : undefined };
	}
	return it;
}

/** メニューを保存する形のクエリにする（題はメニュー名から決める。数は tidyItem でそろえる） */
export const menuQuery = (name: string, m: Omit<Menu, 'theme'>) =>
	// 今回のねらい（aim・aimHow）はビルダーでは直さないが、消さずに持ち回る（コードレビューの指摘 2026-12-13）
	menuToQuery({ total: m.total, items: m.items.map(tidyItem), theme: menuTheme(name), aim: m.aim, aimHow: m.aimHow });

/** 保存したクエリが読めるか（読めない保存は、開いても自動で書き直さない。Builder.tsx） */
export const readableQuery = (query: string) => parseMenu(query) !== undefined;

/**
 * 同じ中身のメニューを一覧から探す（題も含めたクエリが同じもの）。URL の読み込みや前の作業中のメニューの移し替えで、
 * 同じメニューを何度も足さないため
 */
export const findSame = (list: SavedMenu[], query: string) => list.find((s) => s.query === query);

/**
 * 保存したクエリを、今の形に書き直す（古いドリルの ID の読み替え、題をメニュー名にそろえる）。
 * 前の形式の保存で、クエリの theme とメニュー名が違うときは、メニュー名を使う。読めないクエリはそのまま
 */
export function canonicalQuery(name: string, query: string): string {
	const m = parseMenu(query);
	return m ? menuQuery(name, m) : query;
}

export const newSavedId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/**
 * 保存の中身を今の形にそろえる。前の形式（id・name・query・savedAt、または name と query だけ）も読む。
 * 作った時刻がない保存は、保存した時刻（savedAt）を作った時刻の代わりにする。
 */
function normalize(x: unknown): SavedMenu | undefined {
	const s = x as Partial<SavedMenu> & { savedAt?: number };
	if (!s || typeof s.name !== 'string' || typeof s.query !== 'string') return undefined;
	const name = cleanName(s.name);
	const time = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
	const createdAt = time(s.createdAt) ?? time(s.savedAt) ?? 0;
	return {
		id: typeof s.id === 'string' && s.id ? s.id : newSavedId(),
		name,
		query: canonicalQuery(name, s.query),
		createdAt,
		updatedAt: time(s.updatedAt) ?? time(s.savedAt) ?? createdAt,
	};
}

/** 作った順（古いものが上）に並べる。同じ時刻なら元の順のまま */
const byCreated = (list: SavedMenu[]) => list.slice().sort((a, b) => a.createdAt - b.createdAt);

/**
 * 保存したメニューを読む。ブラウザに読み書きできない環境では undefined（壊れた中身は空として扱う）。
 * changed は、前の形式を今の形にそろえたなど、書いてある中身と違うとき（呼び出し側が書き直す。id を決まったものにするため）
 */
export function readSaved(): { list: SavedMenu[]; changed: boolean } | undefined {
	let raw: string | null;
	try {
		raw = localStorage.getItem(SAVED_KEY);
	} catch {
		return undefined;
	}
	if (!raw) return { list: [], changed: false };
	let v: unknown;
	try {
		v = JSON.parse(raw);
	} catch {
		return { list: [], changed: false };
	}
	if (!Array.isArray(v)) return { list: [], changed: false };
	const list = byCreated(v.map(normalize).filter((s): s is SavedMenu => !!s));
	return { list, changed: JSON.stringify(list) !== raw };
}

/** 保存したメニューを書く。書けなかったら false（容量の上限、ブラウザの設定など） */
export function writeSaved(list: SavedMenu[]): boolean {
	try {
		localStorage.setItem(SAVED_KEY, JSON.stringify(list));
		return true;
	} catch {
		return false;
	}
}

/** localStorage の読み書き（使えない環境では何もしない） */
export function readKey(key: string): string | null {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}
export function writeKey(key: string, value: string | null) {
	try {
		if (value === null) localStorage.removeItem(key);
		else localStorage.setItem(key, value);
	} catch {
		/* 残せなくても続ける */
	}
}

/** 一覧の行に出す中身（合計の分数とドリルの本数）。読めない中身なら undefined */
export function savedInfo(s: SavedMenu): { minutes: number; drills: number } | undefined {
	const m = parseMenu(s.query);
	if (!m) return undefined;
	return { minutes: totalMinutes(m), drills: m.items.filter((it) => it.kind === 'drill').length };
}

/**
 * 複製の名前（「〇〇のコピー」。同じ名前があれば「〇〇のコピー（2）」のように番号を付ける）。
 * 「無題のメニュー」は「無題のメニュー」のまま（「無題のメニューのコピー」にすると、共有のページに題として出てしまうため）
 */
export function copyName(name: string, list: SavedMenu[]): string {
	if (!menuTheme(name)) return UNTITLED;
	const base = `${name}のコピー`;
	const names = new Set(list.map((s) => s.name));
	if (!names.has(base)) return base;
	for (let i = 2; ; i++) if (!names.has(`${base}（${i}）`)) return `${base}（${i}）`;
}
