/**
 * ビルダーで名前を付けて保存したメニュー。ブラウザ（localStorage）にだけ残す（サーバーは持たない）。
 * メニューの中身は、作業中の保存（Builder.tsx の STORAGE_KEY）と同じクエリ文字列で持つ。
 * 古いドリルの ID が入っていても、開くときに parseMenu が今の ID に読み替える（src/lib/menu.ts の RENAMED_IDS）。
 */
import { menuToQuery, parseMenu, totalMinutes } from './menu';

export interface SavedMenu {
	id: string;
	name: string;
	/** menuToQuery の結果（先頭の ? なし） */
	query: string;
	/** 保存した時刻（上書きしたら上書きした時刻。ミリ秒） */
	savedAt: number;
}

export const SAVED_KEY = 'pickleball-drills:builder-saved';

const isSaved = (x: unknown): x is SavedMenu => {
	const s = x as SavedMenu;
	return (
		!!s &&
		typeof s.id === 'string' &&
		typeof s.name === 'string' &&
		typeof s.query === 'string' &&
		typeof s.savedAt === 'number'
	);
};

/** 新しい順に並べる */
export const sortSaved = (list: SavedMenu[]) => list.slice().sort((a, b) => b.savedAt - a.savedAt);

/** 保存したメニューを読む。ブラウザに読み書きできない環境では undefined（壊れた中身は空として扱う） */
export function readSaved(): SavedMenu[] | undefined {
	try {
		const raw = localStorage.getItem(SAVED_KEY);
		if (!raw) return [];
		try {
			const v = JSON.parse(raw);
			return Array.isArray(v) ? sortSaved(v.filter(isSaved)) : [];
		} catch {
			return [];
		}
	} catch {
		return undefined;
	}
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

export const newSavedId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/**
 * 保存したメニューの行に出す中身（合計の分数とドリルの本数）と、今組んでいるメニューと比べるためのクエリ。
 * 比べるクエリは保存したクエリを読んでから書き直したもの（古いドリルの ID は今の ID に読み替わるので、開いた直後に「直した」と見なさないように）。
 * 読めない中身なら undefined。
 */
export function savedInfo(s: SavedMenu): { minutes: number; drills: number; query: string } | undefined {
	const m = parseMenu(s.query);
	if (!m) return undefined;
	return {
		minutes: totalMinutes(m),
		drills: m.items.filter((it) => it.kind === 'drill').length,
		query: menuToQuery(m),
	};
}
