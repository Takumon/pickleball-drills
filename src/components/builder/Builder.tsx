/**
 * 練習メニューのビルダー（PC向け）。左でドリルを探して足し、真ん中でメニューを組む。
 * 横幅が広い画面では、右にメニュー表示のページをスマホの幅で並べ、組んでいる内容を少し遅れて映す（プレビュー）。
 * 保存の機能は持たず、URL（メニュー表示のページ）が保存の代わり。作業中の内容だけはブラウザに残す。
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
	drillName,
	fmtMin,
	itemMinutes,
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
import { comboOf, comboUrlKey } from '../../lib/variants';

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

	/**
	 * ドリルを足す。派生形を指定したときは、それを選んだ状態で足す（図で描いている組み合わせなら指定しないのと同じ）。
	 * 指定はメインの軸のキーだけでもよい（ほかの軸は default。src/lib/variants.ts の parseCombo）
	 */
	const addDrill = (d: CatalogDrill, variantKey?: string) =>
		add({
			kind: 'drill',
			id: d.id,
			variant: comboUrlKey(comboOf(d.axes, variantKey)),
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
		flash('読み込みました');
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

	// 見出しごとの合計（見出しの行に出す）
	const headingMinutes = new Map<number, number>();
	{
		let current: number | undefined;
		for (const r of state.rows) {
			if (r.kind === 'heading') {
				current = r.uid;
				headingMinutes.set(r.uid, 0);
			} else if (current !== undefined) headingMinutes.set(current, (headingMinutes.get(current) ?? 0) + itemMinutes(r));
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
								{/* 派生形があるドリルは、メインの軸の選択肢を選んで足せる（ほかの軸は、足したあとの行で選ぶ） */}
								{d.axes.length > 0 && (
									<span class="variant-adds">
										{d.axes[0].options.map((v) => (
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
			{/*
			 * 派生形は軸ごとに選ぶ（メインの軸が先）。指定がないときは、図で描いている組み合わせ（軸ごとの default）を選んでいる扱いにする。
			 * 全部の軸で default を選んだら URL には書かない（comboUrlKey）
			 */}
			{d &&
				d.axes.map((a, i) => {
					const combo = comboOf(d.axes, row.variant);
					return (
						<select
							title={a.label}
							aria-label={a.label ?? '派生形'}
							value={combo[i].key}
							onChange={(e) => {
								const key = (e.target as HTMLSelectElement).value;
								const next = combo.map((o, j) => (j === i ? a.options.find((x) => x.key === key) ?? o : o));
								patch(row.uid, { variant: comboUrlKey(next) });
							}}
						>
							{a.options.map((v) => (
								// デフォルト（図で描いている選択肢）は末尾に丸を付けて見分ける
								<option value={v.key}>{v.default ? `${v.name} •` : v.name}</option>
							))}
						</select>
					);
				})}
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
