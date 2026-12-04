/**
 * 練習メニューのビルダー（PC向け）。「保存したメニュー」の一覧を中心にした作り（書き手の指示 2026-12-04:
 * 「保存したメニューは、ドリルを探す・メニュー・プレビューの全部にかかっているので、全部を囲うようにしたい」）。
 *
 * - ページの題「練習メニューを作る」の下に、作ったメニューの名前を1行1件で並べる（src/lib/saved-menus.ts）。
 *   並びは作った順で、いじっても動かさない（押したい行を見失わないため）。一番下に「＋ 新しいメニューを作る」。
 * - 名前を押すと、その行のすぐ下に3列（左でドリルを探して足す・真ん中でメニューを組む・右でメニュー表示のページをスマホの幅で映す）が
 *   ふわっと開く（アコーディオン）。開けるのはいつも1つだけ。別の名前を押すと今のを閉じてそちらを開き、開いている名前をもう一度押すと閉じる。
 * - 開いているメニューを直すと、そのまま保存する（「保存」のボタンはない）。メニュー名がメニュー表示のページの題（theme）になる。
 * - ページを開いたときは、最後に開いたメニュー（ACTIVE_KEY）を開いた状態で始める。
 * - 残るのはこの端末のこのブラウザの中だけ。ほかの人に渡すときは URL（メニュー表示のページ）を使う。一覧の各行の「リンクをコピー」でも取れる。
 * - ブラウザに保存できない環境では、一覧の上にそう出し、メニューは画面の中だけで組める（再読み込みで消える）。
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
	drillName,
	fmtMin,
	sectionMinutes,
	menuToQuery,
	menuToText,
	parseMenu,
	totalMinutes,
	type CatalogDrill,
	type Menu,
	type MenuItem,
} from '../../lib/menu';
import { categories } from '../../config/categories';
import { peopleFilterOptions, fitsPeople } from '../../lib/drill-people';
import {
	ACTIVE_KEY,
	LEGACY_WORK_KEY,
	SAVED_KEY,
	cleanName,
	copyName,
	menuQuery,
	menuTheme,
	newSavedId,
	readKey,
	readSaved,
	savedInfo,
	writeKey,
	writeSaved,
	type SavedMenu,
} from '../../lib/saved-menus';

type Row = MenuItem & { uid: number };
/** 開いているメニューの中身（行には並べ替えのための uid を付ける） */
interface Work {
	total?: number;
	rows: Row[];
}

/** 3列の幅（左の「ドリルを探す」と右のプレビュー）。境目をドラッグして変え、ブラウザに残す */
const WIDTHS_KEY = 'pickleball-drills:builder-widths';
const COL = { cat: { min: 240, def: 380 }, prev: { min: 320, def: 400 }, menuMin: 360, gap: 20 } as const;
type Widths = { cat: number; prev: number };
const loadWidths = (): Widths => {
	try {
		const w = JSON.parse(localStorage.getItem(WIDTHS_KEY) ?? 'null');
		if (w && typeof w.cat === 'number' && typeof w.prev === 'number') return w;
	} catch {
		/* 読めなければ既定の幅 */
	}
	return { cat: COL.cat.def, prev: COL.prev.def };
};
/** 行と知らせが消えるのにかける時間（builder.astro の .row.leaving・.notice.leaving の 0.2s と合わせる。図の表示の消え方と同じ） */
const LEAVE_MS = 200;
/** 3列が開く・閉じるのにかける時間（練習メニューの行の開閉の 300ms に近づけ、閉じるほうは少し短く） */
const OPEN_MS = 300;
const CLOSE_MS = 200;
const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let nextUid = 1;
const withUid = (it: MenuItem): Row => ({ ...it, uid: nextUid++ });
const toItems = (rows: Row[]) => rows.map(({ uid: _uid, ...it }) => it as MenuItem);
/** 保存したクエリから、開いて直す中身を作る（読めなければ空） */
const workFromQuery = (query: string): Work => {
	const m = parseMenu(query);
	return m ? { total: m.total, rows: m.items.map(withUid) } : { rows: [] };
};
const newMenu = (name: string, m: Omit<Menu, 'theme'>, time = Date.now()): SavedMenu => ({
	id: newSavedId(),
	name,
	query: menuQuery(name, m),
	createdAt: time,
	updatedAt: time,
});

/** ブラウザに残せるか。unavailable: 初めから読み書きできない、failed: 書こうとして書けなかった（容量の上限など） */
type Store = 'ok' | 'unavailable' | 'failed';

/**
 * ページを開いたときの一覧と、開いた状態で始めるメニュー。
 * 1. 前の作りで残していた作業中のメニュー（LEGACY_WORK_KEY）に行があれば、一覧の最後に足す（名前はテーマ、なければ「無題のメニュー」）。そのあと消す。
 * 2. URL にメニューがあれば（メニューの URL の /? を /builder/? に変えて開いたとき）、新しいメニューとして一覧の最後に足して開く。
 * 3. なければ、最後に開いたメニュー（ACTIVE_KEY）を開く。それもなく、1で足したメニューがあれば、それを開く。
 */
