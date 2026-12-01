/**
 * ドリルの人数（1組の人数）。ページの印・ドリル一覧の絞り込み・ビルダーの絞り込み・drills.json で、この1か所の数え方を使う。
 * 書き手と決めた（2026-12-01）: 人数はサブカテゴリとは別の欄にし、メインの図（diagram.players）の人数から自動で数える。
 * 図と違う人数でもできるドリルだけ、データに `people: 4` か `people: [3, 4]`（3〜4人）を書いて上書きする。
 */

export interface People {
	min: number;
	max: number;
}

/** ドリル一覧・ビルダーの絞り込みに出す人数（書き手と決めた: 2人・3人・4人） */
export const peopleFilterOptions = [2, 3, 4] as const;

/** 人数を数えるのに要るドリルの項目（Drill の一部） */
interface PeopleSource {
	diagram?: { players: unknown[] };
	people?: number | [number, number];
}

/** ドリルの人数。上書き（people）があればそれ、なければメインの図の人数。図もなければ undefined */
export function drillPeople(d: PeopleSource): People | undefined {
	if (d.people !== undefined) return typeof d.people === 'number' ? { min: d.people, max: d.people } : { min: d.people[0], max: d.people[1] };
	const n = d.diagram?.players.length ?? 0;
	return n > 0 ? { min: n, max: n } : undefined;
}

/** 印の文字（例: 「2人」「3〜4人」） */
export const peopleLabel = (p: People) => (p.min === p.max ? `${p.min}人` : `${p.min}〜${p.max}人`);

/** n 人で練習できるか（範囲のドリルは、その人数を含めば当てはまる） */
export const fitsPeople = (p: People | undefined, n: number) => !!p && p.min <= n && n <= p.max;
