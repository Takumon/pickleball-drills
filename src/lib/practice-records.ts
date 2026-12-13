/**
 * 練習の記録のカード（src/components/PracticeRecordCard.astro）に渡す、1回分の表示用データを作る。
 * 練習の記録のページ（/history/）と、月ごとのページ（/history/YYYY-MM/）で使う。
 * データは src/data/practice-history.ts。
 */
import { getCollection } from 'astro:content';
import { aimLabel, blocks, drillName, fmtMin, menuToQuery, totalMinutes, type CatalogDrill } from './menu';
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
	/** 例: ['3時間', '3面・15人'] */
	meta: string[];
	theme?: string;
	/** 今回のねらい（テーマの下に出す。札（なぜ・目標・3つ目）と文。ないときは空） */
	aim: { label: string; text: string }[];
	total: string;
	/** 合計の札（練習の長さと違うときだけ。カードの meta の札の横に出す） */
	totalChip?: string;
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
			meta: [`${s.hours}時間`, [s.courts ? `${s.courts}面` : '', s.people ? `${s.people}人` : ''].filter(Boolean).join('・')].filter(Boolean),
			// 合計は、練習の長さと違うときだけ札に出す（同じときは「N時間」と重なる。書き手の指摘 2026-12-13: 合計の場所に違和感）
			totalChip: totalMinutes(menu) !== s.hours * 60 ? `合計 ${fmtMin(totalMinutes(menu))}` : undefined,
			theme: menu.theme,
			aim: (menu.aim ?? []).map((text, i) => ({ label: aimLabel(i, menu.aimHow), text })),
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

/** 日本時間の今日（YYYY-MM-DD） */
const tokyoToday = (now = new Date()) => {
	const p = Object.fromEntries(
		new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' })
			.formatToParts(now)
			.map((x) => [x.type, x.value]),
	);
	return `${p.year}-${p.month}-${p.day}`;
};

/** 日付の古い順（同じ日は前半 → 後半、同じ時間帯でレベルで分けた回はデータの並びのまま）に並べる */
const byDate = (records: PracticeRecord[], month: (a: PracticeRecord, b: PracticeRecord) => number = () => 0) =>
	records
		.map((r, i) => ({ r, i }))
		.sort(
			(a, b) =>
				month(a.r, b.r) ||
				(a.r.date < b.r.date ? -1 : a.r.date > b.r.date ? 1 : 0) ||
				Number(a.r.part === '後半') - Number(b.r.part === '後半') ||
				a.i - b.i,
		)
		.map((x) => x.r);

/**
 * /history/ の HTML に入れる回: ビルドした日（日本時間）からあとの回を、日付の古い順（今日 → 先の日。月をまたいでも1本の並び）に。
 * 見た人の今日より前になった回は、ページの台本（historyScript）が隠す。ビルドした日より前の回は見た日にも必ず前なので HTML に入れない。
 */
export const upcomingForBuild = (records: PracticeRecord[]) => {
	const today = tokyoToday();
	return byDate(records.filter((r) => r.date >= today));
};

/**
 * 月ごとのページ（/history/YYYY-MM/）に並べる順（書き手が決めた 2026-12-08）: 月は新しい月が上、同じ月の中は日付の古い順（1日 → 30日）。
 * 同じ日は前半 → 後半、同じ時間帯でレベルで分けた回はデータの並びのまま。
 * practiceRecords() の並び（新しい順）は、月の一覧などの「一番新しい回を探す」処理が使うので、そちらは変えない。
 */
export const displayOrder = (records: PracticeRecord[]) => byDate(records, (a, b) => (a.month < b.month ? 1 : a.month > b.month ? -1 : 0));

/** データにある月（新しい順） */
export const recordMonths = (records: PracticeRecord[]) => [...new Set(records.map((r) => r.month))];

/**
 * 練習の記録のページに置く、見た人のブラウザで動く台本（一覧の直後に is:inline で置き、描く前に動かす）。
 * - 見た人の今日（日本時間）と同じ日の回に「今日」、後の回に「予定」の印を付ける（CI を毎日動かさないため、ブラウザで決める）。
 * - upcoming（/history/）のときは、さらに:
 *   - 今日より前の回を隠す（HTML はビルドした日からあとの回なので、ビルドのあとで過ぎた回が残っている）。1つも残らなければ、予定がまだないという文を出す。
 *   - # の回が表示されていない（過ぎた回・HTML にない）ときは、その月のページ（/history/YYYY-MM/#<id>）へ移る。
 * JS が動かないときは、HTML に入れた回を全部出し、印は付かない。
 * all は全部の回の [id, 開催日]（# の回の月を引くため）。
 */
export function historyScript(opts: { upcoming: boolean; base: string; all?: [string, string][] }): string {
	return `(() => {
const o = ${JSON.stringify(opts)};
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
	if (o.upcoming) {
		s.hidden = diff < 0;
		if (!s.hidden) shown++;
	}
}
if (!o.upcoming) return;
const empty = root.querySelector('.empty');
if (empty) empty.hidden = shown > 0;
const all = o.all || [];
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
