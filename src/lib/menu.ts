/**
 * 練習メニューの URL 形式（メニュー表示とビルダーで共通）。
 *
 *   /?v=1&theme=テーマ&total=120&m=h:リセット,rst001:2x5,drp001.fh:2x5,b:5,x60:のこりゲーム
 *
 * - v: 形式の版（今は 1）。theme: テーマ（任意）。total: 練習全体の時間（分、任意）。
 * - aim: 今回のねらい（任意。なぜ・目標・3つ目の順に aim を3回書く。テーマの下に出す。書き手が決めた 2026-12-13）。
 * - aimhow: 今回のねらいの3つ目の札（打ち方・動き方・判断。書かなければ打ち方）。
 * - m: メニューの中身。カンマ区切りの項目の列。
 *   - `drp001:2x5`   ドリル（2分×5セット）。派生形は `drp001.fh:2x5`
 *   - `h:見出し`      ブロックの見出し
 *   - `b:5`          休憩（分）
 *   - `x60:本文` / `x:本文`  自由記述（分数は任意）
 * クエリの名前は大文字・小文字を区別せずに読む。
 */

export type MenuItem =
	| { kind: 'drill'; id: string; variant?: string; min: number; sets: number }
	| { kind: 'heading'; text: string }
	| { kind: 'break'; min: number }
	| { kind: 'note'; text: string; min?: number };

export interface Menu {
	theme?: string;
	/**
	 * 今回のねらい（テーマの下に出す。練習の場で説明する時間を減らすため。書き手が決めた 2026-12-13）。
	 * 3つの文を、なぜ → 目標 → 3つ目（aimHow の札）の順に書く（それぞれ aimLabel の札を付けて出す）
	 */
	aim?: string[];
	/** 今回のねらいの3つ目の札。打ち方の決まりがない回（フットワーク・作戦など）は、動き方か判断にする（書かなければ打ち方。書き手が決めた 2026-12-13） */
	aimHow?: AimHow;
	total?: number;
	items: MenuItem[];
}

export const MENU_VERSION = 1;

/**
 * 今回のねらいの3つの文に付ける札（なぜ・目標・3つ目。書き手が決めた 2026-12-13）。
 * 3つ目は回ごとに選ぶ: 打ち方（どう打つか）・動き方（どう動くか。フットワークの回など）・判断（どこを狙うか、いつ動くか。作戦の回など）。
 * 選べる言葉を増やすときは書き手に聞く
 */
export const AIM_HOWS = ['打ち方', '動き方', '判断'] as const;
export type AimHow = (typeof AIM_HOWS)[number];
export const aimLabel = (i: number, how: AimHow = '打ち方') => (['なぜ', '目標', how] as const)[i] ?? '';
/**
 * 今回のねらいをそろえる（3つまで、前後の空白をとり、うしろの空欄を落とす）。全部空ならねらいなし（undefined）。
 * 途中の空欄は残す（札は場所で決まるため。ビルダーで「目標」だけ書くこともできる。2026-12-13）
 */
export function cleanAim(aim?: readonly string[]): string[] | undefined {
	const a = (aim ?? []).slice(0, 3).map((x) => x.trim());
	while (a.length && !a[a.length - 1]) a.pop();
	return a.length ? a : undefined;
}
/** 出すねらい（空欄の行は出さない。札は場所で決める） */
export const aimRows = (menu: Pick<Menu, 'aim' | 'aimHow'>) =>
	(menu.aim ?? []).map((text, i) => ({ label: aimLabel(i, menu.aimHow), text: text.trim() })).filter((r) => r.text);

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
 * lob007「クロスロブ → 下がってドロップ」は lob004 の派生形 cross（クロスにロブ）、gam011「7/11 スマッシュのリセットから」は gam006 の派生形 smash にまとめた。
 * lob004・lob007 にあったフォア・バックの派生形（図のない、文だけのもの）はやめた（書き手と決めた 2026-12-02: 派生形は1段だけ）。
 * 4th013 の派生形 cone（コーンをねらう）と ret（相手が返す）は、派生形をなくして4th013「4thで相手の足元をねらう」の本体にした（書き手が決めた 2026-12-06。
 * 本体は、前の ret の中身）。4th011 の派生形 ret（相手が返す）も、前に 4th013 へ移していたので、同じく 4th013 の本体を開く。
 * 4th011 のページを ?variant=ret で開いたときは、ドリルのページ（src/components/DrillDetail.astro）が同じ表で 4th013 へ移す。
 * 4th013 自身のページを ?variant=cone・?variant=ret で開いたときは、派生形がないので、そのまま本体が開く（DrillDetail.astro は移り先が同じ ID なら移さない）。
 *
 * 名前は「ID」か「ID.派生形」、値は「ID」か「ID.派生形」。読み替えの決まりは renameDrill
 */
