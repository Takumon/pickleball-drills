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
 * - 左の「ドリルを探す」では、足す前にどんな練習かを思い出せるようにする（サイトの利用者の声「メニューに足す前にプレビューを見たい」から。
 *   書き手が選んだ形 2026-12-04:「メニューに足すのに2アクションになっちゃう」「一覧の状態で情報量を増やす方向も」）。
 *   各行の名前の下にドリルの説明を1行（長ければ「…」）、名前の横に人数とラリーの印を出す。名前の所にマウスを乗せて少し待つか、
 *   名前にフォーカスすると、一覧のすぐ右に中身のカード（共有の画像・説明・練習の目的・やり方の最初の3つまで・人数など）を出す（DrillPeek）。
 *   「＋」は1回押せば足せる（カードは一覧の外に出し、「＋」や派生形のボタンには重ねない）。名前を押すと、ドリルのページを別のタブで開く。
 */
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "preact/hooks";
import {
  AIM_HOWS,
  aimLabel,
  cleanAim,
  drillName,
  fmtMin,
  isStandalone,
  sectionMinutes,
  menuToText,
  parseMenu,
  totalMinutes,
  type AimHow,
  type CatalogDrill,
  type CatalogPeek,
  type Menu,
  type MenuItem,
} from "../../lib/menu";
import { categories } from "../../config/categories";
import { ogDiagramTile, ogLayout } from "../../config/og";
import {
  peopleFilterOptions,
  peopleLabel,
  fitsPeople,
} from "../../lib/drill-people";
import {
  ACTIVE_KEY,
  LEGACY_WORK_KEY,
  SAVED_KEY,
  cleanName,
  copyName,
  findSame,
  menuQuery,
  menuTheme,
  newSavedId,
  readableQuery,
  readKey,
  readSaved,
  savedInfo,
  tidyMin,
  tidySets,
  writeKey,
  writeSaved,
  type SavedMenu,
} from "../../lib/saved-menus";

type Row = MenuItem & { uid: number };
/** 開いているメニューの中身（行には並べ替えのための uid を付ける） */
interface Work {
  total?: number;
  /** 今回のねらい（任意。なぜ・目標・3つ目。メニューの欄の上の「今回のねらい」で書く。AimEditor） */
  aim?: string[];
  aimHow?: Menu["aimHow"];
  rows: Row[];
}

/** 3列の幅（左の「ドリルを探す」と右のプレビュー）。境目をドラッグして変え、ブラウザに残す */
const WIDTHS_KEY = "pickleball-drills:builder-widths";
const COL = {
  cat: { min: 240, def: 380 },
  prev: { min: 320, def: 400 },
  menuMin: 360,
  gap: 20,
} as const;
type Widths = { cat: number; prev: number };
const loadWidths = (): Widths => {
  try {
    const w = JSON.parse(localStorage.getItem(WIDTHS_KEY) ?? "null");
    if (w && typeof w.cat === "number" && typeof w.prev === "number") return w;
  } catch {
    /* 読めなければ既定の幅 */
  }
  return { cat: COL.cat.def, prev: COL.prev.def };
};
/**
 * 残した幅が今の 3列の幅に収まらない（広い窓で広げて、狭い窓で開いた）ときに、真ん中の列の最小の幅が残るよう、左と右を縮めた幅。
 * 左と右はそれぞれの最小の幅を超えている分の割合で縮める。残した幅は書き換えず、窓を広げれば元の幅に戻る
 * （左の列が広すぎると、ドリルの中身のカード（DrillPeek）を出す場所が一覧の右に残らず、一覧と「＋」に重なるため）
 */
const fitWidths = (w: Widths, total: number): Widths => {
  const room = total - COL.menuMin - COL.gap * 2;
  const over = w.cat + w.prev - room;
  if (!total || over <= 0) return w;
  const extraCat = Math.max(0, w.cat - COL.cat.min);
  const extraPrev = Math.max(0, w.prev - COL.prev.min);
  const k =
    extraCat + extraPrev > 0 ? Math.min(1, over / (extraCat + extraPrev)) : 0;
  return {
    cat: Math.round(w.cat - extraCat * k),
    prev: Math.round(w.prev - extraPrev * k),
  };
};
/** 行と知らせが消えるのにかける時間（builder.astro の .row.leaving・.notice.leaving の 0.2s と合わせる。図の表示の消え方と同じ） */
const LEAVE_MS = 200;
/** 3列が開く・閉じるのにかける時間（練習メニューの行の開閉の 300ms に近づけ、閉じるほうは少し短く） */
const OPEN_MS = 300;
const CLOSE_MS = 200;
const reduceMotion = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;
let nextUid = 1;
const withUid = (it: MenuItem): Row => ({ ...it, uid: nextUid++ });
const toItems = (rows: Row[]) =>
  rows.map(({ uid: _uid, ...it }) => it as MenuItem);
/** 保存したクエリから、開いて直す中身を作る（読めなければ空） */
const workFromQuery = (query: string): Work => {
  const m = parseMenu(query);
  return m
    ? {
        total: m.total,
        aim: m.aim,
        aimHow: m.aimHow,
        rows: m.items.map(withUid),
      }
    : { rows: [] };
};
const newMenu = (
  name: string,
  m: Omit<Menu, "theme">,
  time = Date.now(),
): SavedMenu => ({
  id: newSavedId(),
  name,
  query: menuQuery(name, m),
  createdAt: time,
  updatedAt: time,
});

/** ブラウザに残せるか。unavailable: 初めから読み書きできない、failed: 書こうとして書けなかった（容量の上限など） */
type Store = "ok" | "unavailable" | "failed";

/** 最後に開いたメニューを残す（同じ値なら書かない） */
const setActive = (id: string | null) => {
  if (readKey(ACTIVE_KEY) !== id) writeKey(ACTIVE_KEY, id);
};

/**
 * ページを開いたときの一覧と、開いた状態で始めるメニュー。
 * 1. 前の作りで残していた作業中のメニュー（LEGACY_WORK_KEY）に行があれば、一覧の最後に足す（名前はテーマ、なければ「無題のメニュー」）。
 *    前のキーは一覧を書けてから消す（書けなかったときに消すと、作業中のメニューがなくなるため）。一覧の書き込みが失敗したら、次に書けたときに消す（legacyPending）。
 * 2. URL にメニューがあれば（メニューの URL の /? を /builder/? に変えて開いたとき）、新しいメニューとして一覧の最後に足して開く。
 * 3. なければ、最後に開いたメニュー（ACTIVE_KEY）を開く。それもなく、1で足したメニューがあれば、それを開く。
 * 1と2で、題も含めて同じ中身のメニューがもう一覧にあれば、足さずにそのメニューを使う（same。何度読み込んでも同じメニューが増えないように）。
 */
function loadInitial(): {
  list: SavedMenu[];
  store: Store;
  openId: string | null;
  work: Work;
  legacyPending: boolean;
  same: string | null;
} {
  const read = readSaved();
  let store: Store = read ? "ok" : "unavailable";
  let list = read?.list ?? [];
  let changed = read?.changed ?? false;
  let openId: string | null = null;
  let legacyAdded = false;
  let same: string | null = null;
  const now = Date.now();
  if (read) {
    const legacy = readKey(LEGACY_WORK_KEY);
    if (legacy !== null) {
      const m = parseMenu(legacy);
      if (m && m.items.length > 0) {
        const item = newMenu(cleanName(m.theme ?? ""), m, now);
        const dup = findSame(list, item.query);
        if (dup) openId = dup.id;
        else {
          list = [...list, item];
          changed = true;
          legacyAdded = true;
          openId = item.id;
        }
      }
      // 一覧に足さないとき（空、読めない、同じものがもうある）は、すぐ消す
      if (!legacyAdded) writeKey(LEGACY_WORK_KEY, null);
    }
  }
  const fromUrl = parseMenu(location.search);
  if (fromUrl) {
    // 読み込んだら URL からメニューを外す（そのまま再読み込みすると、同じメニューがもう1つ増えるため）
    history.replaceState(null, "", location.pathname);
    const item = newMenu(cleanName(fromUrl.theme ?? ""), fromUrl, now + 1);
    const dup = findSame(list, item.query);
    if (dup) {
      openId = dup.id;
      same = dup.id;
    } else {
      list = [...list, item];
      changed = true;
      openId = item.id;
    }
  } else {
    const active = readKey(ACTIVE_KEY);
    if (active && list.some((s) => s.id === active)) openId = active;
  }
  let legacyPending = false;
  if (changed && read) {
    if (writeSaved(list)) {
      if (legacyAdded) writeKey(LEGACY_WORK_KEY, null);
    } else {
      store = "failed";
      legacyPending = legacyAdded;
    }
  }
  const open = list.find((s) => s.id === openId);
  if (open && store !== "unavailable") setActive(open.id);
  return {
    list,
    store,
    openId: open?.id ?? null,
    work: open ? workFromQuery(open.query) : { rows: [] },
    legacyPending,
    same,
  };
}

