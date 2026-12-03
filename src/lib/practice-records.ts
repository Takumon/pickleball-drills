/**
 * 練習の記録のカード（src/components/PracticeRecordCard.astro）に渡す、1回分の表示用データを作る。
 * 練習の記録のページ（/history/）とトップページの「練習の記録」の区画で同じデータを使い、見た目と中身がずれないようにする。
 * データは src/data/practice-history.ts。
 */
import { getCollection } from 'astro:content';
import { blocks, drillName, fmtMin, menuToQuery, totalMinutes, type CatalogDrill } from './menu';
import { PRACTICE_HISTORY, sessionKey, sessionMenu, validateHistory, type DrillVariants } from '../data/practice-history';

export interface PracticeRecordRow {
	kind: 'drill' | 'break' | 'note';
	name: string;
	time: string;
}

export interface PracticeRecord {
	/** ページの中の印（/history/#<key>） */
	key: string;
	date: string;
	/** 例: 2026年11月26日（木） */
	dateLabel: string;
	part?: string;
	/** 例: ['3時間', '3面・約15人'] */
	meta: string[];
	theme?: string;
	total: string;
	blocks: { heading?: string; minutes: string; rows: PracticeRecordRow[] }[];
	/** 練習メニューのページ（/?v=1&…） */
	url: string;
}

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];
/** 例: 2026-11-26 → 2026年11月26日（木） */
const fmtDate = (iso: string) => {
	const [y, m, d] = iso.split('-').map(Number);
	const w = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
	return `${y}年${m}月${d}日（${w}）`;
};

/** 全部の回を新しい順に返す。全部の回のメニューが読めるか、ドリルと派生形があるか、合計が練習の長さを超えないかを確かめ、外れたらビルドを止める */
export async function practiceRecords(): Promise<PracticeRecord[]> {
	const base = import.meta.env.BASE_URL.replace(/\/$/, '');

	// ドリルの名前は、練習メニューのページと同じ決まり（drillName）で作る。そのために /drills.json と同じ形のデータを作る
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
					fragment: `${base}/fragments/${d.id}/`,
					variants: d.variants.map((v) => ({ key: v.key, name: v.name, default: v.default })),
				},
			];
		}),
	);
	const variants: DrillVariants = new Map([...byId].map(([id, d]) => [id, d.variants]));
	validateHistory(PRACTICE_HISTORY, variants);

	return PRACTICE_HISTORY.map((s) => {
		const menu = sessionMenu(s);
		return {
			key: sessionKey(s),
			date: s.date,
			dateLabel: fmtDate(s.date),
			part: s.part,
			meta: [`${s.hours}時間`, [s.courts ? `${s.courts}面` : '', s.people ? `約${s.people}人` : ''].filter(Boolean).join('・')].filter(Boolean),
			theme: menu.theme,
			// 閉じた練習メニューの一覧（練習メニューのページと同じ blocks・drillName・fmtMin で組む）。行は開かない。1行ずつ出す
			total: fmtMin(totalMinutes(menu)),
			blocks: blocks(menu).map((b) => ({
				heading: b.heading,
				minutes: b.minutes ? fmtMin(b.minutes) : '',
				rows: b.items.map((it): PracticeRecordRow => {
					if (it.kind === 'drill') return { kind: 'drill', name: drillName(it, byId), time: `${fmtMin(it.min)}×${it.sets}` };
					if (it.kind === 'break') return { kind: 'break', name: `休憩 ${fmtMin(it.min)}`, time: '' };
					if (it.kind === 'note') return { kind: 'note', name: it.min ? `${it.text}（${fmtMin(it.min)}）` : it.text, time: '' };
					return { kind: 'note', name: '', time: '' };
				}),
			})),
			url: `${base}/?${menuToQuery(menu)}`,
		};
	});
}