function loadInitial(): { list: SavedMenu[]; store: Store; openId: string | null; work: Work } {
	const read = readSaved();
	const store: Store = read ? 'ok' : 'unavailable';
	let list = read?.list ?? [];
	let changed = read?.changed ?? false;
	let openId: string | null = null;
	const now = Date.now();
	if (read) {
		const legacy = readKey(LEGACY_WORK_KEY);
		if (legacy !== null) {
			const m = parseMenu(legacy);
			if (m && m.items.length > 0) {
				const item = newMenu(cleanName(m.theme ?? ''), m, now);
				list = [...list, item];
				changed = true;
				openId = item.id;
			}
			writeKey(LEGACY_WORK_KEY, null);
		}
	}
	const fromUrl = parseMenu(location.search);
	if (fromUrl) {
		// 読み込んだら URL からメニューを外す（そのまま再読み込みすると、同じメニューがもう1つ増えるため）
		history.replaceState(null, '', location.pathname);
		const item = newMenu(cleanName(fromUrl.theme ?? ''), fromUrl, now + 1);
		list = [...list, item];
		changed = true;
		openId = item.id;
	} else {
		const active = readKey(ACTIVE_KEY);
		if (active && list.some((s) => s.id === active)) openId = active;
	}
	if (changed && read) writeSaved(list);
	const open = list.find((s) => s.id === openId);
	if (open) writeKey(ACTIVE_KEY, open.id);
	return { list, store, openId: open?.id ?? null, work: open ? workFromQuery(open.query) : { rows: [] } };
}

/** 入力欄が出たときに1回だけ、そこへ入力できるようにする（select なら中の文字を選ぶ） */
const focusOnce = (select: boolean) => (el: HTMLInputElement | null) => {
	if (!el || el.dataset.focused) return;
	el.dataset.focused = '1';
	el.focus();
	if (select) el.select();
};

/** 保存の残り方の説明（見出しの横の「?」に出す） */
const SAVED_NOTE = 'この端末のこのブラウザにだけ残ります。ほかの端末とは共有されず、ブラウザのデータを消すとなくなります。';