export const RENAMED_IDS: Record<string, string> = {
	vdk001: 'dnk013',
	rst005: 'rst004.low',
	rst006: 'rst004.smash',
	lob006: 'lob001.cross',
	rst007: 'rst003.side',
	spd005: 'spd003.speedup',
	vly006: 'vly003.tran',
	drp004: 'drp003.return',
	drp005: 'drp003.serve',
	lob007: 'lob004.cross',
	'lob007.fh': 'lob004.cross',
	'lob007.bh': 'lob004.cross',
	// やめた派生形は、図の派生形（ストレートにロブ）で読む
	'lob004.fh': 'lob004',
	'lob004.bh': 'lob004',
	gam011: 'gam006.smash',
	// やめた派生形（制限なし）は、既定の派生形（フォア）で読む
	'vly019.random': 'vly019',
	// ほかのドリルへ移した派生形
	'4th011.ret': '4th013',
	'dnk006.hop': 'dnk018',
	// 派生形をなくして本体にしたもの。練習メニューの 4th013.cone・4th013.ret は 4th013 の本体を開く
	'4th013.cone': '4th013',
	'4th013.ret': '4th013',
};

/**
 * 付け替えたドリルの ID と派生形を読み替える（練習メニューの URL と、古いドリルのページの ?variant= の両方で使う。src/pages/3xx.astro）。
 * 1. 「ID.派生形」の読み替えがあれば、それを使う（lob007.bh → lob004.cross）。
 * 2. なければ「ID」の読み替えを使う。読み替え先に派生形があればそれを使い、なければ元の派生形をそのまま使う（vdk001.fh → dnk013.fh）。
 * 3. どちらもなければ、そのまま
 */
export function renameDrill(id: string, variant: string | undefined): { id: string; variant: string | undefined } {
	const exact = variant ? RENAMED_IDS[`${id}.${variant}`] : undefined;
	const to = exact ?? RENAMED_IDS[id];
	if (!to) return { id, variant };
	const [newId, newVariant] = to.split('.');
	return { id: newId, variant: exact ? newVariant : (newVariant ?? variant) };
}