/** 入力欄が出たときに1回だけ、そこへ入力できるようにする（select なら中の文字を選ぶ） */
const focusOnce = (select: boolean) => (el: HTMLInputElement | null) => {
  if (!el || el.dataset.focused) return;
  el.dataset.focused = "1";
  el.focus();
  if (select) el.select();
};

/**
 * 中身のカードを出すまでに待つ時間（名前の上を通り過ぎただけでは出さない）。出ているときに別の名前へ移ったら、短く待って切り替える
 * （名前からカードへ斜めにマウスを動かす途中で、ほかの行を横切っただけでは切り替えない長さ）。
 * 名前から離れてから消すまでの猶予（その間にカードの上へ移れば消さない）
 */
const PEEK_DELAY = 300;
const PEEK_SWITCH = 200;
const PEEK_GRACE = 250;
/** 一覧の名前の行（anchor）が、一覧の中で画面に見えているか */
const rowInView = (anchor: HTMLElement) => {
  const r = anchor.getBoundingClientRect();
  const box = anchor.closest(".catalog-list")?.getBoundingClientRect();
  return (
    r.bottom > Math.max(0, box?.top ?? 0) &&
    r.top < Math.min(window.innerHeight, box?.bottom ?? Infinity)
  );
};
/** 共有の画像の大きさ（src/config/og.ts） */
const OG_W = ogLayout.width;
const OG_H = ogLayout.height;
/**
 * 共有の画像の中の、右の図の枠（タイル）の位置と大きさ。カードにはこの枠だけを切り抜いて見せる
 * （左の題名と文は、カードの下の説明と重なるため）。共有の画像の CSS（src/pages/og/[id].astro）と同じ数から出す（src/config/og.ts）。
 * カードの枠の角も同じ丸みにして、枠の外の色を見せない
 */
const OG_TILE = ogDiagramTile;
/** カードの図の高さの上限（図の枠は縦長なので、カードの幅いっぱいにすると、カードの下の説明が画面に収まらなくなるため） */
const PEEK_IMG_MAX_H = 280;
const pct = (n: number) => `${+(n * 100).toFixed(3)}%`;
/** 図の枠の形（読み込む前から同じ形で取っておく）と、枠の位置に合わせて画像を置く位置（枠に対する割合） */
const PEEK_IMG_BOX = {
  aspectRatio: `${OG_TILE.w} / ${OG_TILE.h}`,
  // 高さが上限を超えないように、幅は切り捨てる
  width: `min(100%, ${Math.floor((PEEK_IMG_MAX_H * OG_TILE.w) / OG_TILE.h)}px)`,
  borderRadius: `${pct(OG_TILE.r / OG_TILE.w)} / ${pct(OG_TILE.r / OG_TILE.h)}`,
};
/** 図の枠を真ん中に置くときの左の余白。半端な位置（517.5px など）でぼやけないように、1px 単位に切り捨てる（round() を使えないブラウザでは builder.astro の margin: auto のまま） */
const PEEK_IMG_LEFT = `max(0px, round(down, (100% - ${PEEK_IMG_BOX.width}) / 2, 1px))`;
const PEEK_IMG_POS = {
  width: pct(OG_W / OG_TILE.w),
  height: pct(OG_H / OG_TILE.h),
  left: pct(-OG_TILE.x / OG_TILE.w),
  top: pct(-OG_TILE.y / OG_TILE.h),
};

/** 行の右端の操作のボタンに付ける印（線で描く。ドリル一覧の切り替えのアイコンと同じ太さ。16×16 の中に描く） */
const ICON_LINK =
  "M6.7 9.3a3.3 3.3 0 0 0 5 .4l2-2a3.3 3.3 0 0 0-4.7-4.7L7.9 4.1 M9.3 6.7a3.3 3.3 0 0 0-5-.4l-2 2a3.3 3.3 0 0 0 4.7 4.7l1.1-1.1";
const ICON_PENCIL = "M10.5 2.5l3 3L6 13l-3.5.5L3 10z M9 4l3 3";
const ICON_DUPLICATE =
  "M6.5 5.5h6a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-6a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1z M10.5 3.5v-.5a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h.5";
const ICON_TRASH =
  "M2.5 4.5h11 M6.5 4.5v-2h3v2 M4 4.5l.6 8.6a1 1 0 0 0 1 .9h4.8a1 1 0 0 0 1-.9l.6-8.6 M6.8 7.2v4 M9.2 7.2v4";
const ToolIcon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
    <path
      d={d}
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  </svg>
);