export default function Builder({ base }: { base: string }) {
	const urlOf = (query: string) => `${location.origin}${base}/?${query}`;
	const [initial] = useState(loadInitial);
	/** 保存したメニューの一覧（作った順）。ブラウザに残せない環境でも、画面の中ではこの一覧で組む */
	const [list, setList] = useState<SavedMenu[]>(initial.list);
	const listRef = useRef(list);
	listRef.current = list;
	const [store, setStore] = useState<Store>(initial.store);
	/** 開いているメニュー（いつも1つまで） */
	const [openId, setOpenId] = useState<string | null>(initial.openId);
	const [work, setWork] = useState<Work>(initial.work);

	// 列の幅: 境目（.splitter）を押さえて左右に動かす。真ん中の列は残りの幅で、狭くなりすぎないようにする
	const [widths, setWidths] = useState<Widths>(loadWidths);
	const [resizing, setResizing] = useState(false);
	const builderRef = useRef<HTMLDivElement>(null);
	const startResize = (side: 'cat' | 'prev', e: PointerEvent) => {
		e.preventDefault();
		const el = e.currentTarget as HTMLElement;
		try {
			el.setPointerCapture(e.pointerId);
		} catch {
			/* 続ける */
		}
		const startX = e.clientX;
		const start = { ...widths };
		const total = builderRef.current?.getBoundingClientRect().width ?? window.innerWidth;
		setResizing(true);
		let latest = start;
		const onMove = (ev: PointerEvent) => {
			const dx = ev.clientX - startX;
			const other = side === 'cat' ? start.prev : start.cat;
			const max = total - other - COL.menuMin - COL.gap * 2;
			const v = side === 'cat' ? start.cat + dx : start.prev - dx;
			const w = Math.round(Math.max(COL[side].min, Math.min(max, v)));
			latest = { ...start, [side]: w };
			setWidths(latest);
		};
		const onUp = () => {
			el.removeEventListener('pointermove', onMove);
			el.removeEventListener('pointerup', onUp);
			el.removeEventListener('pointercancel', onUp);
			setResizing(false);
			writeKey(WIDTHS_KEY, JSON.stringify(latest));
		};
		el.addEventListener('pointermove', onMove);
		el.addEventListener('pointerup', onUp);
		el.addEventListener('pointercancel', onUp);
	};
	const resetWidths = () => {
		setWidths({ cat: COL.cat.def, prev: COL.prev.def });
		writeKey(WIDTHS_KEY, null);
	};

	const [catalog, setCatalog] = useState<CatalogDrill[]>([]);
	const [category, setCategory] = useState('');
	/** 人数の絞り込み（'' = すべて。カテゴリの絞り込みと一緒に使う） */
	const [people, setPeople] = useState('');
	const [query, setQuery] = useState('');
	/**
	 * 知らせ（「コピーしました」など）。where は出す場所（'actions' = 真ん中の列のボタンの並び、'list' = 一覧の下、それ以外 = そのメニューの行）。
	 * key は同じ文を続けて出しても出方を初めから動かすため、leaving は消えかけ（上へ浮いて薄くなる）
	 */
	const [notice, setNotice] = useState<{ msg: string; where: string; key: number; leaving: boolean } | null>(null);
	const noticeTimers = useRef<number[]>([]);
	/** 足したばかりで弾ませる行（足したその1行だけ。開いたメニューの行は弾ませない） */
	const [popUid, setPopUid] = useState<number | null>(null);
	/** 消している途中の行（上へ浮いて薄くなり、消え終わってから行を詰める） */
	const [leaving, setLeaving] = useState<ReadonlySet<number>>(new Set());
	/** 作ったばかりで弾ませるメニューの行と、消している途中のメニューの行 */
	const [popEntry, setPopEntry] = useState<string | null>(null);
	const [leavingEntry, setLeavingEntry] = useState<string | null>(null);
	/** 新しいメニューの名前の入力欄（null のときは閉じている） */
	const [creating, setCreating] = useState<string | null>(null);
	/** 開いているメニューの名前を変えている途中の入力（null のときは変えていない） */
	const [renaming, setRenaming] = useState<string | null>(null);
	const [importText, setImportText] = useState('');
	// 並べ替え: 行の「≡」を指やマウスで押さえて上下に動かす（Pointer Events。スマホの指でも動く）
	const rowsRef = useRef<HTMLOListElement>(null);
	const [drag, setDrag] = useState<{ from: number; dy: number; to: number } | null>(null);
	const dragInfo = useRef<{ from: number; startPageY: number; mids: number[]; clientY: number; raf: number } | null>(null);

	useEffect(() => {
		fetch(`${base}/drills.json`)
			.then((r) => r.json())
			.then(setCatalog);
	}, []);

	const byId = useMemo(() => new Map(catalog.map((d) => [d.id, d])), [catalog]);
	const infos = useMemo(() => new Map(list.map((s) => [s.id, savedInfo(s)])), [list]);
	const opened = list.find((s) => s.id === openId);
	const menu: Menu = { theme: menuTheme(opened?.name ?? ''), total: work.total, items: toItems(work.rows) };
	const query$ = menuToQuery(menu);
	const viewUrl = urlOf(query$);
	const sum = totalMinutes(menu);
	const openIdRef = useRef(openId);
	openIdRef.current = openId;
	const queryRef = useRef(query$);
	queryRef.current = query$;

	/** 一覧を変える。ブラウザに残せる環境では、そのまま書く */
	const commit = (next: SavedMenu[]) => {
		listRef.current = next;
		setList(next);
		if (store === 'unavailable') return;
		setStore(writeSaved(next) ? 'ok' : 'failed');
	};

	// 開いているメニューを直したら、そのまま保存する
	useEffect(() => {
		if (!openId) return;
		const cur = listRef.current.find((s) => s.id === openId);
		if (!cur || cur.query === query$) return;
		commit(listRef.current.map((s) => (s.id === openId ? { ...s, query: query$, updatedAt: Date.now() } : s)));
	}, [query$, openId]);

	useEffect(() => {
		// 別のタブで直したり消したりしたときも、一覧と開いているメニューを合わせる
		const onStorage = (e: StorageEvent) => {
			if (e.key !== SAVED_KEY && e.key !== null) return;
			const r = readSaved();
			if (!r) return;
			listRef.current = r.list;
			setList(r.list);
			const id = openIdRef.current;
			if (!id) return;
			const it = r.list.find((s) => s.id === id);
			if (!it) {
				setOpenId(null);
				setWork({ rows: [] });
			} else if (it.query !== queryRef.current) setWork(workFromQuery(it.query));
		};
		window.addEventListener('storage', onStorage);
		return () => window.removeEventListener('storage', onStorage);
	}, []);

	// プレビュー: 入力のたびに読み込み直すと重いので、手が止まってから少し待って URL を変える。
	// 読み込み直しても、見ていた位置（スクロール）は保つ。別のメニューを開いたときは、すぐにそのメニューを映す（openMenu）
	const [previewUrl, setPreviewUrl] = useState(viewUrl);
	const previewRef = useRef<HTMLIFrameElement>(null);
	const previewScroll = useRef(0);
	useEffect(() => {
		const t = window.setTimeout(() => {
			try {
				previewScroll.current = previewRef.current?.contentWindow?.scrollY ?? 0;
			} catch {
				/* 読めなくても続ける */
			}
			setPreviewUrl(viewUrl);
		}, 500);
		return () => window.clearTimeout(t);
	}, [viewUrl]);
	const restorePreviewScroll = () => {
		try {
			previewRef.current?.contentWindow?.scrollTo(0, previewScroll.current);
		} catch {
			/* 戻せなくても続ける */
		}
	};

	// 3列の開閉（アコーディオン）。開くときも閉じるときも、高さと濃さを短く変える（動きを減らす設定ではすぐ変える）
	const panelRef = useRef<HTMLDivElement>(null);
	const headRefs = useRef(new Map<string, HTMLElement>());
	/** 閉じている途中（その間は、ほかの名前を押しても受け付けない） */
	const busy = useRef(false);
	/** 次に開くメニューを、動かして開くか（ページを開いたときは動かさない） */
	const animateOpen = useRef(false);
	const closePanel = (then: () => void) => {
		const el = panelRef.current;
		if (!el || reduceMotion()) return then();
		busy.current = true;
		el.style.overflow = 'hidden';
		const h = el.getBoundingClientRect().height;
		const a = el.animate([{ height: `${h}px`, opacity: 1 }, { height: '0px', opacity: 0 }], {
			duration: CLOSE_MS,
			easing: 'ease-in',
			fill: 'forwards',
		});
		a.onfinish = () => {
			busy.current = false;
			then();
		};
	};
	/** メニューを開く（null なら閉じる）。開いたメニューは、次にページを開いたときに開いた状態で始める */
	const openMenu = (id: string | null) => {
		const item = id ? listRef.current.find((s) => s.id === id) : undefined;
		setWork(item ? workFromQuery(item.query) : { rows: [] });
		setOpenId(item?.id ?? null);
		setRenaming(null);
		setPopUid(null);
		setLeaving(new Set());
		setDrag(null);
		if (!item) return;
		writeKey(ACTIVE_KEY, item.id);
		previewScroll.current = 0;
		setPreviewUrl(urlOf(item.query));
		animateOpen.current = true;
	};
	/** 今のを閉じてから、別のメニューを開く */
	const switchTo = (id: string) => (openIdRef.current ? closePanel(() => openMenu(id)) : openMenu(id));
	const toggle = (id: string) => {
		if (busy.current) return;
		if (openId === id) closePanel(() => openMenu(null));
		else switchTo(id);
	};
	useLayoutEffect(() => {
		if (!animateOpen.current) return;
		animateOpen.current = false;
		const el = panelRef.current;
		const head = openId ? headRefs.current.get(openId) : undefined;
		if (!el || !head) return;
		// 3列は高いので、押した名前がページの上のほうに見えるように合わせる（上に隠れているか、画面の下のほうにあるときだけ）
		const pad = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
		const top = head.getBoundingClientRect().top;
		if (top < pad || top > window.innerHeight * 0.4) head.scrollIntoView({ block: 'start', behavior: reduceMotion() ? 'auto' : 'smooth' });
		if (reduceMotion()) return;
		el.getAnimations().forEach((a) => a.cancel());
		el.style.overflow = 'hidden';
		const a = el.animate([{ height: '0px', opacity: 0 }, { height: `${el.scrollHeight}px`, opacity: 1 }], {
			duration: OPEN_MS,
			easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)',
		});
		// 開き終えたら overflow を戻す（隠したままだと、左の列とプレビューが画面に付いてこない。position: sticky）
		a.onfinish = a.oncancel = () => {
			el.style.overflow = '';
		};
	}, [openId]);

	// 知らせ（「コピーしました」など）は、図の「得点」のようにふわっと上がって出て、少し上へ浮いて消える（builder.astro の .notice）
	const flash = (msg: string, where = 'actions') => {
		noticeTimers.current.forEach((t) => window.clearTimeout(t));
		setNotice((n) => ({ msg, where, key: (n?.key ?? 0) + 1, leaving: false }));
		noticeTimers.current = [
			window.setTimeout(() => setNotice((n) => n && { ...n, leaving: true }), 2500),
			window.setTimeout(() => setNotice(null), 2500 + LEAVE_MS),
		];
	};
	const noticeAt = (where: string) =>
		notice?.where === where && (
			<span key={notice.key} class={`notice${notice.leaving ? ' leaving' : ''}`} role="status">
				{notice.msg}
			</span>
		);
	const copy = async (text: string, msg: string, where?: string) => {
		try {
			await navigator.clipboard.writeText(text);
			flash(msg, where);
		} catch {
			flash('コピーできませんでした', where);
		}
	};

	/** 新しいメニューを一覧の最後に足して開く */
	const addMenu = (item: SavedMenu) => {
		commit([...listRef.current, item]);
		setPopEntry(item.id);
		switchTo(item.id);
	};
	const createMenu = () => {
		if (creating === null || busy.current) return;
		addMenu(newMenu(cleanName(creating), { items: [] }));
		setCreating(null);
	};
	const importMenu = () => {
		const t = importText.trim();
		const q = t.includes('?') ? t.slice(t.indexOf('?')) : t;
		const m = parseMenu(q);
		if (!m) return flash('メニューのURLとして読めませんでした', 'list');
		if (busy.current) return;
		const item = newMenu(cleanName(m.theme ?? ''), m);
		addMenu(item);
		setImportText('');
		flash('読み込みました', item.id);
	};
	const finishRename = () => {
		if (renaming === null || !opened) return;
		const name = cleanName(renaming);
		setRenaming(null);
		if (name === opened.name) return;
		// 名前と一緒に、題（theme）を変えたクエリも書く
		const q = menuQuery(name, { total: work.total, items: menu.items });
		commit(listRef.current.map((s) => (s.id === opened.id ? { ...s, name, query: q, updatedAt: Date.now() } : s)));
	};
	const duplicateMenu = () => {
		if (!opened || busy.current) return;
		const item = newMenu(copyName(opened.name, listRef.current), { total: work.total, items: menu.items });
		addMenu(item);
		flash('複製しました', item.id);
	};
	const deleteMenu = () => {
		if (!opened || busy.current) return;
		const s = opened;
		if (!window.confirm(`「${s.name}」を消します。元には戻せません。よろしいですか？`)) return;
		const drop = () => {
			setLeavingEntry(null);
			commit(listRef.current.filter((x) => x.id !== s.id));
			if (readKey(ACTIVE_KEY) === s.id) writeKey(ACTIVE_KEY, null);
			flash(`「${s.name}」を消しました`, 'list');
		};
		closePanel(() => {
			openMenu(null);
			if (reduceMotion()) return drop();
			setLeavingEntry(s.id);
			window.setTimeout(drop, LEAVE_MS);
		});
	};

	const update = (fn: (rows: Row[]) => Row[]) => setWork((w) => ({ ...w, rows: fn(w.rows) }));
	const add = (it: MenuItem) => {
		const row = withUid(it);
		setPopUid(row.uid);
		update((rows) => [...rows, row]);
	};
	const patch = (uid: number, p: Partial<MenuItem>) =>
		update((rows) => rows.map((r) => (r.uid === uid ? ({ ...r, ...p } as Row) : r)));
	/** 行を消す。図の表示の消え方と同じく、少し上へ浮きながら薄くなり、消え終わってから行を詰める（視差効果を減らす設定ではすぐ消す） */
	const remove = (uid: number) => {
		if (leaving.has(uid)) return;
		const drop = () => {
			update((rows) => rows.filter((r) => r.uid !== uid));
			setLeaving((l) => {
				const next = new Set(l);
				next.delete(uid);
				return next;
			});
		};
		if (reduceMotion()) return drop();
		setLeaving((l) => new Set([...l, uid]));
		window.setTimeout(drop, LEAVE_MS);
	};
	const move = (from: number, to: number) =>
		update((rows) => {
			if (to < 0 || to >= rows.length || from === to) return rows;
			const next = rows.slice();
			const [r] = next.splice(from, 1);
			next.splice(to, 0, r);
			return next;
		});

	/** ドリルを足す。派生形を指定したときは、それを選んだ状態で足す（図の派生形なら指定しないのと同じ） */
	const addDrill = (d: CatalogDrill, variantKey?: string) =>
		add({
			kind: 'drill',
			id: d.id,
			variant: d.variants.find((v) => v.key === variantKey && !v.default)?.key,
			min: d.builderDefault?.min ?? 2,
			sets: d.builderDefault?.sets ?? 5,
		});

	const filtered = catalog.filter(
		(d) =>
			(!category || d.category === category || (d.subCategories ?? []).includes(category)) &&
			(!people || fitsPeople(d.people, Number(people))) &&
			(!query.trim() || `${d.title} ${d.id}`.toLowerCase().includes(query.trim().toLowerCase())),
	);
	// 絞り込みの選択肢: メインかサブカテゴリでドリルが1つでもあるカテゴリ（サブカテゴリだけのカテゴリも出す）
	const categoriesInCatalog = categories
		.filter((c) => catalog.some((d) => d.category === c.code || (d.subCategories ?? []).includes(c.code)))
		.map((c) => [c.code, c.label] as const);

	// 見出しごとの合計（見出しの行に出す。休憩は入れない。休憩で見出しのまとまりが終わる。src/lib/menu.ts の blocks と同じ）
	const headingMinutes = new Map<number, number>();
	{
		let current: number | undefined;
		for (const r of work.rows) {
			if (r.kind === 'heading') {
				current = r.uid;
				headingMinutes.set(r.uid, 0);
			} else if (r.kind === 'break') current = undefined;
			else if (current !== undefined) headingMinutes.set(current, (headingMinutes.get(current) ?? 0) + sectionMinutes(r));
		}
	}

	const remain = work.total ? work.total - sum : undefined;

	/** 動かしている行の位置と、離したときに入る位置を計算する */
	const updateDrag = () => {
		const info = dragInfo.current;
		if (!info) return;
		const pageY = info.clientY + window.scrollY;
		// 動かしている行を除いた行のうち、真ん中が指より上にある行の数 = 入る位置
		const to = info.mids.filter((m, k) => k !== info.from && m < pageY).length;
		setDrag({ from: info.from, dy: pageY - info.startPageY, to });
	};
	const startDrag = (i: number, e: PointerEvent) => {
		e.preventDefault();
		// 指がつまみの外に出ても動きを受け取り続ける（取れない環境でも並べ替えは続ける）
		try {
			(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		} catch {
			/* 続ける */
		}
		const rows = [...(rowsRef.current?.querySelectorAll<HTMLElement>(':scope > li.row') ?? [])];
		const mids = rows.map((el) => {
			const r = el.getBoundingClientRect();
			return r.top + window.scrollY + r.height / 2;
		});
		const info = { from: i, startPageY: e.clientY + window.scrollY, mids, clientY: e.clientY, raf: 0 };
		dragInfo.current = info;
		// 画面の上端・下端の近くでは、自動でスクロールする（長いメニューでも遠くまで運べる）
		const EDGE = 70;
		const tick = () => {
			const cur = dragInfo.current;
			if (!cur) return;
			if (cur.clientY < EDGE) window.scrollBy(0, -8);
			else if (cur.clientY > window.innerHeight - EDGE) window.scrollBy(0, 8);
			updateDrag();
			cur.raf = requestAnimationFrame(tick);
		};
		info.raf = requestAnimationFrame(tick);
		updateDrag();
	};
	const moveDrag = (e: PointerEvent) => {
		if (!dragInfo.current) return;
		dragInfo.current.clientY = e.clientY;
	};
	const endDrag = () => {
		const info = dragInfo.current;
		if (!info) return;
		cancelAnimationFrame(info.raf);
		dragInfo.current = null;
		setDrag((d) => {
			if (d && d.to !== d.from) move(d.from, d.to);
			return null;
		});
	};
	/** 離したときに入る位置の目印（その行の上に線を引く。最後なら最後の行の下） */
	const dropMark = (i: number): string => {
		if (!drag || drag.to === drag.from) return '';
		const others = work.rows.map((_, k) => k).filter((k) => k !== drag.from);
		if (drag.to < others.length) return others[drag.to] === i ? ' drop-before' : '';
		return others[others.length - 1] === i ? ' drop-after' : '';
	};

	/** 開いたメニューの3列（左でドリルを探す・真ん中でメニューを組む・右でプレビュー） */
	const panel = () => (
		<div
			class={`builder${resizing ? ' resizing' : ''}`}
			ref={builderRef}
			style={{ '--cat-w': `${widths.cat}px`, '--prev-w': `${widths.prev}px` }}
		>
			<section class="catalog">
				<div
					class="splitter splitter-right"
					onPointerDown={(e) => startResize('cat', e as unknown as PointerEvent)}
					onDblClick={resetWidths}
					title="ドラッグで幅を変える（ダブルクリックで元に戻す）"
				/>
				<h3>ドリルを探す</h3>
				<div class="filters">
					<select value={category} onChange={(e) => setCategory((e.target as HTMLSelectElement).value)}>
						<option value="">すべてのカテゴリ</option>
						{categoriesInCatalog.map(([code, label]) => (
							<option value={code}>{label}</option>
						))}
					</select>
					<select value={people} onChange={(e) => setPeople((e.target as HTMLSelectElement).value)} aria-label="人数で絞り込む">
						<option value="">すべての人数</option>
						{peopleFilterOptions.map((n) => (
							<option value={String(n)}>{n}人</option>
						))}
					</select>
					<input
						type="search"
						placeholder="名前やIDで探す"
						value={query}
						onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
					/>
				</div>
				<ul class="catalog-list">
					{filtered.map((d) => (
						<li>
							<button type="button" class="add" onClick={() => addDrill(d)} title="メニューに足す">
								＋
							</button>
							<span class="title">
								{d.title}
								{/* 印（ラリー・ラリーなし）は割らず、名前だけを折り返す。空白は印の外に置き、印の前で折り返せるようにする */}
								{d.rally && (
									<>
										{' '}
										<span class="rally-tag">{d.rally}</span>
									</>
								)}
								{/* 派生形があるドリルは、派生形を選んで足せる */}
								{d.variants.length > 0 && (
									<span class="variant-adds">
										{d.variants.map((v) => (
											<button type="button" class="variant-add" onClick={() => addDrill(d, v.key)} title={`${v.name}で足す`}>
												＋{v.name}
												{v.default && ' •'}
											</button>
										))}
									</span>
								)}
							</span>
							<span class="meta">
								{d.builderDefault ? `${fmtMin(d.builderDefault.min)}×${d.builderDefault.sets}` : ''}
								<a href={d.url} target="_blank" rel="noopener" title="ドリルのページを開く">
									↗
								</a>
							</span>
						</li>
					))}
					{catalog.length > 0 && filtered.length === 0 && <li class="empty">見つかりません</li>}
				</ul>
			</section>

			<section class="menu">
				<div class="menu-head">
					<label class="total">
						練習全体
						<input
							type="number"
							min="0"
							value={work.total ?? ''}
							onInput={(e) => {
								const v = Number((e.target as HTMLInputElement).value);
								setWork((w) => ({ ...w, total: v > 0 ? v : undefined }));
							}}
						/>
						分
					</label>
					<p class="sum">
						合計 <strong>{fmtMin(sum)}</strong>
						{remain !== undefined && (
							<span class={remain < 0 ? 'over' : 'remain'}>
								{remain < 0 ? `（${fmtMin(-remain)} 超過）` : `（残り ${fmtMin(remain)}）`}
							</span>
						)}
					</p>
					{/* このメニューの操作。見る中身は変えないので、小さな灰色の文字にする */}
					<span class="menu-tools">
						<button type="button" class="sub" onClick={() => setRenaming(opened?.name ?? '')}>
							名前を変更
						</button>
						<button type="button" class="sub" onClick={duplicateMenu}>
							複製
						</button>
						<button type="button" class="sub" onClick={deleteMenu}>
							消す
						</button>
					</span>
				</div>

				<ol class="rows" ref={rowsRef}>
					{work.rows.length === 0 && <li class="empty">左のドリルの「＋」で、メニューに足します。</li>}
					{work.rows.map((r, i) => (
						<li
							key={r.uid}
							class={`row kind-${r.kind}${drag?.from === i ? ' dragging' : ''}${dropMark(i)}${
								popUid === r.uid ? ' pop' : ''
							}${leaving.has(r.uid) ? ' leaving' : ''}`}
							style={drag?.from === i ? { transform: `translateY(${drag.dy}px)` } : undefined}
							onAnimationEnd={(e) => {
								if (e.target === e.currentTarget && popUid === r.uid) setPopUid(null);
							}}
						>
							<span
								class="handle"
								title="押さえたまま上下に動かして並べ替え"
								onPointerDown={(e) => startDrag(i, e as unknown as PointerEvent)}
								onPointerMove={(e) => moveDrag(e as unknown as PointerEvent)}
								onPointerUp={endDrag}
								onPointerCancel={endDrag}
							>
								≡
							</span>
							<RowBody row={r} byId={byId} patch={patch} headingMin={headingMinutes.get(r.uid)} />
							<span class="row-actions">
								<button type="button" onClick={() => remove(r.uid)} title="消す">
									×
								</button>
							</span>
						</li>
					))}
				</ol>

				<div class="add-buttons">
					<button type="button" onClick={() => add({ kind: 'heading', text: '' })}>
						＋見出し
					</button>
					<button type="button" onClick={() => add({ kind: 'break', min: 2 })}>
						＋休憩
					</button>
					<button type="button" onClick={() => add({ kind: 'note', text: '' })}>
						＋自由記述
					</button>
				</div>

				<div class="actions">
					<button type="button" class="primary" onClick={() => copy(viewUrl, 'URLをコピーしました')}>
						URLをコピー
					</button>
					<button type="button" onClick={() => copy(menuToText(menu, byId, viewUrl), 'チャット用の文章をコピーしました')}>
						チャット用の文章をコピー
					</button>
					<a class="button" href={viewUrl} target="_blank" rel="noopener">
						プレビュー ↗
					</a>
					{noticeAt('actions')}
				</div>
			</section>

			<section class="preview">
				<div
					class="splitter splitter-left"
					onPointerDown={(e) => startResize('prev', e as unknown as PointerEvent)}
					onDblClick={resetWidths}
					title="ドラッグで幅を変える（ダブルクリックで元に戻す）"
				/>
				<h3>プレビュー（スマホの幅）</h3>
				<iframe ref={previewRef} src={previewUrl} title="メニューのプレビュー" onLoad={restorePreviewScroll} />
			</section>
		</div>
	);

	return (
		<div class="builder-app">
			<div class="menus-head">
				<h2>保存したメニュー</h2>
				<span class="saved-help" tabIndex={0} title={SAVED_NOTE} aria-label={SAVED_NOTE}>
					?
				</span>
			</div>
			{store === 'unavailable' && (
				<p class="menus-warn" title="サイトのデータを残さない設定になっているようです">
					このブラウザでは保存できません。作ったメニューはページを読み込み直すと消えます。
				</p>
			)}
			{store === 'failed' && (
				<p class="menus-warn">保存できませんでした（ブラウザに保存できる量がいっぱいかもしれません）。直した内容はページを読み込み直すと消えます。</p>
			)}
			{list.length === 0 && <p class="menus-lead">メニューを作ると、ここに名前が並びます。直した内容は自動で保存します。</p>}
			{list.length > 0 && (
				<ul class="menus-list">
					{list.map((s) => {
						const info = infos.get(s.id);
						const meta = info ? `${fmtMin(info.minutes)}・${info.drills}本` : '読めません';
						const isOpen = openId === s.id;
						return (
							<li
								key={s.id}
								class={`menu-entry${isOpen ? ' open' : ''}${popEntry === s.id ? ' pop' : ''}${
									leavingEntry === s.id ? ' leaving' : ''
								}`}
								onAnimationEnd={(e) => {
									if (e.target === e.currentTarget && popEntry === s.id) setPopEntry(null);
								}}
							>
								<div
									class="entry-head"
									ref={(el) => {
										if (el) headRefs.current.set(s.id, el);
										else headRefs.current.delete(s.id);
									}}
								>
									{isOpen && renaming !== null ? (
										<form
											class="entry-rename"
											onSubmit={(e) => {
												e.preventDefault();
												finishRename();
											}}
										>
											<input
												type="text"
												value={renaming}
												aria-label="メニュー名"
												ref={focusOnce(true)}
												onInput={(e) => setRenaming((e.target as HTMLInputElement).value)}
												onKeyDown={(e) => e.key === 'Escape' && setRenaming(null)}
											/>
											<button type="submit" class="ok">
												決める
											</button>
											<button type="button" class="sub" onClick={() => setRenaming(null)}>
												やめる
											</button>
										</form>
									) : (
										<button
											type="button"
											class="entry-toggle"
											aria-expanded={isOpen}
											aria-controls={`menu-panel-${s.id}`}
											title={isOpen ? '押すと閉じる' : '押すと開く'}
											onClick={() => toggle(s.id)}
										>
											{/* 開閉の矢印（builder.astro の .entry-caret で線で描く） */}
											<span class="entry-caret" aria-hidden="true" />
											<span class="entry-name">{s.name}</span>
											<span class="entry-meta">{meta}</span>
										</button>
									)}
									{noticeAt(s.id)}
									<button
										type="button"
										class="sub entry-copy"
										title="このメニューの表示のページのURLをコピーする"
										onClick={() => copy(urlOf(s.query), 'リンクをコピーしました', s.id)}
									>
										リンクをコピー
									</button>
								</div>
								{isOpen && (
									<div class="entry-panel" id={`menu-panel-${s.id}`} ref={panelRef}>
										{panel()}
									</div>
								)}
							</li>
						);
					})}
				</ul>
			)}
			<div class="menus-new">
				{creating === null ? (
					<button type="button" class="new-menu" onClick={() => setCreating('')}>
						＋ 新しいメニューを作る
					</button>
				) : (
					<form
						class="new-form"
						onSubmit={(e) => {
							e.preventDefault();
							createMenu();
						}}
					>
						<input
							type="text"
							value={creating}
							aria-label="新しいメニューの名前"
							placeholder="メニュー名（例：ドロップで上がる）"
							ref={focusOnce(false)}
							onInput={(e) => setCreating((e.target as HTMLInputElement).value)}
							onKeyDown={(e) => e.key === 'Escape' && setCreating(null)}
						/>
						<button type="submit" class="ok">
							作る
						</button>
						<button type="button" class="sub" onClick={() => setCreating(null)}>
							やめる
						</button>
					</form>
				)}
				{noticeAt('list')}
			</div>
			<details class="import">
				<summary>メニューのURLを読み込む</summary>
				<p>前に作ったメニューのURLを貼ると、新しいメニューとして一覧に足します。</p>
				<div class="import-row">
					<input
						type="text"
						value={importText}
						placeholder="https://…/pickleball-drills/?v=1&m=…"
						onInput={(e) => setImportText((e.target as HTMLInputElement).value)}
					/>
					<button type="button" onClick={importMenu}>
						読み込む
					</button>
				</div>
			</details>
		</div>
	);
}

