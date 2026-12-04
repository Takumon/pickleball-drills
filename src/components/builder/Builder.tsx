/**
 * 練習メニューのビルダー（PC向け）。いちばん上に「保存したメニュー」の帯を置き、その下の左でドリルを探して足し、真ん中でメニューを組む。
 * 横幅が広い画面では、右にメニュー表示のページをスマホの幅で並べ、組んでいる内容を少し遅れて映す（プレビュー）。
 * 作業中の内容はいつもブラウザに残す（STORAGE_KEY）。組んだメニューは、名前を付けてブラウザに保存しておける
 * （真ん中の列の「保存」と、上の「保存したメニュー」の帯。src/lib/saved-menus.ts）。どちらもこの端末のこのブラウザの中だけで、
 * ほかの人に渡すときは URL（メニュー表示のページ）を使う。
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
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
	fmtSavedDate,
	newSavedId,
	readSaved,
	sortSaved,
	summarizeMenu,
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
	/** いま開いている保存（そのカードに印を付ける。直しても自動では上書きしない） */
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
			<SavedMenus
				list={savedList}
				openedId={openedId}
				currentQuery={query$}
				canOverwrite={state.rows.length > 0}
				titleOf={(id) => byId.get(id)?.title}
				pop={savedPop}
				onPopEnd={() => setSavedPop(null)}
				leaving={savedLeaving}
				onOpen={openSaved}
				onOverwrite={overwriteSaved}
				onRename={renameSaved}
				onDelete={deleteSaved}
			/>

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
						// メニューが空のとき、ブラウザに読み書きできない環境（「保存したメニュー」の帯に理由を出す）では押せない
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

/**
 * 「保存したメニュー」の帯。ページの見出しのすぐ下、3列の上に、ページの幅いっぱいに置く（2回目からは保存したメニューから
 * 作り始めることが多いので、左上から見て最初に目に入る所に置く。書き手の指摘 2026-12-04）。
 * 1つのメニューを1枚のカードにし、横に並べる。1行に入らない分は畳み、「すべて表示」で折り返して出す（新しい順なので、最近のものが1行目に来る）。
 * カードで押してほしいのは「開く」だけなので、アクセントの色は「開く」に使い、上書き・名前を変える・消すは小さな文字のボタンにする。
 * 開くのは「開く」ボタンだけ（カード全体にしない。開くと今組んでいるメニューが置き換わるので、うっかり押さないようにする）。
 * 上書きと消すは「全部消す」と同じく2回押す。保存が1つもないときは、1行の説明だけにする。
 */
