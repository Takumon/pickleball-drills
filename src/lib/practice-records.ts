/**
 * 練習の記録のカード（src/components/PracticeRecordCard.astro）に渡す、1回分の表示用データを作る。
 * 練習の記録のページ（/history/）と、月ごとのページ（/history/YYYY-MM/）で使う。
 * データは src/data/practice-history.ts。
 */
import { getCollection } from 'astro:content';
import { blocks, drillName, fmtMin, menuToQuery, totalMinutes, type CatalogDrill } from './menu';
import { PRACTICE_HISTORY, sessionIds, sessionMenu, validateHistory, type DrillVariants } from '../data/practice-history';

export interface PracticeRecordRow {
	kind: 'drill' | 'break' | 'note';
	name: string;
	time: string;
}

export interface PracticeRecord {
	/** 回の id。ページの中のリンク（/history/#<key>）。決まりは src/data/practice-history.ts の先頭 */
	key: string;
	date: string;
	/** 月ごとのページの印（YYYY-MM） */
	month: string;
	/** 例: 2026年11月26日（木） */
	dateLabel: string;
	part?: string;
	/** レベルで分けた回だけ（例: 中級） */
	level?: string;
	/** 例: ['3時間', '3面・約15人'] */
	meta: string[];
	theme?: string;
	total: string;
	blocks: { heading?: string; minutes: string; rows: PracticeRecordRow[] }[];
	/** 練習メニューのページ（/?v=1&…） */
	url: string;
	/** 共有用の短い URL（/m/<回の id>/。開くと url へ移る。src/pages/m/[id].astro） */
	shortUrl: string;
}

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];
/** 例: 2026-11-26 → 2026年11月26日（木） */
const fmtDate = (iso: string) => {
	const [y, m, d] = iso.split('-').map(Number);
	const w = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
	return `${y}年${m}月${d}日（${w}）`;
};

/** 全部の回を新しい順（データの並び）に返す。ページに並べるときは displayOrder を通す。全部の回のメニューが読めるか、ドリルと派生形があるか、合計が練習の長さを超えないかを確かめ、外れたらビルドを止める */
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

	const ids = sessionIds(PRACTICE_HISTORY);
	return PRACTICE_HISTORY.map((s, i) => {
		const menu = sessionMenu(s);
		return {
			key: ids[i],
			date: s.date,
			month: s.date.slice(0, 7),
			dateLabel: fmtDate(s.date),
			part: s.part,
			level: s.level?.label,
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
			shortUrl: `${base}/m/${ids[i]}/`,
		};
	});
}

/** 例: 2026-11 → 2026年11月 */
export const fmtMonth = (month: string) => {
	const [y, m] = month.split('-').map(Number);
	return `${y}年${m}月`;
};

/** /history/ に出す範囲（見た人の今日の前後この日数。境目の日は含める。書き手が決めた 2026-12-03） */
export const RECENT_DAYS = 30;
/** /history/ の HTML に入れる回は、ビルドした日のこの日数前より新しい回（と未来の回）。ビルドが RECENT_DAYS より長く空いても、範囲の回が欠けないように */
const BUILD_KEEP_DAYS = 60;

/** 日本時間の今日（YYYY-MM-DD） */
const tokyoToday = (now = new Date()) => {
	const p = Object.fromEntries(
		new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' })
			.formatToParts(now)
			.map((x) => [x.type, x.value]),
	);
	return `${p.year}-${p.month}-${p.day}`;
};
/** YYYY-MM-DD → 1970-01-01 からの日数 */
const dayNumber = (iso: string) => {
	const [y, m, d] = iso.split('-').map(Number);
	return Date.UTC(y, m - 1, d) / 86400000;
};

/**
 * 「過去の練習メニューを見る」の行き先の月: 範囲（今日の RECENT_DAYS 日前）より古い回のうち、一番新しい回の月。
 * そういう回がなければ、一番古い回の月。ページの JS（historyScript）も同じ決まりで、見た人の今日から付け直す
 */
const olderMonth = (records: PracticeRecord[], today: string) =>
	(records.find((r) => dayNumber(r.date) < dayNumber(today) - RECENT_DAYS) ?? records[records.length - 1])?.month;