function tokenToItem(token: string): MenuItem | undefined {
	const t = token.trim();
	if (!t) return undefined;
	let m: RegExpMatchArray | null;
	if ((m = t.match(/^h:(.*)$/is))) return { kind: 'heading', text: m[1] };
	if ((m = t.match(/^b:(\d+(?:\.\d+)?)$/i))) return { kind: 'break', min: Number(m[1]) };
	if ((m = t.match(/^x(\d+(?:\.\d+)?)?:(.*)$/is))) return { kind: 'note', text: m[2], min: m[1] ? Number(m[1]) : undefined };
	if ((m = t.match(/^([a-z0-9]{3}\d{3})(?:\.([a-z0-9]+))?:(\d+(?:\.\d+)?)x(\d+)$/i)))
	{
		const { id, variant } = renameDrill(m[1].toLowerCase(), m[2]?.toLowerCase());
		return { kind: 'drill', id, variant, min: Number(m[3]), sets: Number(m[4]) };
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
	const aim: string[] = [];
	raw.forEach((v, k) => {
		// 札があるのは3つ目まで（なぜ・目標・3つ目）。それより多い文は読まない。空欄も場所を守るために読む（cleanAim）
		if (k.toLowerCase() === 'aim' && aim.length < 3) aim.push(v);
	});
	const aims = cleanAim(aim);
	const how = q.get('aimhow');
	// 札が出るのは3つ目の文があるときだけ。ないときは札も読まない（同じ中身のメニューが同じクエリになるように）
	const aimHow = AIM_HOWS.find((h) => h === how && h !== '打ち方');
	return { theme: q.get('theme') || undefined, aim: aims, aimHow: aims?.length === 3 ? aimHow : undefined, total: total > 0 ? total : undefined, items };
}

/** メニューをクエリ文字列（先頭の ? なし）にする */
export function menuToQuery(menu: Menu): string {
	const p = new URLSearchParams();
	p.set('v', String(MENU_VERSION));
	if (menu.theme?.trim()) p.set('theme', menu.theme.trim());
	const aim = cleanAim(menu.aim);
	for (const a of aim ?? []) p.append('aim', a);
	if (aim?.length === 3 && menu.aimHow && menu.aimHow !== '打ち方') p.set('aimhow', menu.aimHow);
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

/**
 * 見出しの合計に入れる分数。休憩はそれだけで1つの区切りなので、見出しの合計には入れない。
 * メニュー全体の合計（totalMinutes）には入れる（書き手と決めた 2026-12-03）
 */
export const sectionMinutes = (it: MenuItem) => (it.kind === 'break' ? 0 : itemMinutes(it));

/**
 * どの見出しのまとまりにも入れない自由記述（設営・片付け。下の「バッファ」も）。前後の項目と別の、見出しなしのまとまりにする
 * （書き手と決めた 2026-12-06: 片付けが最後の見出しの中に入って、その見出しの合計に足されていた）
 */
const STANDALONE_NOTES = ['設営', '片付け'];
/** 「バッファ（理由）」の行（予定の回で最初からとっておく時間と、実際にやった回で予定どおりに進まず空いた時間。書き手の指示 2026-12-13。前は「延びた時間」と書いていた）も、見出しのまとまりに入れない */
const STANDALONE_PREFIXES = ['バッファ'];
export const isStandalone = (it: MenuItem) =>
	it.kind === 'note' && (STANDALONE_NOTES.includes(it.text.trim()) || STANDALONE_PREFIXES.some((p) => it.text.trim().startsWith(p)));

/**
 * 見出しごとのまとまり（最初の見出しより前の項目は、見出しなしのまとまり）。
 * 休憩で見出しのまとまりが終わる。休憩のあと、次の見出しまでの項目は、見出しなしのまとまりにする
 * （見出しの合計に入れず、全体の合計には入れる。書き手と決めた 2026-12-03: ゲーム・片付けを見出しなしで置くため）
 */
export function blocks(menu: Menu): { heading?: string; items: MenuItem[]; minutes: number }[] {
	const out: { heading?: string; items: MenuItem[]; minutes: number }[] = [];
	let prev: MenuItem | undefined;
	for (const it of menu.items) {
		if (it.kind === 'heading') out.push({ heading: it.text, items: [], minutes: 0 });
		else {
			if (
				out.length === 0 ||
				(prev?.kind === 'break' && it.kind !== 'break' && out[out.length - 1].heading !== undefined) ||
				isStandalone(it) ||
				(prev !== undefined && isStandalone(prev))
			)
				out.push({ items: [], minutes: 0 });
			const b = out[out.length - 1];
			b.items.push(it);
			b.minutes += sectionMinutes(it);
		}
		prev = it;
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
	/** default: 図で描いている派生形。メニューでは、これを選んだときは派生形を書かない */
	variants: { key: string; name: string; default?: boolean }[];
	/** ビルダーで足したときの初期値 */
	builderDefault?: { min: number; sets: number };
}

/**
 * ビルダーの「ドリルを探す」で、足す前にどんな練習かを思い出すためのもの（/builder-catalog.json の1件。一覧の行と、マウスを乗せたときのカード）。
 * ビルダーしか使わないので、メニュー表示も読む /drills.json とは分けている（スマホで開くメニュー表示を重くしないため）。
 * description: ドリルの説明。focus: 練習の目的。steps: やり方の最初の3つまで、stepCount: やり方の数。
 * focus と steps は、図で描いている派生形の中身（ドリルのページを開いたときに出るもの）。og: 共有の画像（図のないドリルはなし）
 */
export interface CatalogPeek {
	description?: string;
	focus?: string;
	steps?: string[];
	stepCount?: number;
	og?: string;
}

/** 分数の表示（例: 2 → "2分"、1.5 → "1.5分"） */
export const fmtMin = (n: number) => `${trim(n)}分`;

/**
 * メニューで選んだ派生形。図で描いている派生形（default）や、指定がないときは undefined。
 * メニューには、図と違う派生形を選んだときだけ派生形を書く
 */
export function chosenVariant(it: Extract<MenuItem, { kind: 'drill' }>, d: CatalogDrill | undefined) {
	const v = d?.variants.find((x) => x.key === it.variant);
	return v && !v.default ? v : undefined;
}

/**
 * ドリルの表示名。派生形のあるドリルは、選んだ派生形（指定がなければ default）の名前をいつも括弧で付ける。
 * 基本の形（混ぜる・決まりを足さない派生形）にも括弧を付ける（書き手が決めた 2026-12-14。括弧がないと、メンバーがどういう練習か分からない）。派生形のないドリルは題名だけ
 */
export function drillName(it: Extract<MenuItem, { kind: 'drill' }>, byId: Map<string, CatalogDrill>): string {
	const d = byId.get(it.id);
	if (!d) return `見つからないドリル（${it.id}）`;
	const v = d.variants.find((x) => x.key === it.variant) ?? d.variants.find((x) => x.default);
	return v ? `${d.title}（${v.name}）` : d.title;
}

/** チャットに投稿する文章（今の投稿に近い形）。最後にメニューのURLを付ける */
export function menuToText(menu: Menu, byId: Map<string, CatalogDrill>, url: string): string {
	const lines: string[] = [];
	if (menu.theme?.trim()) lines.push(`テーマ：${menu.theme.trim()}`, '');
	const aim = aimRows(menu);
	if (aim.length) lines.push('今回のねらい', ...aim.map((r) => `・${r.label}：${r.text}`), '');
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