function SavedMenus({
	list,
	openedId,
	currentQuery,
	canOverwrite,
	titleOf,
	pop,
	onPopEnd,
	leaving,
	onOpen,
	onOverwrite,
	onRename,
	onDelete,
}: {
	list: SavedMenu[] | undefined;
	openedId: string | null;
	currentQuery: string;
	canOverwrite: boolean;
	/** ドリルの名前（カードの中身の要約に使う。ドリルの一覧を読み込む前は undefined） */
	titleOf: (id: string) => string | undefined;
	pop: string | null;
	onPopEnd: () => void;
	leaving: string | null;
	onOpen: (s: SavedMenu) => void;
	onOverwrite: (s: SavedMenu) => void;
	onRename: (s: SavedMenu, name: string) => boolean;
	onDelete: (s: SavedMenu) => void;
}) {
	/** もう一度押すと実行する操作（3秒で元に戻る） */
	const [confirm, setConfirm] = useState<{ id: string; what: 'overwrite' | 'delete' } | null>(null);
	const confirmTimer = useRef(0);
	const [renaming, setRenaming] = useState<{ id: string; text: string } | null>(null);
	const renameRef = useRef<HTMLInputElement>(null);
	/** カードの1行の枚数（帯の幅で変わる）。畳んでいる間は1行分だけ出す（下の3列を押し下げすぎないように） */
	const cardsRef = useRef<HTMLUListElement>(null);
	const [cols, setCols] = useState(5);
	const [expanded, setExpanded] = useState(false);
	const hasCards = !!list && list.length > 0;
	useEffect(() => {
		const el = cardsRef.current;
		if (!el) return;
		const measure = () => {
			// 列は auto-fill なので、カードが少なくても1行に入る枚数だけ列がある
			const n = getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length;
			if (n > 0) setCols(n);
		};
		measure();
		const ro = new ResizeObserver(measure);
		ro.observe(el);
		return () => ro.disconnect();
	}, [hasCards]);
	useEffect(() => {
		renameRef.current?.focus();
		renameRef.current?.select();
	}, [renaming?.id]);
	const twice = (s: SavedMenu, what: 'overwrite' | 'delete', run: (s: SavedMenu) => void) => {
		window.clearTimeout(confirmTimer.current);
		if (confirm?.id !== s.id || confirm.what !== what) {
			setConfirm({ id: s.id, what });
			confirmTimer.current = window.setTimeout(() => setConfirm(null), 3000);
			return;
		}
		setConfirm(null);
		run(s);
	};
	const finishRename = (s: SavedMenu) => {
		if (renaming && onRename(s, renaming.text)) setRenaming(null);
	};

	if (list === undefined)
		return (
			<section class="saved saved-none">
				<h2>保存したメニュー</h2>
				<p class="saved-note">このブラウザではメニューを保存できません（サイトのデータを残さない設定になっているようです）。</p>
			</section>
		);
	if (list.length === 0)
		return (
			<section class="saved saved-none">
				<h2>保存したメニュー</h2>
				<p class="saved-note">
					まだありません。メニューを組んで「保存」を押すと、ここから開けます（この端末のこのブラウザにだけ残ります）。
				</p>
			</section>
		);

	const limit = cols;
	const shown = expanded ? list : list.slice(0, limit);
	const hidden = list.length - shown.length;
	return (
		<section class="saved">
			<div class="saved-head">
				<h2>
					保存したメニュー<span class="saved-count">{list.length}件</span>
				</h2>
				<p class="saved-note">
					この端末のこのブラウザにだけ残ります。別の端末とは共有されず、ブラウザのデータを消すとなくなります。
				</p>
			</div>
			<ul class="saved-cards" ref={cardsRef}>
				{shown.map((s) => {
					const m = parseMenu(s.query);
					const sum = m && summarizeMenu(m, titleOf);
					const opened = openedId === s.id;
					const isConfirm = (what: 'overwrite' | 'delete') => confirm?.id === s.id && confirm.what === what;
					return (
						<li
							key={s.id}
							class={`saved-card${opened ? ' opened' : ''}${pop === s.id ? ' pop' : ''}${leaving === s.id ? ' leaving' : ''}`}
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
									<span class="saved-rename-buttons">
										<button type="submit" class="saved-open">
											決める
										</button>
										<button type="button" class="saved-sub" onClick={() => setRenaming(null)}>
											やめる
										</button>
									</span>
								</form>
							) : (
								<>
									<p class="saved-name" title={s.name}>
										{s.name}
									</p>
									{opened && (
										<p class="saved-tag">{currentQuery === s.query ? '開いています' : '開いています・未保存の変更あり'}</p>
									)}
									<p class="saved-meta">
										{[m && fmtMin(totalMinutes(m)), sum && `ドリル${sum.drills}本`, fmtSavedDate(s.savedAt)]
											.filter(Boolean)
											.join('・')}
									</p>
									{sum && sum.names.length > 0 && (
										<p class="saved-drills">
											{sum.names.join('、')}
											{sum.more && '、…'}
										</p>
									)}
									<div class="saved-foot">
										<button type="button" class="saved-open" onClick={() => onOpen(s)}>
											開く
										</button>
										<span class="saved-actions">
											<button
												type="button"
												class={`saved-sub${isConfirm('overwrite') ? ' danger' : ''}`}
												disabled={!canOverwrite}
												title="今組んでいるメニューで置き換える"
												onClick={() => twice(s, 'overwrite', onOverwrite)}
											>
												{isConfirm('overwrite') ? 'もう一度押すと上書き' : '上書き'}
											</button>
											<button type="button" class="saved-sub" onClick={() => setRenaming({ id: s.id, text: s.name })}>
												名前を変える
											</button>
											<button
												type="button"
												class={`saved-sub${isConfirm('delete') ? ' danger' : ''}`}
												onClick={() => twice(s, 'delete', onDelete)}
											>
												{isConfirm('delete') ? 'もう一度押すと消す' : '消す'}
											</button>
										</span>
									</div>
								</>
							)}
						</li>
					);
				})}
			</ul>
			{(hidden > 0 || (expanded && list.length > limit)) && (
				<button type="button" class="saved-more" aria-expanded={expanded} onClick={() => setExpanded((x) => !x)}>
					{expanded ? '畳む' : `すべて表示（あと${hidden}件）`}
				</button>
			)}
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
