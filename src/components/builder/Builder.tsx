/**
 * 練習メニューのビルダー（PC向け）。左でドリルを探して足し、真ん中でメニューを組む（真ん中の列の一番上に「保存したメニュー」）。
 * 横幅が広い画面では、右にメニュー表示のページをスマホの幅で並べ、組んでいる内容を少し遅れて映す（プレビュー）。
 * 作業中の内容はいつもブラウザに残す（STORAGE_KEY）。組んだメニューは、名前を付けてブラウザに保存しておける
 * （真ん中の列の「保存」と、その列の一番上の「保存したメニュー」。src/lib/saved-menus.ts）。どちらもこの端末のこのブラウザの中だけで、
 * ほかの人に渡すときは URL（メニュー表示のページ）を使う。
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
	SAVED_KEY,
	newSavedId,
	readSaved,
	savedInfo,
	sortSaved,
	writeSaved,
	type SavedMenu,
} from '../../lib/saved-menus';

type Row = MenuItem & { uid: number };
interface State {
	theme: string;
	total?: number;
	rows: Row[];
}

const STORAGE_KEY = 'pickleball-drills:builder';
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
/** 保存するときに名前を空にしたとき・テーマがないときの名前 */
const UNTITLED = '無題のメニュー';
/** 行と知らせが消えるのにかける時間（builder.astro の .row.leaving・.notice.leaving の 0.2s と合わせる。図の表示の消え方と同じ） */
const LEAVE_MS = 200;
const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let nextUid = 1;
const withUid = (it: MenuItem): Row => ({ ...it, uid: nextUid++ });
const toMenu = (s: State): Menu => ({
	theme: s.theme,
	total: s.total,
	items: s.rows.map(({ uid: _uid, ...it }) => it as MenuItem),
});
const fromMenu = (m: Menu): State => ({ theme: m.theme ?? '', total: m.total, rows: m.items.map(withUid) });

function loadInitial(): State {
	// URL にメニューがあれば、それを読み込む（メニューの URL の /? を /builder/? に変えて開いたとき）
	const fromUrl = parseMenu(location.search);
	if (fromUrl) {
		// 読み込んだら URL からメニューを外す（そのまま再読み込みすると、編集した内容が URL の内容に戻ってしまうため）
		history.replaceState(null, '', location.pathname);
		return fromMenu(fromUrl);
	}
	try {
		const saved = localStorage.getItem(STORAGE_KEY);
		if (saved) {
			const m = parseMenu(saved);
			if (m) return fromMenu(m);
		}
	} catch {
		/* ブラウザに保存できない環境では、空から始める */
	}
	return { theme: '', rows: [] };
}