/** 保存の残り方の説明（見出しの横の「?」を押すと、見出しの下に出す） */
const SAVED_NOTE =
  "この端末のこのブラウザにだけ残ります。ほかの端末とは共有されず、ブラウザのデータを消すとなくなります。";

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
  const workRef = useRef(work);
  workRef.current = work;
  /** 前の作業中のメニューを一覧に移したが、一覧を書けずに前のキーを残しているとき（次に書けたら消す） */
  const legacyPending = useRef(initial.legacyPending);
  /**
   * 描いたあとにフォーカスを移す先（CSS のセレクター）。名前の変更を決めた・やめたあと、メニューを作った・消したあとに、
   * フォーカスがページの先頭（body）へ飛ばないようにする
   */
  const focusNext = useRef<string | null>(null);
  // useLayoutEffect にする（useEffect は前に描いたときの分が次に描く直前に動き、まだ古い画面で探してしまうことがあるため）
  useLayoutEffect(() => {
    if (!focusNext.current) return;
    const el = document.querySelector<HTMLElement>(focusNext.current);
    focusNext.current = null;
    el?.focus();
  });
  const focusEntry = (id: string) => {
    focusNext.current = `.builder-app [data-entry="${id}"]`;
  };
  /** 見出しの横の「?」の説明を出しているか */
  const [helpOpen, setHelpOpen] = useState(false);

  // 列の幅: 境目（.splitter）を押さえて左右に動かす。真ん中の列は残りの幅で、狭くなりすぎないようにする
  const [widths, setWidths] = useState<Widths>(loadWidths);
  const [resizing, setResizing] = useState(false);
  const builderRef = useRef<HTMLDivElement>(null);
  /** 3列の幅（窓の大きさが変わったら測り直す）。残した幅が収まらないときは、収まるように縮めて出す（fitWidths） */
  const [boxW, setBoxW] = useState(0);
  const shownWidths = fitWidths(widths, boxW);
  const startResize = (side: "cat" | "prev", e: PointerEvent) => {
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* 続ける */
    }
    const startX = e.clientX;
    // 縮めて出しているときは、見えている幅から動かす（残した幅から動かすと、押さえた所から境目が跳ぶため）
    const start = { ...shownWidths };
    const total =
      builderRef.current?.getBoundingClientRect().width ?? window.innerWidth;
    setResizing(true);
    let latest = start;
    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const other = side === "cat" ? start.prev : start.cat;
      const max = total - other - COL.menuMin - COL.gap * 2;
      const v = side === "cat" ? start.cat + dx : start.prev - dx;
      const w = Math.round(Math.max(COL[side].min, Math.min(max, v)));
      latest = { ...start, [side]: w };
      setWidths(latest);
    };
    const onUp = () => {
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      setResizing(false);
      writeKey(WIDTHS_KEY, JSON.stringify(latest));
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
  };
  const resetWidths = () => {
    setWidths({ cat: COL.cat.def, prev: COL.prev.def });
    writeKey(WIDTHS_KEY, null);
  };

  const [catalog, setCatalog] = useState<CatalogDrill[]>([]);
  const [category, setCategory] = useState("");
  /** 人数の絞り込み（'' = すべて。カテゴリの絞り込みと一緒に使う） */
  const [people, setPeople] = useState("");
  const [query, setQuery] = useState("");
  /**
   * 知らせ（「コピーしました」など）。where は出す場所（'actions' = 真ん中の列のボタンの並び、'list' = 一覧の下、それ以外 = そのメニューの行）。
   * key は同じ文を続けて出しても出方を初めから動かすため、leaving は消えかけ（上へ浮いて薄くなる）
   */
  const [notice, setNotice] = useState<{
    msg: string;
    where: string;
    key: number;
    leaving: boolean;
  } | null>(null);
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
  /** renaming と同じ値（すぐ読めるように。Esc でやめたあとに入力欄のフォーカスが外れても、決めないようにする） */
  const renameRef = useRef<string | null>(null);
  renameRef.current = renaming;
  const [importText, setImportText] = useState("");
  // 並べ替え: 行の「≡」を指やマウスで押さえて上下に動かす（Pointer Events。スマホの指でも動く）
  const rowsRef = useRef<HTMLOListElement>(null);
  const [drag, setDrag] = useState<{
    from: number;
    dy: number;
    to: number;
  } | null>(null);
  const dragInfo = useRef<{
    from: number;
    startPageY: number;
    mids: number[];
    clientY: number;
    raf: number;
  } | null>(null);

  /**
   * ドリルの説明・やり方など、足す前に中身を思い出すためのもの（/builder-catalog.json。ビルダーしか読まない）。
   * 並びや名前はメニュー表示（右のプレビュー）と同じ /drills.json を読む（ブラウザに残った分を使い回せる）
   */
  const [peeks, setPeeks] = useState<Record<string, CatalogPeek>>({});
  useEffect(() => {
    fetch(`${base}/drills.json`)
      .then((r) => r.json())
      .then(setCatalog);
    fetch(`${base}/builder-catalog.json`)
      .then((r) => r.json())
      .then(setPeeks)
      .catch(() => {
        /* 読めなければ、説明とカードの中身なしで続ける */
      });
  }, []);
  // 3列の幅を測る（開いているメニューが変わると、3列を描き直すので測り直す）
  useEffect(() => {
    const el = builderRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() =>
      setBoxW(el.getBoundingClientRect().width),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, [openId]);

  const byId = useMemo(() => new Map(catalog.map((d) => [d.id, d])), [catalog]);
  const infos = useMemo(
    () => new Map(list.map((s) => [s.id, savedInfo(s)])),
    [list],
  );
  const opened = list.find((s) => s.id === openId);
  const menu: Menu = {
    theme: menuTheme(opened?.name ?? ""),
    aim: work.aim,
    aimHow: work.aimHow,
    total: work.total,
    items: toItems(work.rows),
  };
  const query$ = menuQuery(opened?.name ?? "", menu);
  /** 開いているメニューの保存が読めない（一覧で「読めません」と出る）。開いても直しても保存せず、元の中身を残す */
  const unreadable = !!opened && !readableQuery(opened.query);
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
    if (store === "unavailable") return;
    const ok = writeSaved(next);
    setStore(ok ? "ok" : "failed");
    if (ok && legacyPending.current) {
      legacyPending.current = false;
      writeKey(LEGACY_WORK_KEY, null);
    }
  };

  // 開いているメニューを直したら、そのまま保存する（読めない保存は、空のメニューで上書きしないように書かない）
  useEffect(() => {
    if (!openId) return;
    const cur = listRef.current.find((s) => s.id === openId);
    if (!cur || cur.query === query$ || !readableQuery(cur.query)) return;
    commit(
      listRef.current.map((s) =>
        s.id === openId ? { ...s, query: query$, updatedAt: Date.now() } : s,
      ),
    );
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
      } else if (it.query !== queryRef.current)
        setWork(workFromQuery(it.query));
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // プレビュー: 入力のたびに読み込み直すと重いので、手が止まってから少し待って URL を変える。
  // 読み込み直しても、見ていた位置（スクロール）は保つ。別のメニューを開いたときは、すぐにそのメニューを映す（openMenu）
  const [previewUrl, setPreviewUrl] = useState(viewUrl);
  const previewRef = useRef<HTMLIFrameElement>(null);
  /**
   * プレビューの iframe に previewUrl を読み込む。src を替えるとブラウザの「戻る」の履歴が1つ増える（メニューを直すたびに増えていた）。
   * そこで2回目からは location.replace で読み込み直す（同じサイトのページなので使える）。iframe は3列を開くたびに作り直すので、描くたびに確かめる
   */
  useLayoutEffect(() => {
    const f = previewRef.current;
    if (!f || f.dataset.src === previewUrl) return;
    const first = !f.dataset.src;
    f.dataset.src = previewUrl;
    // 作ったばかりの iframe（中身がまだ空のページ）に初めて読み込むときは、src を入れても履歴に積まれない
    if (first) return void (f.src = previewUrl);
    try {
      f.contentWindow!.location.replace(
        new URL(previewUrl, location.href).href,
      );
    } catch {
      f.src = previewUrl;
    }
  });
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
  /**
   * 読み込み直したプレビューを見ていた位置へ戻す。メニュー表示のページは読み込んだあとでドリルの一覧（drills.json）を読んでから行を描くので、
   * 読み込んだ時点ではまだ短く、その位置まで行けない（前は一番上に戻っていた）。そこで、ページが伸びるたびに合わせ直し、届いたらやめる（長くても2秒）。
   * 合わせ直している途中で使う人がプレビューを動かしたら（ホイール・指・キー・クリック）、その位置を優先してやめる
   */
  const restorePreviewScroll = () => {
    const y = previewScroll.current;
    const win = previewRef.current?.contentWindow;
    if (!win || y <= 0) return;
    try {
      if (win.location.href === "about:blank") return;
      let timer = 0;
      const ro = new (win as typeof window).ResizeObserver(() => {
        win.scrollTo(0, y);
        if (win.scrollY >= y - 1) stop();
      });
      const userEvents = [
        "wheel",
        "touchstart",
        "keydown",
        "pointerdown",
      ] as const;
      const stop = () => {
        ro.disconnect();
        window.clearTimeout(timer);
        userEvents.forEach((t) => win.removeEventListener(t, stop, true));
      };
      userEvents.forEach((t) =>
        win.addEventListener(t, stop, {
          capture: true,
          once: true,
          passive: true,
        }),
      );
      timer = window.setTimeout(stop, 2000);
      ro.observe(win.document.documentElement);
    } catch {
      /* 戻せなくても続ける */
    }
  };

  /**
   * 左の一覧でマウスを乗せた・フォーカスしたドリルの中身のカード（anchor は名前と説明の行。カードはその高さに合わせて出す）。
   * 出すまで少し待ち（PEEK_DELAY）、名前から離れたら少しの猶予（PEEK_GRACE）のあとで消す。その間にカードの上へ移れば消さない。
   * at はスクロールで位置を合わせ直すたびに増やす（DrillPeek が位置を計算し直す）
   */
  const [peek, setPeek] = useState<{
    id: string;
    anchor: HTMLElement;
    at: number;
  } | null>(null);
  const peekRef = useRef(peek);
  peekRef.current = peek;
  const peekTimer = useRef(0);
  /** 出すのを待っている・出しているカードのドリル */
  const peekWant = useRef<string | null>(null);
  /**
   * フォーカスしている名前（キーボードなど）。フォーカスした名前をブラウザが見える所へ動かすと一覧がスクロールするので、
   * そのスクロールではカードを消さない（消すと、待っている途中のカードが出なくなる）
   */
  const peekFocus = useRef<{
    id: string;
    link: HTMLElement;
    anchor: HTMLElement;
  } | null>(null);
  /** Esc や名前を押して消したドリル。名前からマウスかフォーカスが離れるまで、もう一度は出さない */
  const peekBlocked = useRef<string | null>(null);
  const hidePeek = () => {
    window.clearTimeout(peekTimer.current);
    // 描き直す前に消しておく（消したすぐあとに別の名前へマウスが乗ったとき、まだ出ている扱いにして短い待ち時間で出さないように）
    peekRef.current = null;
    peekWant.current = null;
    setPeek(null);
  };
  // 共有の画像はカードを出すとき（DrillPeek の img）に初めて読み込む。一覧の上をマウスが通り過ぎただけでは読み込まない
  const schedulePeek = (d: CatalogDrill, anchor: HTMLElement) => {
    if (peekBlocked.current === d.id) return;
    window.clearTimeout(peekTimer.current);
    peekWant.current = d.id;
    peekTimer.current = window.setTimeout(
      () => anchor.isConnected && setPeek({ id: d.id, anchor, at: 0 }),
      peekRef.current ? PEEK_SWITCH : PEEK_DELAY,
    );
  };
  const leavePeek = () => {
    window.clearTimeout(peekTimer.current);
    peekTimer.current = window.setTimeout(hidePeek, PEEK_GRACE);
  };
  /** マウスやフォーカスが名前から離れたら、また出せるようにする */
  const unblockPeek = (id: string) => {
    if (peekBlocked.current === id) peekBlocked.current = null;
  };
  // Esc で消す（カードを出している間だけ受ける）。ほかの処理が使った Esc と、入力欄（検索・名前の変更）の Esc は除く（その欄の取り消しに使う）
  useEffect(() => {
    if (!peek) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (
        (e.target as Element | null)?.closest?.(
          "input, select, textarea, [contenteditable]",
        )
      )
        return;
      peekBlocked.current = peek.id;
      hidePeek();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [peek]);
  // 一覧やページをスクロールしたら・窓の大きさを変えたら消す（カードの位置が名前からずれるため）。
  // 出す前に待っている途中でも消す（スクロールで名前がマウスの下を通り過ぎただけでは出さない）。
  // ただし、フォーカスしている名前のカードは消さず、名前が一覧の中に見えている間は、位置を合わせ直す（待っている途中なら、そのまま待つ）
  useEffect(() => {
    const onScroll = (e: Event) => {
      if (
        e.target instanceof Node &&
        document.querySelector(".drill-peek")?.contains(e.target)
      )
        return;
      const f = peekFocus.current;
      if (
        f &&
        document.activeElement === f.link &&
        peekWant.current === f.id &&
        rowInView(f.anchor)
      ) {
        const p = peekRef.current;
        if (p?.id === f.id) {
          const next = { ...p, at: p.at + 1 };
          peekRef.current = next;
          setPeek(next);
        }
        return;
      }
      hidePeek();
    };
    window.addEventListener("scroll", onScroll, {
      capture: true,
      passive: true,
    });
    window.addEventListener("resize", hidePeek);
    return () => {
      window.removeEventListener("scroll", onScroll, { capture: true });
      window.removeEventListener("resize", hidePeek);
    };
  }, []);
  // 開いているメニューや絞り込みが変わったら消す（名前の行がなくなったり、動いたりするため）
  useEffect(hidePeek, [openId, category, people, query]);
  useEffect(() => () => window.clearTimeout(peekTimer.current), []);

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
    el.style.overflow = "hidden";
    const h = el.getBoundingClientRect().height;
    const a = el.animate(
      [
        { height: `${h}px`, opacity: 1 },
        { height: "0px", opacity: 0 },
      ],
      {
        duration: CLOSE_MS,
        easing: "ease-in",
        fill: "forwards",
      },
    );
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
    renameRef.current = null;
    setPopUid(null);
    setLeaving(new Set());
    setDrag(null);
    if (!item) return;
    setActive(item.id);
    previewScroll.current = 0;
    setPreviewUrl(urlOf(item.query));
    animateOpen.current = true;
  };
  /** 今のを閉じてから、別のメニューを開く */
  const switchTo = (id: string) =>
    openIdRef.current ? closePanel(() => openMenu(id)) : openMenu(id);
  const toggle = (id: string) => {
    if (busy.current) return;
    finishRename();
    if (openIdRef.current === id) closePanel(() => openMenu(null));
    else switchTo(id);
  };
  useLayoutEffect(() => {
    if (!animateOpen.current) return;
    animateOpen.current = false;
    const el = panelRef.current;
    const head = openId ? headRefs.current.get(openId) : undefined;
    if (!el || !head) return;
    // 3列は高いので、押した名前がページの上のほうに見えるように合わせる（上に隠れているか、画面の下のほうにあるときだけ）
    const pad =
      parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) ||
      0;
    const top = head.getBoundingClientRect().top;
    if (top < pad || top > window.innerHeight * 0.4)
      head.scrollIntoView({
        block: "start",
        behavior: reduceMotion() ? "auto" : "smooth",
      });
    if (reduceMotion()) return;
    el.getAnimations().forEach((a) => a.cancel());
    el.style.overflow = "hidden";
    const a = el.animate(
      [
        { height: "0px", opacity: 0 },
        { height: `${el.scrollHeight}px`, opacity: 1 },
      ],
      {
        duration: OPEN_MS,
        easing: "cubic-bezier(0.2, 0.7, 0.3, 1)",
      },
    );
    // 開き終えたら overflow を戻す（隠したままだと、左の列とプレビューが画面に付いてこない。position: sticky）
    a.onfinish = a.oncancel = () => {
      el.style.overflow = "";
    };
  }, [openId]);

  // 知らせ（「コピーしました」など）は、図の「得点」のようにふわっと上がって出て、少し上へ浮いて消える（builder.astro の .notice）
  const flash = (msg: string, where = "actions") => {
    noticeTimers.current.forEach((t) => window.clearTimeout(t));
    setNotice((n) => ({ msg, where, key: (n?.key ?? 0) + 1, leaving: false }));
    noticeTimers.current = [
      window.setTimeout(
        () => setNotice((n) => n && { ...n, leaving: true }),
        2500,
      ),
      window.setTimeout(() => setNotice(null), 2500 + LEAVE_MS),
    ];
  };
  const noticeAt = (where: string) =>
    notice?.where === where && (
      <span
        key={notice.key}
        class={`notice${notice.leaving ? " leaving" : ""}`}
        role="status"
      >
        {notice.msg}
      </span>
    );
  // URL のメニューがもう一覧にあって、足さずにそれを開いたとき
  useEffect(() => {
    if (initial.same) flash("もう一覧にあります", initial.same);
  }, []);
  const copy = async (text: string, msg: string, where?: string) => {
    try {
      await navigator.clipboard.writeText(text);
      flash(msg, where);
    } catch {
      flash("コピーできませんでした", where);
    }
  };

  /** 新しいメニューを一覧の最後に足して開く */
  const addMenu = (item: SavedMenu) => {
    commit([...listRef.current, item]);
    setPopEntry(item.id);
    focusEntry(item.id);
    switchTo(item.id);
  };
  const createMenu = () => {
    if (creating === null || busy.current) return;
    finishRename();
    addMenu(newMenu(cleanName(creating), { items: [] }));
    setCreating(null);
  };
  const importMenu = () => {
    const t = importText.trim();
    const q = t.includes("?") ? t.slice(t.indexOf("?")) : t;
    const m = parseMenu(q);
    if (!m) return flash("メニューのURLとして読めませんでした", "list");
    if (busy.current) return;
    finishRename();
    const item = newMenu(cleanName(m.theme ?? ""), m);
    setImportText("");
    // 題も含めて同じ中身のメニューがもうあれば、足さずにそれを開く（2回押したときに同じメニューが増えないように）
    const dup = findSame(listRef.current, item.query);
    if (dup) {
      if (openIdRef.current !== dup.id) switchTo(dup.id);
      return flash("もう一覧にあります", dup.id);
    }
    addMenu(item);
    flash("読み込みました", item.id);
  };
  /**
   * 名前の変更を決める（入力が空なら元の名前のまま）。名前の変更の途中でほかの操作をしたときも、先にこれで決めてから進める。
   * 読めない保存は中身（クエリ）を変えずに名前だけ変える
   */
  const finishRename = () => {
    const text = renameRef.current;
    if (text === null) return;
    renameRef.current = null;
    setRenaming(null);
    const cur = listRef.current.find((s) => s.id === openIdRef.current);
    if (!cur) return;
    const name = text.trim() ? cleanName(text) : cur.name;
    if (name === cur.name) return;
    // 名前と一緒に、題（theme）を変えたクエリも書く
    const w = workRef.current;
    const q = readableQuery(cur.query)
      ? menuQuery(name, {
          total: w.total,
          aim: w.aim,
          aimHow: w.aimHow,
          items: toItems(w.rows),
        })
      : cur.query;
    commit(
      listRef.current.map((s) =>
        s.id === cur.id ? { ...s, name, query: q, updatedAt: Date.now() } : s,
      ),
    );
  };
  /** 名前の変更を決めて（Enter）、またはやめて（Esc）、押した「名前を変更」のボタンにフォーカスを戻す */
  const endRename = (keep: boolean) => {
    if (keep) finishRename();
    else {
      renameRef.current = null;
      setRenaming(null);
    }
    if (openIdRef.current)
      focusNext.current = ".builder-app .menu-entry.open .rename-button";
  };
  /** 開いているメニュー（名前の変更の途中なら、先に決める） */
  const currentOpened = () => {
    finishRename();
    return listRef.current.find((s) => s.id === openIdRef.current);
  };
  const duplicateMenu = () => {
    if (busy.current) return;
    const cur = currentOpened();
    if (!cur) return;
    const w = workRef.current;
    const item = newMenu(copyName(cur.name, listRef.current), {
      total: w.total,
      aim: w.aim,
      aimHow: w.aimHow,
      items: toItems(w.rows),
    });
    addMenu(item);
    flash("複製しました", item.id);
  };
  const deleteMenu = () => {
    if (busy.current) return;
    const s = currentOpened();
    if (!s) return;
    if (
      !window.confirm(
        `「${s.name}」を消します。元には戻せません。よろしいですか？`,
      )
    )
      return;
    const drop = () => {
      setLeavingEntry(null);
      commit(listRef.current.filter((x) => x.id !== s.id));
      if (readKey(ACTIVE_KEY) === s.id) writeKey(ACTIVE_KEY, null);
      flash(`「${s.name}」を消しました`, "list");
    };
    closePanel(() => {
      openMenu(null);
      // 押した「消す」はなくなるので、フォーカスを「＋ 新しいメニューを作る」へ移す
      focusNext.current = ".builder-app .menus-new :is(.new-menu, input)";
      if (reduceMotion()) return drop();
      setLeavingEntry(s.id);
      window.setTimeout(drop, LEAVE_MS);
    });
  };
  /**
   * 一覧の行の「リンクをコピー」（名前の変更の途中なら、先に決めて、新しい題の URL をコピーする）。
   * 名前の変更の途中だったときは、入力欄が消えるので、フォーカスを押した「リンクをコピー」へ移す
   */
  const copyLink = (id: string) => {
    if (renameRef.current !== null)
      focusNext.current = ".builder-app .menu-entry.open .entry-copy";
    finishRename();
    const s = listRef.current.find((x) => x.id === id);
    if (s) copy(urlOf(s.query), "リンクをコピーしました", id);
  };

  const update = (fn: (rows: Row[]) => Row[]) =>
    setWork((w) => ({ ...w, rows: fn(w.rows) }));
  const add = (it: MenuItem) => {
    const row = withUid(it);
    setPopUid(row.uid);
    update((rows) => [...rows, row]);
  };
  const patch = (uid: number, p: Partial<MenuItem>) =>
    update((rows) =>
      rows.map((r) => (r.uid === uid ? ({ ...r, ...p } as Row) : r)),
    );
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
      kind: "drill",
      id: d.id,
      variant: d.variants.find((v) => v.key === variantKey && !v.default)?.key,
      min: d.builderDefault?.min ?? 2,
      sets: d.builderDefault?.sets ?? 5,
    });

  const filtered = catalog.filter(
    (d) =>
      (!category ||
        d.category === category ||
        (d.subCategories ?? []).includes(category)) &&
      (!people || fitsPeople(d.people, Number(people))) &&
      (!query.trim() ||
        `${d.title} ${d.id}`
          .toLowerCase()
          .includes(query.trim().toLowerCase())),
  );
  // 絞り込みの選択肢: メインかサブカテゴリでドリルが1つでもあるカテゴリ（サブカテゴリだけのカテゴリも出す）
  const categoriesInCatalog = categories
    .filter((c) =>
      catalog.some(
        (d) =>
          d.category === c.code || (d.subCategories ?? []).includes(c.code),
      ),
    )
    .map((c) => [c.code, c.label] as const);

  // 見出しごとの合計（見出しの行に出す。休憩は入れない。休憩と設営・片付け・バッファで見出しのまとまりが終わる。src/lib/menu.ts の blocks と同じ）
  const headingMinutes = new Map<number, number>();
  {
    let current: number | undefined;
    for (const r of work.rows) {
      if (r.kind === "heading") {
        current = r.uid;
        headingMinutes.set(r.uid, 0);
      } else if (r.kind === "break" || isStandalone(r)) current = undefined;
      else if (current !== undefined)
        headingMinutes.set(
          current,
          (headingMinutes.get(current) ?? 0) + sectionMinutes(r),
        );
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
    const rows = [
      ...(rowsRef.current?.querySelectorAll<HTMLElement>(":scope > li.row") ??
        []),
    ];
    const mids = rows.map((el) => {
      const r = el.getBoundingClientRect();
      return r.top + window.scrollY + r.height / 2;
    });
    const info = {
      from: i,
      startPageY: e.clientY + window.scrollY,
      mids,
      clientY: e.clientY,
      raf: 0,
    };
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
    if (!drag || drag.to === drag.from) return "";
    const others = work.rows.map((_, k) => k).filter((k) => k !== drag.from);
    if (drag.to < others.length)
      return others[drag.to] === i ? " drop-before" : "";
    return others[others.length - 1] === i ? " drop-after" : "";
  };

  /** 中身のカードを出しているドリル */
  const peeked = peek ? byId.get(peek.id) : undefined;

  /** 開いたメニューの3列（左でドリルを探す・真ん中でメニューを組む・右でプレビュー） */
  const panel = () => (
    <div
      class={`builder${resizing ? " resizing" : ""}`}
      ref={builderRef}
      style={{
        "--cat-w": `${shownWidths.cat}px`,
        "--prev-w": `${shownWidths.prev}px`,
      }}
    >
      <section class="catalog">
        <div
          class="splitter splitter-right"
          onPointerDown={(e) =>
            startResize("cat", e as unknown as PointerEvent)
          }
          onDblClick={resetWidths}
          title="ドラッグで幅を変える（ダブルクリックで元に戻す）"
        />
        <h3>ドリルを探す</h3>
        <div class="filters">
          <select
            value={category}
            onChange={(e) => setCategory((e.target as HTMLSelectElement).value)}
          >
            <option value="">すべてのカテゴリ</option>
            {categoriesInCatalog.map(([code, label]) => (
              <option value={code}>{label}</option>
            ))}
          </select>
          <select
            value={people}
            onChange={(e) => setPeople((e.target as HTMLSelectElement).value)}
            aria-label="人数で絞り込む"
          >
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
          {filtered.map((d) => {
            const tags = [d.people && peopleLabel(d.people), d.rally]
              .filter(Boolean)
              .join("・");
            return (
              <li>
                {/*
                 * 「＋」と派生形のボタンは名前と説明の行（.peek-target）の外にあるので、マウスを移すと、少しの猶予のあとでカードが消える（足す邪魔をしない）。
                 * すぐには消さない（名前からカードへ斜めに動かす途中で、派生形のボタンを横切っただけで消えないように）
                 */}
                <button
                  type="button"
                  class="add"
                  onClick={() => addDrill(d)}
                  title="メニューに足す"
                >
                  ＋
                </button>
                <span class="title">
                  {/* 名前と説明の行にマウスを乗せると、少し待ってから中身のカードを出す（マウスだけ。指で触ったときは出さない） */}
                  <span
                    class="peek-target"
                    onPointerEnter={(e) =>
                      e.pointerType !== "touch" &&
                      schedulePeek(d, e.currentTarget as HTMLElement)
                    }
                    onPointerLeave={() => {
                      unblockPeek(d.id);
                      leavePeek();
                    }}
                  >
                    <span class="name-line">
                      {/* 名前を押すと、ドリルのページを別のタブで開く。フォーカスしたときもカードを出す */}
                      <a
                        class="drill-link"
                        href={d.url}
                        target="_blank"
                        rel="noopener"
                        onFocus={(e) => {
                          const link = e.currentTarget as HTMLElement;
                          const anchor =
                            link.closest<HTMLElement>(".peek-target")!;
                          peekFocus.current = { id: d.id, link, anchor };
                          schedulePeek(d, anchor);
                        }}
                        onBlur={() => {
                          if (peekFocus.current?.id === d.id)
                            peekFocus.current = null;
                          // 別のタブへ移っただけ（ページの中でフォーカスが動いていない）なら、戻ったときにまた出さない
                          if (document.hasFocus()) unblockPeek(d.id);
                          hidePeek();
                        }}
                        onClick={() => {
                          peekBlocked.current = d.id;
                          hidePeek();
                        }}
                      >
                        {d.title}
                        <span class="sr-only">（新しいタブで開く）</span>
                      </a>
                      {/* 印（人数・ラリー）は割らず、名前だけを折り返す。空白は印の外に置き、印の前で折り返せるようにする */}
                      {tags && (
                        <>
                          {" "}
                          <span class="drill-tags">{tags}</span>
                        </>
                      )}
                    </span>
                    {peeks[d.id]?.description && (
                      <span class="drill-desc">{peeks[d.id].description}</span>
                    )}
                  </span>
                  {/* 派生形があるドリルは、派生形を選んで足せる */}
                  {d.variants.length > 0 && (
                    <span class="variant-adds">
                      {d.variants.map((v) => (
                        <button
                          type="button"
                          class="variant-add"
                          onClick={() => addDrill(d, v.key)}
                          title={`${v.name}で足す`}
                        >
                          ＋{v.name}
                          {v.default && " •"}
                        </button>
                      ))}
                    </span>
                  )}
                </span>
                <span class="meta">
                  {d.builderDefault
                    ? `${fmtMin(d.builderDefault.min)}×${d.builderDefault.sets}`
                    : ""}
                </span>
              </li>
            );
          })}
          {catalog.length > 0 && filtered.length === 0 && (
            <li class="empty">見つかりません</li>
          )}
        </ul>
      </section>

      <section class="menu">
        {unreadable && (
          <p class="menus-warn">
            このメニューは中身を読めないため、直しても保存しません。
          </p>
        )}
        <AimEditor
          key={openId ?? ""}
          aim={work.aim}
          how={work.aimHow}
          onChange={(aim, how) => setWork((w) => ({ ...w, aim, aimHow: how }))}
        />
        <div class="menu-head">
          <label class="total">
            練習全体
            <input
              type="number"
              min="0"
              value={work.total ?? ""}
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
              <span class={remain < 0 ? "over" : "remain"}>
                {remain < 0
                  ? `（${fmtMin(-remain)} 超過）`
                  : `（残り ${fmtMin(remain)}）`}
              </span>
            )}
          </p>
        </div>

        <ol class="rows" ref={rowsRef}>
          {work.rows.length === 0 && (
            <li class="empty">左のドリルの「＋」で、メニューに足します。</li>
          )}
          {work.rows.map((r, i) => (
            <li
              key={r.uid}
              class={`row kind-${r.kind}${drag?.from === i ? " dragging" : ""}${dropMark(i)}${
                popUid === r.uid ? " pop" : ""
              }${leaving.has(r.uid) ? " leaving" : ""}`}
              style={
                drag?.from === i
                  ? { transform: `translateY(${drag.dy}px)` }
                  : undefined
              }
              onAnimationEnd={(e) => {
                if (e.target === e.currentTarget && popUid === r.uid)
                  setPopUid(null);
              }}
            >
              <span
                class="handle"
                title="押さえたまま上下に動かして並べ替え"
                onPointerDown={(e) =>
                  startDrag(i, e as unknown as PointerEvent)
                }
                onPointerMove={(e) => moveDrag(e as unknown as PointerEvent)}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
              >
                ≡
              </span>
              <RowBody
                row={r}
                byId={byId}
                patch={patch}
                headingMin={headingMinutes.get(r.uid)}
              />
              <span class="row-actions">
                <button
                  type="button"
                  onClick={() => remove(r.uid)}
                  title="消す"
                >
                  ×
                </button>
              </span>
            </li>
          ))}
        </ol>

        <div class="add-buttons">
          <button
            type="button"
            onClick={() => add({ kind: "heading", text: "" })}
          >
            ＋見出し
          </button>
          <button type="button" onClick={() => add({ kind: "break", min: 2 })}>
            ＋休憩
          </button>
          <button type="button" onClick={() => add({ kind: "note", text: "" })}>
            ＋自由記述
          </button>
        </div>

        <div class="actions">
          <button
            type="button"
            class="primary"
            onClick={() => copy(viewUrl, "URLをコピーしました")}
          >
            URLをコピー
          </button>
          <button
            type="button"
            onClick={() =>
              copy(
                menuToText(menu, byId, viewUrl),
                "チャット用の文章をコピーしました",
              )
            }
          >
            チャット用の文章をコピー
          </button>
          <a class="button" href={viewUrl} target="_blank" rel="noopener">
            プレビュー ↗
          </a>
          {noticeAt("actions")}
        </div>
      </section>

      <section class="preview">
        <div
          class="splitter splitter-left"
          onPointerDown={(e) =>
            startResize("prev", e as unknown as PointerEvent)
          }
          onDblClick={resetWidths}
          title="ドラッグで幅を変える（ダブルクリックで元に戻す）"
        />
        <h3>プレビュー（スマホの幅）</h3>
        {/* 読み込むページ（src）は上の useLayoutEffect で入れる */}
        <iframe
          ref={previewRef}
          title="メニューのプレビュー"
          onLoad={restorePreviewScroll}
        />
      </section>
    </div>
  );

  return (
    <div class="builder-app">
      <div class="menus-head">
        <h2>保存したメニュー</h2>
        <button
          type="button"
          class="saved-help"
          aria-label="保存先の説明"
          aria-expanded={helpOpen}
          aria-controls="saved-help-note"
          onClick={() => setHelpOpen((o) => !o)}
        >
          ?
        </button>
      </div>
      {helpOpen && (
        <p class="saved-help-note" id="saved-help-note">
          {SAVED_NOTE}
        </p>
      )}
      {store === "unavailable" && (
        <p
          class="menus-warn"
          title="サイトのデータを残さない設定になっているようです"
        >
          このブラウザでは保存できません。作ったメニューはページを読み込み直すと消えます。
        </p>
      )}
      {store === "failed" && (
        <p class="menus-warn">
          保存できませんでした（ブラウザに保存できる量がいっぱいかもしれません）。直した内容はページを読み込み直すと消えます。
        </p>
      )}
      {list.length === 0 && (
        <p class="menus-lead">
          メニューを作ると、ここに名前が並びます。直した内容は自動で保存します。
        </p>
      )}
      {list.length > 0 && (
        <ul class="menus-list">
          {list.map((s) => {
            const info = infos.get(s.id);
            const meta = info
              ? `${fmtMin(info.minutes)}・${info.drills}本`
              : "読めません";
            const isOpen = openId === s.id;
            return (
              <li
                key={s.id}
                class={`menu-entry${isOpen ? " open" : ""}${popEntry === s.id ? " pop" : ""}${
                  leavingEntry === s.id ? " leaving" : ""
                }`}
                onAnimationEnd={(e) => {
                  if (e.target === e.currentTarget && popEntry === s.id)
                    setPopEntry(null);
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
                        endRename(true);
                      }}
                    >
                      {/* ほかの所を押してフォーカスが外れたら、入力した名前を決める（同じフォームの「決める」「やめる」へ移るときは除く） */}
                      <input
                        type="text"
                        value={renaming}
                        aria-label="メニュー名"
                        ref={focusOnce(true)}
                        onInput={(e) => {
                          const v = (e.target as HTMLInputElement).value;
                          renameRef.current = v;
                          setRenaming(v);
                        }}
                        onKeyDown={(e) =>
                          e.key === "Escape" && endRename(false)
                        }
                        onBlur={(e) => {
                          const to = e.relatedTarget as Node | null;
                          if (
                            !to ||
                            !(
                              e.currentTarget as HTMLInputElement
                            ).form?.contains(to)
                          )
                            finishRename();
                        }}
                      />
                      {/* 押してもフォーカスを入力欄に残す（入力欄から外れて名前を決めてしまわないように） */}
                      <button
                        type="submit"
                        class="ok"
                        onMouseDown={(e) => e.preventDefault()}
                      >
                        決める
                      </button>
                      <button
                        type="button"
                        class="sub"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => endRename(false)}
                      >
                        やめる
                      </button>
                    </form>
                  ) : (
                    <>
                      <button
                        type="button"
                        class="entry-toggle"
                        data-entry={s.id}
                        aria-expanded={isOpen}
                        // 閉じているときは3列がないので、指す先を書かない
                        aria-controls={
                          isOpen ? `menu-panel-${s.id}` : undefined
                        }
                        title={isOpen ? "押すと閉じる" : "押すと開く"}
                        onClick={() => toggle(s.id)}
                      >
                        {/* 開閉の矢印（builder.astro の .entry-caret で線で描く） */}
                        <span class="entry-caret" aria-hidden="true" />
                        <span class="entry-name">{s.name}</span>
                        {/* 読み上げで名前と「10分・1本」が続かないように、見えない区切りを入れる */}
                        <span class="sr-only">、</span>
                        <span class="entry-meta">{meta}</span>
                      </button>
                    </>
                  )}
                  {noticeAt(s.id)}
                  {/*
                   * このメニューの操作は行の右端にまとめる（書き手の指示 2026-12-04）。左から「リンクをコピー」「名前を変更」「複製」「消す」。
                   * 閉じている行は「リンクをコピー」だけ。開閉のボタンとは別にし、押しても開閉しない。
                   * 名前を変えている間は「リンクをコピー」だけを残す（名前の入力欄の幅を取るため）
                   */}
                  <span class="entry-tools">
                    <button
                      type="button"
                      class="entry-tool entry-copy"
                      title="このメニューの表示のページのURLをコピーする"
                      // 名前の変更の途中は、押してもフォーカスを入力欄に残す。入力欄から外れると名前が決まり、
                      // 「名前を変更」などのボタンが戻ってこのボタンが左へ動き、押しても押したことにならないため（名前は copyLink の中で決める）
                      onMouseDown={(e) =>
                        renameRef.current !== null && e.preventDefault()
                      }
                      onClick={() => copyLink(s.id)}
                    >
                      <ToolIcon d={ICON_LINK} />
                      リンクをコピー
                    </button>
                    {isOpen && renaming === null && (
                      <>
                        <button
                          type="button"
                          class="entry-tool rename-button"
                          onClick={() => !busy.current && setRenaming(s.name)}
                        >
                          <ToolIcon d={ICON_PENCIL} />
                          名前を変更
                        </button>
                        <button
                          type="button"
                          class="entry-tool"
                          onClick={duplicateMenu}
                        >
                          <ToolIcon d={ICON_DUPLICATE} />
                          複製
                        </button>
                        <button
                          type="button"
                          class="entry-tool"
                          onClick={deleteMenu}
                        >
                          <ToolIcon d={ICON_TRASH} />
                          消す
                        </button>
                      </>
                    )}
                  </span>
                </div>
                {isOpen && (
                  <div
                    class="entry-panel"
                    id={`menu-panel-${s.id}`}
                    ref={panelRef}
                  >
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
          <button
            type="button"
            class="new-menu"
            onClick={() => {
              finishRename();
              setCreating("");
            }}
          >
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
              onKeyDown={(e) => e.key === "Escape" && setCreating(null)}
            />
            <button type="submit" class="ok">
              作る
            </button>
            <button type="button" class="sub" onClick={() => setCreating(null)}>
              やめる
            </button>
          </form>
        )}
        {noticeAt("list")}
      </div>
      <details class="import">
        <summary>メニューのURLを読み込む</summary>
        <p>
          前に作ったメニューのURLを貼ると、新しいメニューとして一覧に足します。
        </p>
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
      {/* 中身のカード。3列の中に置くと、開閉の間の overflow: hidden で切れるので、ここに置いて画面に固定する */}
      {peeked && peek && (
        <DrillPeek
          d={peeked}
          info={peeks[peeked.id] ?? NO_PEEK}
          anchor={peek.anchor}
          at={peek.at}
          onEnter={() => window.clearTimeout(peekTimer.current)}
          onLeave={leavePeek}
        />
      )}
    </div>
  );
}

/** 中身のカードの幅（ふだん）と、一覧の右の場所が狭いときに縮める下限 */
const PEEK_W = 380;
const PEEK_MIN_W = 260;
/** 説明などをまだ読み込んでいない・読めなかったときのカードの中身 */
const NO_PEEK: CatalogPeek = {};

/**
 * 左の一覧の名前にマウスを乗せた・フォーカスしたときに出す、ドリルの中身のカード。
 * 一覧の列のすぐ右（真ん中の列の上）に、名前の行と同じ高さで出し、画面の下にはみ出すときは上へずらす。一覧の上には重ねない（「＋」や派生形のボタンを隠さないため）。
 * 一覧の右の場所が狭いときは、カードの幅を縮めて収める。
 * 中身は読むだけ。名前と説明・人数の印は一覧の行にあり、全部はリンク先のドリルのページで読めるので、読み上げでは読ませない（aria-hidden）。
 * at は一覧がスクロールしたときに増える（位置を計算し直す）。
 */
function DrillPeek({
  d,
  info,
  anchor,
  at,
  onEnter,
  onLeave,
}: {
  d: CatalogDrill;
  info: CatalogPeek;
  anchor: HTMLElement;
  at: number;
  onEnter: () => void;
  onLeave: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const list =
      anchor.closest(".catalog")?.getBoundingClientRect() ??
      anchor.getBoundingClientRect();
    const row = anchor.getBoundingClientRect();
    // サイトのヘッダーの下から、画面の下の端までに収める
    const topMin =
      (document.querySelector("header.header")?.getBoundingClientRect()
        .bottom ?? 0) + 8;
    const bottomMax = window.innerHeight - 8;
    const right = window.innerWidth - 8;
    // 幅と位置は 1px 単位にする（カードの中の図の枠が半端な位置でぼやけないように）
    el.style.width = `${Math.round(Math.max(PEEK_MIN_W, Math.min(PEEK_W, right - (list.right + 12))))}px`;
    el.style.maxHeight = `${bottomMax - topMin}px`;
    const left = Math.round(
      Math.max(8, Math.min(list.right + 12, right - el.offsetWidth)),
    );
    const top = Math.round(
      Math.max(topMin, Math.min(row.top - 10, bottomMax - el.offsetHeight)),
    );
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
    el.style.visibility = "visible";
  }, [d.id, anchor, at, info]);
  const tags = [d.people && peopleLabel(d.people), d.rally]
    .filter(Boolean)
    .join("・");
  const variants = d.variants.map((v) => v.name).join("／");
  const more = (info.stepCount ?? 0) - (info.steps?.length ?? 0);
  return (
    <div
      class="drill-peek"
      ref={ref}
      aria-hidden="true"
      onPointerEnter={onEnter}
      onPointerLeave={onLeave}
    >
      {/*
       * 共有の画像は右の図の枠だけを切り抜いて見せる（OG_TILE）。図のないドリルは枠が空なので、画像の代わりに名前を出す（builder-catalog.json.ts で og を入れない）。
       * 画像はカードを出したときに読み込み、読み込むまで同じ形の枠を取っておく
       */}
      {info.og ? (
        <span
          class="peek-img"
          style={{ ...PEEK_IMG_BOX, marginLeft: PEEK_IMG_LEFT }}
        >
          <img
            src={info.og}
            alt=""
            width={OG_W}
            height={OG_H}
            decoding="async"
            style={PEEK_IMG_POS}
          />
        </span>
      ) : (
        <p class="peek-title">{d.title}</p>
      )}
      {info.description && <p class="peek-desc">{info.description}</p>}
      {info.focus && (
        <div class="peek-item">
          <p class="peek-label">練習の目的</p>
          <p>{info.focus}</p>
        </div>
      )}
      {info.steps && info.steps.length > 0 && (
        <div class="peek-item">
          <p class="peek-label">やり方</p>
          <ol>
            {info.steps.map((s) => (
              <li>{s}</li>
            ))}
          </ol>
          {more > 0 && (
            <p class="peek-more">
              ほかに{more}つ（名前を押すと、ドリルのページで全部見られます）
            </p>
          )}
        </div>
      )}
      {(tags || variants) && (
        <p class="peek-tags">
          {tags && <span>{tags}</span>}
          {variants && <span>選べる形：{variants}</span>}
        </p>
      )}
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
  // 数は保存するときの書き方（0.1 分の単位、上限 999）に合わせて丸める（saved-menus.ts の tidyMin）
  const num = (v: string) => tidyMin(Number(v) || 0);
  if (row.kind === "heading")
    return (
      <span class="body">
        <span class="tag">見出し</span>
        <input
          type="text"
          class="grow"
          value={row.text}
          placeholder="例：リセット"
          onInput={(e) =>
            patch(row.uid, { text: (e.target as HTMLInputElement).value })
          }
        />
        <span class="min">{headingMin ? fmtMin(headingMin) : ""}</span>
      </span>
    );
  if (row.kind === "break")
    return (
      <span class="body">
        <span class="tag">休憩</span>
        <input
          type="number"
          min="0"
          value={row.min}
          onInput={(e) =>
            patch(row.uid, { min: num((e.target as HTMLInputElement).value) })
          }
        />
        分
      </span>
    );
  if (row.kind === "note")
    return (
      <span class="body">
        <span class="tag">自由記述</span>
        <input
          type="text"
          class="grow"
          value={row.text}
          placeholder="例：のこりゲーム"
          onInput={(e) =>
            patch(row.uid, { text: (e.target as HTMLInputElement).value })
          }
        />
        <input
          type="number"
          min="0"
          value={row.min ?? ""}
          placeholder="任意"
          onInput={(e) => {
            const v = num((e.target as HTMLInputElement).value);
            patch(row.uid, { min: v > 0 ? v : undefined });
          }}
        />
        分
      </span>
    );
  if (row.kind !== "drill") return null;
  const d = byId.get(row.id);
  return (
    <span class="body">
      <span class="grow drill-name">{drillName(row, byId)}</span>
      {d && d.variants.length > 0 && (
        <select
          // 指定がないときは、図で描いている派生形（default）を選んでいる扱いにする。default を選んだら URL には書かない
          value={row.variant ?? d.variants.find((v) => v.default)?.key ?? ""}
          onChange={(e) => {
            const key = (e.target as HTMLSelectElement).value;
            patch(row.uid, {
              variant: d.variants.find((v) => v.key === key)?.default
                ? undefined
                : key,
            });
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
        onInput={(e) =>
          patch(row.uid, { min: num((e.target as HTMLInputElement).value) })
        }
      />
      分 ×
      <input
        type="number"
        min="1"
        value={row.sets}
        onInput={(e) =>
          patch(row.uid, {
            sets: tidySets(Number((e.target as HTMLInputElement).value) || 1),
          })
        }
      />
      <span class="min">{fmtMin(row.min * row.sets)}</span>
    </span>
  );
}

/** 3つの欄の例（何を書く欄かが分かるように。なぜの欄は書き手が選んだ言い方 2026-12-13） */
const AIM_PLACEHOLDERS = [
  "例：試合のどんな場面で役立つか",
  "例：何ができたら成功か",
  "例：練習中にいちばん意識すること",
];

/**
 * 今回のねらい（任意）。テーマ（メニュー名）の下に、なぜ・目標・打ち方などを出せる。
 * ほかのサークルはテーマだけで組むことが多いので、ふだんは閉じた1行（「＋ 今回のねらいを書く」と「任意」の札）だけを出し、
 * 書ける欄があることに気づけるようにする。書いてあるメニューを開いたときは、開いて出す（書き手の指示 2026-12-13）。
 * 空欄の行はメニューに出ない。全部空にすると、ねらいなしに戻る。
 */
function AimEditor({
  aim,
  how,
  onChange,
}: {
  aim?: string[];
  how?: AimHow;
  onChange: (aim: string[] | undefined, how: AimHow | undefined) => void;
}) {
  const [open, setOpen] = useState(() => !!cleanAim(aim));
  // 押したボタンが消えるので、開いたら最初の欄へ、閉じたら開くボタンへフォーカスを移す（キーボードで使う人のため。レビューの指摘）
  const focusTo = useRef<"first" | "open" | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const to = focusTo.current;
    focusTo.current = null;
    if (to === "first")
      boxRef.current
        ?.querySelector<HTMLInputElement>(".aim-row input")
        ?.focus();
    if (to === "open")
      boxRef.current?.querySelector<HTMLButtonElement>(".aim-open")?.focus();
  });
  const vals = [0, 1, 2].map((i) => aim?.[i] ?? "");
  const filled = vals.filter((v) => v.trim()).length;
  const set = (i: number, v: string) => {
    const next = [...vals];
    next[i] = v;
    // 書いている途中の空白は残す（保存のときに cleanAim でそろえる）。全部空ならねらいなし
    onChange(next.some((x) => x.trim()) ? next : undefined, how);
  };
  if (!open)
    return (
      <div ref={boxRef}>
        <button
          type="button"
          class="aim-open"
          onClick={() => {
            focusTo.current = "first";
            setOpen(true);
          }}
        >
          <span class="aim-open-main">
            {filled
              ? `今回のねらい（${filled}つ）を開く`
              : "＋ 今回のねらいを書く"}
            <span class="aim-optional">任意</span>
          </span>
          <span class="aim-open-sub">
            テーマの下に、なぜやるか・目標・意識することを出せます。書かなくても使えます。
          </span>
        </button>
      </div>
    );
  return (
    <div ref={boxRef}>
      <fieldset class="aim-editor">
        <legend>
          今回のねらい<span class="aim-optional">任意</span>
        </legend>
        <p class="aim-hint">テーマの下に出ます。空欄の行は出ません。</p>
        {vals.map((v, i) => (
          // 3つ目の行は札を選ぶ select と欄が並ぶので、label で包まず、欄に札の名前を付ける（レビューの指摘）
          <div class="aim-row" key={i}>
            {i < 2 ? (
              <span class="aim-tag">{aimLabel(i)}</span>
            ) : (
              <select
                class="aim-tag aim-how"
                aria-label="3つ目の欄の札"
                value={how ?? "打ち方"}
                onChange={(e) =>
                  onChange(aim, (e.target as HTMLSelectElement).value as AimHow)
                }
              >
                {AIM_HOWS.map((h) => (
                  <option value={h}>{h}</option>
                ))}
              </select>
            )}
            <input
              type="text"
              value={v}
              aria-label={aimLabel(i, how)}
              placeholder={AIM_PLACEHOLDERS[i]}
              onInput={(e) => set(i, (e.target as HTMLInputElement).value)}
            />
          </div>
        ))}
        <p class="aim-actions">
          <button
            type="button"
            onClick={() => {
              focusTo.current = "open";
              setOpen(false);
            }}
          >
            閉じる
          </button>
          {filled > 0 && (
            <button
              type="button"
              onClick={() => {
                focusTo.current = "first";
                onChange(undefined, undefined);
              }}
            >
              ねらいを全部消す
            </button>
          )}
        </p>
      </fieldset>
    </div>
  );
}
