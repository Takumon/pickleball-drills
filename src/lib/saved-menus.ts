/**
 * ビルダーで名前を付けて保存したメニュー。ブラウザ（localStorage）にだけ残す（サーバーは持たない）。
 * メニューの中身は、作業中の保存（Builder.tsx の STORAGE_KEY）と同じクエリ文字列で持つ。
 * 古いドリルの ID が入っていても、開くときに parseMenu が今の ID に読み替える（src/lib/menu.ts の RENAMED_IDS）。
 */
import type { Menu } from './menu';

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

/** 保存した日の表示（今年なら「12月4日」、ほかの年なら「2025年12月4日」） */
export function fmtSavedDate(t: number, now = new Date()): string {
	const d = new Date(t);
	const md = `${d.getMonth() + 1}月${d.getDate()}日`;
	return d.getFullYear() === now.getFullYear() ? md : `${d.getFullYear()}年${md}`;
}

/**
 * カードに出す中身の要約: ドリルの数と、先頭から順のドリル名（同じドリルは1回だけ。派生形の名前は付けない）。
 * titleOf がドリルの名前を返さない間（ドリルの一覧を読み込む前など）は、名前を出さない。
 */
export function summarizeMenu(
	m: Menu,
	titleOf: (id: string) => string | undefined,
	max = 3,
): { drills: number; names: string[]; more: boolean } {
	const drills = m.items.filter((it) => it.kind === 'drill');
	const titles = [...new Set(drills.map((it) => titleOf(it.id)).filter((t): t is string => !!t))];
	return { drills: drills.length, names: titles.slice(0, max), more: titles.length > max };
}