export default function Builder({ base }: { base: string }) {
	const [catalog, setCatalog] = useState<CatalogDrill[]>([]);
	const [state, setState] = useState<State>(loadInitial);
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
			try {
				localStorage.setItem(WIDTHS_KEY, JSON.stringify(latest));
			} catch {
				/* 残せなくても続ける */
			}
		};
		el.addEventListener('pointermove', onMove);
		el.addEventListener('pointerup', onUp);
		el.addEventListener('pointercancel', onUp);
	};
	const resetWidths = () => {
		const w = { cat: COL.cat.def, prev: COL.prev.def };
		setWidths(w);
		try {
			localStorage.removeItem(WIDTHS_KEY);
		} catch {
			/* 続ける */
		}
	};
	const [category, setCategory] = useState('');
	/** 人数の絞り込み（'' = すべて。カテゴリの絞り込みと一緒に使う） */
	const [people, setPeople] = useState('');
	const [query, setQuery] = useState('');
	/** 知らせ。key は同じ文を続けて出しても出方を初めから動かすため、leaving は消えかけ（上へ浮いて薄くなる） */
	const [notice, setNotice] = useState<{ msg: string; key: number; leaving: boolean } | null>(null);
	const noticeTimers = useRef<number[]>([]);
	/** 足したばかりで弾ませる行（足したその1行だけ。URL や保存から読み込んだ行は弾ませない） */
	const [popUid, setPopUid] = useState<number | null>(null);
	/** 消している途中の行（上へ浮いて薄くなり、消え終わってから行を詰める） */
	const [leaving, setLeaving] = useState<ReadonlySet<number>>(new Set());
	const [importText, setImportText] = useState('');
	const [confirmClear, setConfirmClear] = useState(false);
	// 並べ替え: 行の「≡」を指やマウスで押さえて上下に動かす（Pointer Events。スマホの指でも動く）
	const listRef = useRef<HTMLOListElement>(null);
	const [drag, setDrag] = useState<{ from: number; dy: number; to: number } | null>(null);
	const dragInfo = useRef<{ from: number; startPageY: number; mids: number[]; clientY: number; raf: number } | null>(null);

	useEffect(() => {
		fetch(`${base}/drills.json`)
			.then((r) => r.json())
			.then(setCatalog);
	}, []);

	const byId = useMemo(() => new Map(catalog.map((d) => [d.id, d])), [catalog]);
	const menu = toMenu(state);
	const query$ = menuToQuery(menu);
	const viewUrl = `${location.origin}${base}/?${query$}`;
	const sum = totalMinutes(menu);

	// プレビュー: 入力のたびに読み込み直すと重いので、手が止まってから少し待って URL を変える。
	// 読み込み直しても、見ていた位置（スクロール）は保つ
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

	// 作業中の内容をブラウザに残す
	useEffect(() => {
		try {
			localStorage.setItem(STORAGE_KEY, `?${query$}`);
		} catch {
			/* 保存できなくても続ける */
		}
	}, [query$]);

	// 知らせ（「コピーしました」など）は、図の「得点」のようにふわっと上がって出て、少し上へ浮いて消える（builder.astro の .notice）
	const flash = (msg: string) => {
		noticeTimers.current.forEach((t) => window.clearTimeout(t));
		setNotice((n) => ({ msg, key: (n?.key ?? 0) + 1, leaving: false }));
		noticeTimers.current = [
			window.setTimeout(() => setNotice((n) => n && { ...n, leaving: true }), 2500),
			window.setTimeout(() => setNotice(null), 2500 + LEAVE_MS),
		];
	};
	const update = (fn: (rows: Row[]) => Row[]) => setState((s) => ({ ...s, rows: fn(s.rows) }));
	const add = (it: MenuItem) => {
		const row = withUid(it);
		setPopUid(row.uid);
		update((rows) => [...rows, row]);
	};
	const patch = (uid: number, p: Partial<MenuItem>) =>
		update((rows) => rows.map((r) => (r.uid === uid ? ({ ...r, ...p } as Row) : r)));
	/** 行を消す。図の表示の消え方と同じく、少し上へ浮きながら薄くなり、消え終わってから行を詰める（視差効果を減らす設定ではすぐ消す） */
	const removeRows = (uids: number[], then?: () => void) => {
		const drop = () => {
			update((rows) => rows.filter((r) => !uids.includes(r.uid)));
			setLeaving((l) => {
				const next = new Set(l);
				uids.forEach((u) => next.delete(u));
				return next;
			});
			then?.();
		};
		if (reduceMotion()) return drop();
		setLeaving((l) => new Set([...l, ...uids]));
		window.setTimeout(drop, LEAVE_MS);
	};
	const remove = (uid: number) => {
		if (!leaving.has(uid)) removeRows([uid]);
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

	const copy = async (text: string, msg: string) => {
		try {
			await navigator.clipboard.writeText(text);
			flash(msg);
		} catch {
			flash('コピーできませんでした');
		}
	};

	const importMenu = () => {
		const t = importText.trim();
		const q = t.includes('?') ? t.slice(t.indexOf('?')) : t;
		const m = parseMenu(q);
		if (!m) return flash('メニューのURLとして読めませんでした');
		setState(fromMenu(m));
		setImportText('');
		setOpenedId(null);
		flash('読み込みました');
	};

	// 名前を付けて保存したメニュー（src/lib/saved-menus.ts）。undefined はブラウザに読み書きできない環境
	const [savedList, setSavedList] = useState<SavedMenu[] | undefined>(readSaved);
	/** 保存ごとのチップの中身と、比べるためのクエリ */
	const savedInfos = useMemo(() => new Map((savedList ?? []).map((s) => [s.id, savedInfo(s)])), [savedList]);
	/** 今組んでいるメニューが、どれかの保存と同じか（同じでなければ、保存していない変更がある） */
	const matchesSaved = (savedList ?? []).some((s) => savedInfos.get(s.id)?.query === query$);
	/** いま開いている保存（そのチップを塗る。直しても自動では上書きしない） */
	const [openedId, setOpenedId] = useState<string | null>(null);
	/** 保存する名前の入力欄（null のときは閉じている） */
	const [saveName, setSaveName] = useState<string | null>(null);
	const saveInputRef = useRef<HTMLInputElement>(null);
	/** 保存・上書きしたばかりで弾ませる行と、消している途中の行 */
	const [savedPop, setSavedPop] = useState<string | null>(null);
	const [savedLeaving, setSavedLeaving] = useState<string | null>(null);
	useEffect(() => {
		// 別のタブで保存・上書き・消したときも、一覧を合わせる
		const onStorage = (e: StorageEvent) => {
			if (e.key === SAVED_KEY || e.key === null) setSavedList(readSaved());
		};
		window.addEventListener('storage', onStorage);
		return () => window.removeEventListener('storage', onStorage);
	}, []);
	useEffect(() => {
		if (saveName === null) return;
		saveInputRef.current?.focus();
		saveInputRef.current?.select();
	}, [saveName === null]);
	/** 一覧を変えて書く。書けなかったら知らせて、一覧は変えない */
	const changeSaved = (fn: (list: SavedMenu[]) => SavedMenu[]): boolean => {
		const next = sortSaved(fn(readSaved() ?? savedList ?? []));
		if (!writeSaved(next)) {
			flash('保存できませんでした（このブラウザでは残せないようです）');
			return false;
		}
		setSavedList(next);
		return true;
	};
	const saveNew = () => {
		if (saveName === null) return;
		const item: SavedMenu = { id: newSavedId(), name: saveName.trim() || UNTITLED, query: query$, savedAt: Date.now() };
		if (!changeSaved((list) => [item, ...list])) return;
		setSaveName(null);
		setOpenedId(item.id);
		setSavedPop(item.id);
		flash('保存しました');
	};
	const openSaved = (s: SavedMenu) => {
		const m = parseMenu(s.query);
		if (!m) return flash('このメニューは読めませんでした');
		setState(fromMenu(m));
		setOpenedId(s.id);
		flash(`「${s.name}」を開きました`);
	};
	const overwriteSaved = (s: SavedMenu) => {
		if (!changeSaved((list) => list.map((x) => (x.id === s.id ? { ...x, query: query$, savedAt: Date.now() } : x)))) return;
		setOpenedId(s.id);
		setSavedPop(s.id);
		flash('上書きしました');
	};
	const renameSaved = (s: SavedMenu, name: string) => {
		const n = name.trim();
		if (!n || n === s.name) return true;
		if (!changeSaved((list) => list.map((x) => (x.id === s.id ? { ...x, name: n } : x)))) return false;
		flash('名前を変えました');
		return true;
	};
	const deleteSaved = (s: SavedMenu) => {
		const drop = () => {
			setSavedLeaving(null);
			if (!changeSaved((list) => list.filter((x) => x.id !== s.id))) return;
			if (openedId === s.id) setOpenedId(null);
			flash('消しました');
		};
		if (reduceMotion()) return drop();
		setSavedLeaving(s.id);
		window.setTimeout(drop, LEAVE_MS);
	};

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
		for (const r of state.rows) {
			if (r.kind === 'heading') {
				current = r.uid;
				headingMinutes.set(r.uid, 0);
			} else if (r.kind === 'break') current = undefined;
			else if (current !== undefined) headingMinutes.set(current, (headingMinutes.get(current) ?? 0) + sectionMinutes(r));
		}
	}

	const remain = state.total ? state.total - sum : undefined;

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
		const rows = [...(listRef.current?.querySelectorAll<HTMLElement>(':scope > li.row') ?? [])];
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
		const others = state.rows.map((_, k) => k).filter((k) => k !== drag.from);
		if (drag.to < others.length) return others[drag.to] === i ? ' drop-before' : '';
		return others[others.length - 1] === i ? ' drop-after' : '';
	};

	return (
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
				<h2>ドリルを探す</h2>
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
				<SavedMenus
					list={savedList}
					infos={savedInfos}
					openedId={openedId}
					currentQuery={query$}
					askBeforeOpen={state.rows.length > 0 && !matchesSaved}
					canOverwrite={state.rows.length > 0}
					pop={savedPop}
					onPopEnd={() => setSavedPop(null)}
					leaving={savedLeaving}
					onOpen={openSaved}
					onOverwrite={overwriteSaved}
					onRename={renameSaved}
					onDelete={deleteSaved}
				/>

				<div class="menu-head">
					<label>
						テーマ
						<input
							type="text"
							value={state.theme}
							placeholder="（任意）"
							onInput={(e) => setState((s) => ({ ...s, theme: (e.target as HTMLInputElement).value }))}
						/>
					</label>
					<label class="total">
						練習全体
						<input
							type="number"
							min="0"
							value={state.total ?? ''}
							onInput={(e) => {
								const v = Number((e.target as HTMLInputElement).value);
								setState((s) => ({ ...s, total: v > 0 ? v : undefined }));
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
				</div>

				<ol class="rows" ref={listRef}>
					{state.rows.length === 0 && <li class="empty">左のドリルの「＋」で、メニューに足します。</li>}
					{state.rows.map((r, i) => (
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
					<button
						type="button"
						// メニューが空のとき、ブラウザに読み書きできない環境（「保存したメニュー」の見出しの横に理由を出す）では押せない
						disabled={state.rows.length === 0 || savedList === undefined}
						aria-expanded={saveName !== null}
						onClick={() => setSaveName((n) => (n === null ? state.theme.trim() || UNTITLED : null))}
					>
						保存
					</button>
					<button
						type="button"
						class={confirmClear ? 'danger' : ''}
						onClick={() => {
							if (!confirmClear) {
								setConfirmClear(true);
								window.setTimeout(() => setConfirmClear(false), 3000);
								return;
							}
							setConfirmClear(false);
							removeRows(
								state.rows.map((r) => r.uid),
								() => {
									setState({ theme: '', rows: [] });
									setOpenedId(null);
									flash('消しました');
								},
							);
						}}
					>
						{confirmClear ? 'もう一度押すと全部消す' : '全部消す'}
					</button>
					{notice && (
						<span key={notice.key} class={`notice${notice.leaving ? ' leaving' : ''}`} role="status">
							{notice.msg}
						</span>
					)}
				</div>

				{saveName !== null && (
					<form
						class="save-form"
						onSubmit={(e) => {
							e.preventDefault();
							saveNew();
						}}
					>
						<label>
							名前
							<input
								ref={saveInputRef}
								type="text"
								value={saveName}
								onInput={(e) => setSaveName((e.target as HTMLInputElement).value)}
								onKeyDown={(e) => e.key === 'Escape' && setSaveName(null)}
							/>
						</label>
						<button type="submit">保存する</button>
						<button type="button" onClick={() => setSaveName(null)}>
							やめる
						</button>
					</form>
				)}

				<details class="import">
					<summary>メニューのURLを読み込む</summary>
					<p>前に作ったメニューのURLを貼ると、その内容を読み込んで直せます（今の内容は置き換わります）。</p>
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
			</section>

			<section class="preview">
				<div
					class="splitter splitter-left"
					onPointerDown={(e) => startResize('prev', e as unknown as PointerEvent)}
					onDblClick={resetWidths}
					title="ドラッグで幅を変える（ダブルクリックで元に戻す）"
				/>
				<h2>プレビュー（スマホの幅）</h2>
				<iframe ref={previewRef} src={previewUrl} title="メニューのプレビュー" onLoad={restorePreviewScroll} />
			</section>
		</div>
	);
}

/** 保存の残り方の説明（見出しの横の「?」に出す） */
const SAVED_NOTE = 'この端末のこのブラウザにだけ残ります。ほかの端末とは共有されず、ブラウザのデータを消すとなくなります。';

/**
 * 「保存したメニュー」。真ん中の列（メニューを組む列）の一番上、「テーマ」の行の上に置く（書き手の指摘 2026-12-04:
 * 「ドリルを探す」の右の、メニューを組む所の上に。名前と合計の分数とドリルの本数だけを、小さく、でも目立つように）。
 * 1つの保存を1つのチップ（名前と「25分・3本」）にして横に並べ、列の幅で折り返す。2行を超える分は畳み、「すべて表示（あと○件）」で出す。
 * チップは押すとメニューの中身が変わる選択なので、縁と名前にアクセントの色を使う（docs/principles.md）。開いている保存のチップは塗り、
 * 直して保存していないときは名前の後ろに「*」を付ける。
 * 開くと今のメニューが置き換わるので、今のメニューに行があって、どの保存とも同じでない（保存していない変更がある）ときは、2回押して開く（3秒で戻る）。
 * 上書き・名前を変える・消すは、見出しの横の「編集」を押したときだけ出す。編集の間はチップを1行に1つずつ並べ、右に小さな文字のボタンを出す。
 * 上書きと消すは「全部消す」と同じく2回押す。
 */
function SavedMenus({
	list,
	infos,
	openedId,
	currentQuery,
	askBeforeOpen,
	canOverwrite,
	pop,
	onPopEnd,
	leaving,
	onOpen,
	onOverwrite,
	onRename,
	onDelete,
}: {
	list: SavedMenu[] | undefined;
	/** 保存ごとの合計の分数・ドリルの本数・比べるためのクエリ（読めない保存は undefined） */
	infos: Map<string, ReturnType<typeof savedInfo>>;
	openedId: string | null;
	currentQuery: string;
	/** 開く前に2回押してもらうか（今のメニューに、保存していない変更があるとき） */
	askBeforeOpen: boolean;
	canOverwrite: boolean;
	pop: string | null;
	onPopEnd: () => void;
	leaving: string | null;
	onOpen: (s: SavedMenu) => void;
	onOverwrite: (s: SavedMenu) => void;
	onRename: (s: SavedMenu, name: string) => boolean;
	onDelete: (s: SavedMenu) => void;
}) {
	/** もう一度押すと実行する操作（3秒で元に戻る） */
	const [confirm, setConfirm] = useState<{ id: string; what: 'open' | 'overwrite' | 'delete' } | null>(null);
	const confirmTimer = useRef(0);
	const [editing, setEditing] = useState(false);
	const [renaming, setRenaming] = useState<{ id: string; text: string } | null>(null);
	const renameRef = useRef<HTMLInputElement>(null);
	const [expanded, setExpanded] = useState(false);
	/**
	 * 畳んでいる間に出すチップの数。チップを全部並べて測り、2行を超えたら、「すべて表示」と一緒に2行目までに入る数にする。
	 * 列の幅・名前・印が変わったら測り直す（key が変わると数を捨てて、全部並べて測る）。
	 */
	const chipsRef = useRef<HTMLUListElement>(null);
	const [width, setWidth] = useState(0);
	const [fit, setFit] = useState<{ key: string; n: number } | null>(null);
	const isDirty = (s: SavedMenu) => openedId === s.id && infos.get(s.id)?.query !== currentQuery;
	const fitKey = `${width}|${(list ?? []).map((s) => `${s.id}:${s.name}:${isDirty(s) ? 1 : 0}`).join('|')}|${openedId}`;
	const hasChips = !!list && list.length > 0;
	useEffect(() => {
		const el = chipsRef.current;
		if (!el) return;
		const ro = new ResizeObserver(() => setWidth(Math.round(el.clientWidth)));
		ro.observe(el);
		return () => ro.disconnect();
	}, [hasChips]);
	useLayoutEffect(() => {
		if (editing || expanded) return;
		const ul = chipsRef.current;
		if (!ul) return;
		const items = [...ul.children] as HTMLElement[];
		// 同じ行の項目は上端がそろう（.saved-chips は align-items: flex-start）
		const tops = [...new Set(items.map((el) => el.offsetTop))].sort((a, b) => a - b);
		if (tops.length <= 2) return;
		const cur = fit?.key === fitKey ? fit.n : null;
		if (cur === null) {
			const n = items.filter((el) => el.dataset.chip !== undefined && el.offsetTop <= tops[1]).length;
			setFit({ key: fitKey, n: Math.max(1, n - 1) });
		} else if (cur > 1) setFit({ key: fitKey, n: cur - 1 });
	});
	useEffect(() => {
		renameRef.current?.focus();
		renameRef.current?.select();
	}, [renaming?.id]);
	useEffect(() => {
		if (!hasChips) setEditing(false);
	}, [hasChips]);
	const twice = (s: SavedMenu, what: 'open' | 'overwrite' | 'delete', run: (s: SavedMenu) => void) => {
		window.clearTimeout(confirmTimer.current);
		if (confirm?.id !== s.id || confirm.what !== what) {
			setConfirm({ id: s.id, what });
			confirmTimer.current = window.setTimeout(() => setConfirm(null), 3000);
			return;
		}
		setConfirm(null);
		run(s);
	};
	const open = (s: SavedMenu) => {
		if (askBeforeOpen) return twice(s, 'open', onOpen);
		window.clearTimeout(confirmTimer.current);
		setConfirm(null);
		onOpen(s);
	};
	const finishRename = (s: SavedMenu) => {
		if (renaming && onRename(s, renaming.text)) setRenaming(null);
	};
	const isConfirm = (s: SavedMenu, what: 'open' | 'overwrite' | 'delete') => confirm?.id === s.id && confirm.what === what;

	const head = (
		<div class="saved-head">
			<h2>保存したメニュー</h2>
			<span class="saved-help" tabIndex={0} title={SAVED_NOTE} aria-label={SAVED_NOTE}>
				?
			</span>
			{hasChips && (
				<button
					type="button"
					class="saved-edit"
					aria-pressed={editing}
					onClick={() => {
						setEditing((x) => !x);
						setRenaming(null);
					}}
				>
					{editing ? '完了' : '編集'}
				</button>
			)}
			{list === undefined && (
				<span class="saved-empty" title="サイトのデータを残さない設定になっているようです">
					このブラウザでは保存できません
				</span>
			)}
			{list && list.length === 0 && <span class="saved-empty">まだありません</span>}
		</div>
	);
	if (!list || list.length === 0) return <section class="saved saved-none">{head}</section>;

	const limit = editing || expanded ? null : fit?.key === fitKey ? fit.n : null;
	const shown = limit === null ? list : list.slice(0, limit);
	const hidden = list.length - shown.length;
	return (
		<section class="saved">
			{head}
			<ul class={`saved-chips${editing ? ' editing' : ''}`} ref={chipsRef}>
				{shown.map((s) => {
					const info = infos.get(s.id);
					const meta = info ? `${fmtMin(info.minutes)}・${info.drills}本` : '読めません';
					const opened = openedId === s.id;
					const dirty = isDirty(s);
					return (
						<li
							key={s.id}
							data-chip=""
							class={`saved-item${pop === s.id ? ' pop' : ''}${leaving === s.id ? ' leaving' : ''}`}
							onAnimationEnd={(e) => {
								if (e.target === e.currentTarget && pop === s.id) onPopEnd();
							}}
						>
							{renaming?.id === s.id ? (
								<form
									class="saved-rename"
									onSubmit={(e) => {
										e.preventDefault();
										finishRename(s);
									}}
								>
									<input
										ref={renameRef}
										type="text"
										value={renaming.text}
										aria-label="新しい名前"
										onInput={(e) => setRenaming({ id: s.id, text: (e.target as HTMLInputElement).value })}
										onKeyDown={(e) => e.key === 'Escape' && setRenaming(null)}
									/>
									<button type="submit" class="saved-ok">
										決める
									</button>
									<button type="button" class="saved-sub" onClick={() => setRenaming(null)}>
										やめる
									</button>
								</form>
							) : (
								<>
									<button
										type="button"
										class={`saved-chip${opened ? ' opened' : ''}${isConfirm(s, 'open') ? ' confirm' : ''}`}
										aria-current={opened ? 'true' : undefined}
										title={`${s.name}（${meta}）${opened ? (dirty ? '：開いています・保存していない変更あり' : '：開いています') : ''}`}
										onClick={() => open(s)}
									>
										<span class="saved-name">{s.name}</span>
										{dirty && (
											<span class="saved-dirty" aria-label="保存していない変更あり">
												*
											</span>
										)}
										<span class="saved-meta">{meta}</span>
									</button>
									{isConfirm(s, 'open') && (
										<span class="saved-confirm" role="status">
											もう一度押すと開く
										</span>
									)}
									{editing && (
										<span class="saved-actions">
											<button
												type="button"
												class={`saved-sub${isConfirm(s, 'overwrite') ? ' danger' : ''}`}
												disabled={!canOverwrite}
												title="今組んでいるメニューで置き換える"
												onClick={() => twice(s, 'overwrite', onOverwrite)}
											>
												{isConfirm(s, 'overwrite') ? 'もう一度押すと上書き' : '上書き'}
											</button>
											<button
												type="button"
												class="saved-sub"
												title="名前を変える"
												onClick={() => setRenaming({ id: s.id, text: s.name })}
											>
												名前
											</button>
											<button
												type="button"
												class={`saved-sub${isConfirm(s, 'delete') ? ' danger' : ''}`}
												onClick={() => twice(s, 'delete', onDelete)}
											>
												{isConfirm(s, 'delete') ? 'もう一度押すと消す' : '消す'}
											</button>
										</span>
									)}
								</>
							)}
						</li>
					);
				})}
				{!editing && (hidden > 0 || expanded) && (
					<li class="saved-more-item">
						<button type="button" class="saved-more" aria-expanded={expanded} onClick={() => setExpanded((x) => !x)}>
							{expanded ? '畳む' : `すべて表示（あと${hidden}件）`}
						</button>
					</li>
				)}
			</ul>
		</section>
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