function RowBody({
	row,
	byId,
	patch,
	headingMin,
}: {
	row: Row;
	byId: Map<string, CatalogDrill>;
	patch: (uid: number, p: Partial<MenuItem>) => void;
	headingMin?: number;
}) {
	const num = (v: string) => Math.max(0, Number(v) || 0);
	if (row.kind === 'heading')
		return (
			<span class="body">
				<span class="tag">見出し</span>
				<input
					type="text"
					class="grow"
					value={row.text}
					placeholder="例：リセット"
					onInput={(e) => patch(row.uid, { text: (e.target as HTMLInputElement).value })}
				/>
				<span class="min">{headingMin ? fmtMin(headingMin) : ''}</span>
			</span>
		);
	if (row.kind === 'break')
		return (
			<span class="body">
				<span class="tag">休憩</span>
				<input
					type="number"
					min="0"
					value={row.min}
					onInput={(e) => patch(row.uid, { min: num((e.target as HTMLInputElement).value) })}
				/>
				分
			</span>
		);
	if (row.kind === 'note')
		return (
			<span class="body">
				<span class="tag">自由記述</span>
				<input
					type="text"
					class="grow"
					value={row.text}
					placeholder="例：のこりゲーム"
					onInput={(e) => patch(row.uid, { text: (e.target as HTMLInputElement).value })}
				/>
				<input
					type="number"
					min="0"
					value={row.min ?? ''}
					placeholder="任意"
					onInput={(e) => {
						const v = num((e.target as HTMLInputElement).value);
						patch(row.uid, { min: v > 0 ? v : undefined });
					}}
				/>
				分
			</span>
		);
	if (row.kind !== 'drill') return null;
	const d = byId.get(row.id);
	return (
		<span class="body">
			<span class="grow drill-name">{drillName(row, byId)}</span>
			{d && d.variants.length > 0 && (
				<select
					// 指定がないときは、図で描いている派生形（default）を選んでいる扱いにする。default を選んだら URL には書かない
					value={row.variant ?? d.variants.find((v) => v.default)?.key ?? ''}
					onChange={(e) => {
						const key = (e.target as HTMLSelectElement).value;
						patch(row.uid, { variant: d.variants.find((v) => v.key === key)?.default ? undefined : key });
					}}
				>
					{d.variants.map((v) => (
						// デフォルト（図で描いている派生形）は末尾に丸を付けて見分ける
						<option value={v.key}>{v.default ? `${v.name} •` : v.name}</option>
					))}
				</select>
			)}
			<input
				type="number"
				min="0"
				step="0.5"
				value={row.min}
				onInput={(e) => patch(row.uid, { min: num((e.target as HTMLInputElement).value) })}
			/>
			分 ×
			<input
				type="number"
				min="1"
				value={row.sets}
				onInput={(e) => patch(row.uid, { sets: Math.max(1, Math.round(num((e.target as HTMLInputElement).value))) })}
			/>
			<span class="min">{fmtMin(row.min * row.sets)}</span>
		</span>
	);
}