/** /history/ の HTML に入れる回（ビルドした日の BUILD_KEEP_DAYS 日前より新しい回）と、「過去の練習メニューを見る」の行き先の月（ビルドした日から決めた仮の値） */
export function recentForBuild(records: PracticeRecord[]) {
	const today = tokyoToday();
	return {
		shown: displayOrder(records.filter((r) => dayNumber(r.date) > dayNumber(today) - BUILD_KEEP_DAYS)),
		olderMonth: olderMonth(records, today),
	};
}

/**
 * ページに並べる順（書き手が決めた 2026-12-08）: 月は新しい月が上、同じ月の中は日付の古い順（1日 → 30日）。
 * 同じ日は前半 → 後半、同じ時間帯でレベルで分けた回はデータの並びのまま。
 * practiceRecords() の並び（新しい順）は、olderMonth や月の一覧などの「一番新しい回を探す」処理が使うので、そちらは変えない。
 */
export const displayOrder = (records: PracticeRecord[]) =>
	records
		.map((r, i) => ({ r, i }))
		.sort(
			(a, b) =>
				(a.r.month < b.r.month ? 1 : a.r.month > b.r.month ? -1 : 0) ||
				(a.r.date < b.r.date ? -1 : a.r.date > b.r.date ? 1 : 0) ||
				Number(a.r.part === '後半') - Number(b.r.part === '後半') ||
				a.i - b.i,
		)
		.map((x) => x.r);

/** データにある月（新しい順） */
export const recordMonths = (records: PracticeRecord[]) => [...new Set(records.map((r) => r.month))];

/**
 * 練習の記録のページに置く、見た人のブラウザで動く台本（一覧の直後に is:inline で置き、描く前に動かす）。
 * - 見た人の今日（日本時間）と同じ日の回に「今日」、後の回に「予定」の印を付ける（CI を毎日動かさないため、ブラウザで決める）。
 * - recent（/history/）のときは、さらに:
 *   - 今日の前後 RECENT_DAYS 日より外の回を隠す。1つも残らなければ「この期間の練習はありません」を出す。
 *   - 「過去の練習メニューを見る」の行き先を、今日から決め直す（olderMonth と同じ決まり）。
 *   - # の回が表示されていない（範囲の外・HTML にない）ときは、その月のページ（/history/YYYY-MM/#<id>）へ移る。
 * JS が動かないときは、HTML に入れた回を全部出し、印は付かない。
 * all は全部の回の [id, 開催日]（# の回の月を引くため）。
 */
export function historyScript(opts: { recent: boolean; base: string; all?: [string, string][] }): string {
	return `(() => {
const o = ${JSON.stringify({ ...opts, days: RECENT_DAYS })};
const root = document.currentScript.parentElement;
const dayNo = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
const p = {};
for (const x of new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date())) p[x.type] = x.value;
const t = dayNo(p.year + '-' + p.month + '-' + p.day);
let shown = 0;
for (const s of root.querySelectorAll('.session[data-date]')) {
	const diff = dayNo(s.dataset.date) - t;
	const when = s.querySelector('.when');
	if (when && diff >= 0) {
		when.textContent = diff === 0 ? '今日' : '予定';
		when.classList.add(diff === 0 ? 'is-today' : 'is-planned');
		when.hidden = false;
	}
	if (o.recent) {
		s.hidden = Math.abs(diff) > o.days;
		if (!s.hidden) shown++;
	}
}
if (!o.recent) return;
const empty = root.querySelector('.empty');
if (empty) empty.hidden = shown > 0;
const all = o.all || [];
const older = all.find(([, d]) => dayNo(d) < t - o.days) || all[all.length - 1];
const link = root.querySelector('.older');
if (link && older) link.href = o.base + '/history/' + older[1].slice(0, 7) + '/';
const go = () => {
	const id = decodeURIComponent(location.hash.slice(1));
	if (!id) return;
	const el = document.getElementById(id);
	if (el && !el.hidden) return;
	const hit = all.find(([k]) => k === id);
	if (hit) location.replace(o.base + '/history/' + hit[1].slice(0, 7) + '/#' + encodeURIComponent(id));
};
go();
addEventListener('hashchange', go);
})();`;
}
