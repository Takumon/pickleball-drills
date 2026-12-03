import { syncArm } from './arm-shape';
import { getAttr, parsedMatrix, removeAttr, setAttr } from './attr-store';
import type { SideFigure } from './side-figure';
/**
 * 手が切り替わるときに、横から見た人の形をなめらかにつなぐ（書き手と決めた: 切り替わりでパドルや腕が跳ばないように）。
 * 前の手の終わりの形（snapshot）から、次の手の形へ、BLEND_MS かけて混ぜる。
 * 次の手の形は毎コマ読み直す（振っている人は打つ動きが毎コマ書き換えるため）。数の並びが同じ属性だけ混ぜ、違えばそのまま
 */
const PARTS: [string, string[]][] = [
	['.side-shoe', ['points']],
	['.side-lower', ['d']],
	['.side-shoe2', ['points']],
	['.side-lower2', ['d']],
	['.side-torso', ['d']],
	['.side-neck-shape', ['d']],
	['.side-head', ['d']],
	['.side-hair', ['d']],
	['.side-upperarm-shape', ['d']],
	['.side-forearm-shape', ['d']],
	['.side-elbow', ['cx', 'cy']],
	['.side-grip', ['x1', 'y1', 'x2', 'y2', 'transform']],
	['.side-paddle', ['x1', 'y1', 'x2', 'y2', 'transform']],
	['.side-hand', ['cx', 'cy', 'transform']],
	// 両手でパドルを持つ人の左腕（lib/arm-shape.ts の syncLeftArm）。左腕を描くコマと描かないコマの切り替わりでは、opacity も混ぜて、ふっと出し入れする
	['.side-arm2', ['opacity']],
	['.side-upperarm2-shape', ['d']],
	['.side-forearm2-shape', ['d']],
	['.side-elbow2', ['cx', 'cy']],
	['.side-hand2', ['cx', 'cy', 'opacity']],
	// 判定役の奥の腕（上の .side-upperarm2-shape などを使う。.side-judge-arm2 の中）と人差し指（lib/side-render.ts の renderJudge）。サインの形から次の手の構えへ混ぜて戻す
	['.side-finger', ['x1', 'y1', 'x2', 'y2', 'opacity']],
];
export const BLEND_MS = 260;

type Snap = Map<string, Map<string, string>>;
/** 人ごと動かした量（transform の translate の縦） */
const moved = (g: Element) => {
	const m = getAttr(g, 'transform')?.match(/translate\(([-\d.e]+)[ ,]+([-\d.e]+)\)/);
	return m ? Number(m[2]) : 0;
};
/** 人の立つ奥行き（data-pose-input の y に、人ごと動かした量を足す） */
const baseY = (g: HTMLElement) => Number(JSON.parse(g.dataset.poseInput ?? '{}').y) + moved(g);

/** 横から見た人の形を、人ごとに覚える */
export function snapshotSide(frame: Element): Snap {
	const snap: Snap = new Map();
	for (const g of frame.querySelectorAll<HTMLElement>('[data-side-player]')) {
		const m = new Map<string, string>();
		m.set('y', String(baseY(g)));
		m.set('ty', String(moved(g)));
		for (const [sel, attrs] of PARTS) {
			const el = g.querySelector(sel);
			if (el) for (const a of attrs) m.set(`${sel}|${a}`, getAttr(el, a) ?? '');
		}
		snap.set(g.dataset.sidePlayer ?? '', m);
	}
	return snap;
}

const NUM = /-?\d*\.?\d+(?:e[-+]?\d+)?/gi;
/**
 * 形の文字列（path の d・points・transform）を読み解いた形: 中の数の列と、数を抜いた形（数を # にした文字列）。
 * join は数を f(i) に入れ替えた文字列を作る（前の s.replace(NUM, …) と同じ文字列。数は toFixed(4) で丸める）
 */
type Parsed = { nums: number[]; shape: string; join: (f: (i: number) => number) => string };
/**
 * 読み解いた形を、文字列ごとに覚えておく（新しく使った順。上限 PARSE_MAX）。
 * 毎コマ、止まった形とホームポジションの同じ文字列（頭の形は数が130ほど）を何度も読み解いていた
 * （書き手と決めた 2026-12-03: 無駄に重い処理を直す。CPU 4倍遅くで、1コマあたりのスクリプトが約2割減る）
 */
const PARSE_MAX = 600;
const parsedCache = new Map<string, Parsed | null>();
function parsed(s: string): Parsed | null {
	const hit = parsedCache.get(s);
	if (hit !== undefined) {
		parsedCache.delete(s);
		parsedCache.set(s, hit);
		return hit;
	}
	const m = s.match(NUM);
	let p: Parsed | null = null;
	if (m) {
		const nums = m.map(Number);
		const parts = s.split(NUM);
		p = {
			nums,
			shape: parts.join('#'),
			join: (f) => {
				let out = parts[0];
				for (let i = 0; i < nums.length; i++) out += String(+f(i).toFixed(4)) + parts[i + 1];
				return out;
			},
		};
	}
	if (parsedCache.size >= PARSE_MAX) parsedCache.delete(parsedCache.keys().next().value!);
	parsedCache.set(s, p);
	return p;
}
/** transform を { 名前: 数 } にする（translate(x y) rotate(r cx cy) の形） */
const ops = (v: string) => new Map([...v.matchAll(/(translate|rotate)\(([^)]*)\)/g)].map((m) => [m[1], (m[2].match(NUM) ?? []).map(Number)]));
/**
 * 2つの transform を同じ並びにそろえる。片方にない変換は、何も動かさない値で足す（translate(0 0)、rotate(0 cx cy)。中心はもう片方のもの）。
 * 打つ動きは手やパドルを transform で動かし、止まった形は transform がないので、そのままでは並びが違って混ぜられず、跳んで見えるため
 */
const alignTransforms = (a: string, b: string): [string, string] => {
	const oa = ops(a);
	const ob = ops(b);
	const names = (['translate', 'rotate'] as const).filter((n) => oa.has(n) || ob.has(n));
	const idle = (n: string, other: number[]) => (n === 'translate' ? [0, 0] : [0, other[1] ?? 0, other[2] ?? 0]);
	const fmt = (o: Map<string, number[]>, other: Map<string, number[]>) =>
		names.map((n) => `${n}(${(o.get(n) ?? idle(n, other.get(n)!)).join(' ')})`).join(' ');
	return [fmt(oa, ob), fmt(ob, oa)];
};
/**
 * 切り替わりのずれを、だんだん消す: 今の形 cur に、切り替わった瞬間のずれ（前の形 old − その瞬間の形 first）を (1 − t) だけ足す。
 * 打っている人は形が毎コマ変わるので、前の形へ引き戻さずに、ずれの分だけを消していく（混ぜると打つ瞬間に面が球に届かない）
 */
const offsetMix = (old: string, first: string, cur: string, t: number) => {
	if (t >= 1) return cur;
	const isT = (v: string) => v === '' || /^\s*(translate|rotate)\(/.test(v);
	let [o, f, c] = [old, first, cur];
	if (isT(o) && isT(f) && isT(c)) {
		// 3つの transform の並びをそろえる
		[o, f] = alignTransforms(o, f);
		[o, c] = alignTransforms(o, c);
		[f, c] = alignTransforms(f, c);
		[o, f] = alignTransforms(o, f);
	}
	const no = parsed(o);
	const nf = parsed(f);
	const nc = parsed(c);
	if (!no || !nf || !nc || no.nums.length !== nc.nums.length || nf.nums.length !== nc.nums.length || no.shape !== nc.shape || nf.shape !== nc.shape) return cur;
	return nc.join((i) => nc.nums[i] + (no.nums[i] - nf.nums[i]) * (1 - t));
};
const mix = (a0: string, b0: string, t: number) => {
	// 割合が 1 のときは、読み解く前に行き先をそのまま返す（下で読み解いても、どの場合も b0 を返す）
	if (t >= 1) return b0;
	const isT = (v: string) => v === '' || /^\s*(translate|rotate)\(/.test(v);
	const [a, b] = isT(a0) && isT(b0) && a0 !== b0 ? alignTransforms(a0, b0) : [a0, b0];
	const na = parsed(a);
	const nb = parsed(b);
	if (!na || !nb || na.nums.length !== nb.nums.length || na.shape !== nb.shape) return b0;
	return nb.join((i) => na.nums[i] + (nb.nums[i] - na.nums[i]) * t);
};

/**
 * 前の形 from から、frame の今の形へ混ぜる道具。step(t) を毎コマ呼ぶ（t: 0〜1）。skip: この手で動く人（形は混ぜ、人ごとの位置は動きに任せる）
 */
export function sideBlender(frame: Element, from: Snap, skip: Set<string> = new Set(), quick: Map<string, number> = new Map()) {
	// 混ぜ終える時間（ms）。この手で打つ人は、打つ瞬間より前に混ぜ終える（quick。混ぜ残りがあると、打つ瞬間に面が球に届かない）
	const durOf = (id: string) => Math.max(1, Math.min(BLEND_MS, quick.get(id) ?? BLEND_MS));
	const ease = (u: number) => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2);
	const targets = new Map<Element, Map<string, string>>();
	const written = new Map<Element, Map<string, string>>();
	const items: { el: Element; attr: string; key: string; old: string; first?: string; dur: number }[] = [];
	// 前の手で人ごと動かしてあった量: 形の数は動かす前の位置なので、混ぜる間は人ごとその量だけずらし、だんだん 0 にする。
	// この手で動く人（skip）は、人ごとの位置を動き（court-anim.ts の movers）が毎コマ決めるので、残りの量を data-blend-ty で渡して足してもらう
	const groups: { g: HTMLElement; ty: number; mover: boolean; dur: number }[] = [];
	for (const g of frame.querySelectorAll<HTMLElement>('[data-side-player]')) {
		const old = from.get(g.dataset.sidePlayer ?? '');
		// 判定役（data-judge）は混ぜない。サインの形から構えへは、関節の角度で戻す（court-anim.ts の signDown。形の数を混ぜると腕が縮んで見える）
		if (g.dataset.judge !== undefined) continue;
		// 立つ位置が変わる人（動く手）は混ぜない。動く手では、人ごと動く（data-shift）ので、形を混ぜると位置が二重にずれる
		if (!old || Math.abs(Number(old.get('y')) - baseY(g)) > 0.01) continue;
		const ty = Number(old.get('ty')) - moved(g);
		const dur = durOf(g.dataset.sidePlayer ?? '');
		if (ty) groups.push({ g, ty, mover: skip.has(g.dataset.sidePlayer ?? ''), dur });
		for (const [sel, attrs] of PARTS) {
			const el = g.querySelector(sel);
			if (!el) continue;
			for (const a of attrs) items.push({ el, attr: a, key: `${sel}|${a}`, old: old.get(`${sel}|${a}`) ?? '', dur });
		}
	}
	/** ms: 切り替えてからの時間。全員が混ぜ終えたら true を返す */
	return (ms: number) => {
		for (const { g, ty, mover, dur } of groups) {
			const t = ease(Math.min(1, ms / dur));
			if (mover) {
				// 動きと同じ式（動いた量 + 残り）で書く。動きがまだ始まっていないコマでも、位置が合うように
				if (t >= 1) delete g.dataset.blendTy;
				else g.dataset.blendTy = String(ty * (1 - t));
				const y = Number(g.dataset.moveTy ?? 0) + Number(g.dataset.blendTy ?? 0);
				if (y) setAttr(g, 'transform', `translate(0 ${y})`);
				else removeAttr(g, 'transform');
			} else if (t >= 1) removeAttr(g, 'transform');
			else setAttr(g, 'transform', `translate(0 ${ty * (1 - t)})`);
		}
		for (const it of items) {
			const t = ease(Math.min(1, ms / it.dur));
			const cur = getAttr(it.el, it.attr) ?? '';
			const w = written.get(it.el)?.get(it.attr);
			// 前のコマで混ぜた値のままなら、覚えている目標を使う。書き換わっていれば（打つ動き）、それが今の目標
			if (w === undefined || cur !== w) (targets.get(it.el) ?? targets.set(it.el, new Map()).get(it.el)!).set(it.attr, cur);
			const target = targets.get(it.el)!.get(it.attr)!;
			it.first ??= target;
			const v = offsetMix(it.old, it.first, target, t);
			setAttr(it.el, it.attr, v === '' ? null : v);
			(written.get(it.el) ?? written.set(it.el, new Map()).get(it.el)!).set(it.attr, v);
		}
		return ms >= BLEND_MS;
	};
}

/**
 * ホームポジションを重ねる前の、止まった形（ページを作ったときの形）。人ごとに、形の属性と腕の線の端を覚える。
 * アニメーションでは毎コマ、この形に戻してから打つ動きを描き、その上にホームポジションを重ねる（重ねた形が次のコマに残って、
 * 二重に混ざらないように）
 */
const BASE_PARTS: [string, string[]][] = [...PARTS, ['.side-upperarm', ['x1', 'y1', 'x2', 'y2']], ['.side-arm', ['x1', 'y1', 'x2', 'y2']]];
const bases = new WeakMap<Element, [Element, string, string][]>();
/** 止まった形を覚える（はじめの1回だけ。腕の線の元の端は、打つ動きの道具が使う data-x1 などにも入れておく） */
export function keepBase(g: Element) {
	if (bases.has(g)) return;
	const list: [Element, string, string][] = [];
	for (const [sel, attrs] of BASE_PARTS) {
		const el = g.querySelector<SVGElement>(sel);
		if (!el) continue;
		for (const a of attrs) {
			const v = getAttr(el, a) ?? '';
			list.push([el, a, v]);
			if (sel === '.side-upperarm' || sel === '.side-arm') el.dataset[a] ??= v;
		}
	}
	bases.set(g, list);
}
/** 止まった形の属性の値（覚えていなければ undefined）。別の手の人の止まった形を読むときに使う（その手が前に動いて書き換わっていても読める） */
export function baseValue(g: Element, sel: string, attr: string): string | undefined {
	const el = g.querySelector(sel);
	return bases.get(g)?.find(([e, a]) => e === el && a === attr)?.[2];
}
/** 止まった形に戻す */
export function restoreBase(g: Element) {
	for (const [el, a, v] of bases.get(g) ?? []) {
		const to = v === '' ? null : v;
		if (getAttr(el, a) !== to) setAttr(el, a, to);
	}
}
/**
 * 線の両端に、その線の transform（打つ動きでパドルを動かした分）を当てた座標。
 * transform は図の要素に触らずに読む（lib/attr-store.ts の parsedMatrix。読んだすぐあとに towardHome が transform を外すので、前の consolidate と同じ値になる）
 */
const endsOf = (el: SVGLineElement): [number, number][] => {
	const n = (a: string) => Number(getAttr(el, a));
	const pts: [number, number][] = [
		[n('x1'), n('y1')],
		[n('x2'), n('y2')],
	];
	const m = parsedMatrix(el);
	return m ? pts.map(([x, y]) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]) : pts;
};
/** 腕とパドルの向きを混ぜるときに、前のこまで回した量（人ごと）。回す量が半回り（180°）をまたいでも、回る向きが急に逆にならないように使う */
const turns = new WeakMap<Element, number[]>();
/** ホームポジションを重ねていない間は、回した量を忘れる（次に重ね始めるときは、近い回り方から始める） */
export function forgetHome(g: Element) {
	turns.delete(g);
}
/**
 * 今描いてある形（打つ動きのあとの形）を、ホームポジションの形 home へ w だけ寄せる（w = 1 でホームポジション）。
 * 胴と足は形の数を混ぜる。腕は、肩の位置と、上腕・前腕・パドルの向きを混ぜ、肩から順につなぎ直す（線の端を混ぜると腕が縮むため）。
 * 向きは近い回り方で混ぜ、前のこまと同じ回り方を続ける（半回りの所で、回る向きが入れ替わって跳ばないように）
 */
export function towardHome(g: Element, home: SideFigure, w: number) {
	if (w <= 0.001) return forgetHome(g);
	const shapes: [string, string, string][] = [
		['.side-shoe', 'points', home.shoe],
		['.side-shoe2', 'points', home.shoe2],
		['.side-lower', 'd', home.lowerBody],
		['.side-lower2', 'd', home.lowerBody2],
		['.side-torso', 'd', home.torso],
		['.side-neck-shape', 'd', home.neckShape],
		['.side-head', 'd', home.headShape],
		['.side-hair', 'd', home.hair],
	];
	for (const [sel, a, v] of shapes) {
		const el = g.querySelector(sel);
		if (el) setAttr(el, a, mix(getAttr(el, a) ?? '', v, w));
	}
	const up = g.querySelector<SVGLineElement>('.side-upperarm');
	const fore = g.querySelector<SVGLineElement>('.side-arm');
	const grip = g.querySelector<SVGLineElement>('.side-grip');
	const face = g.querySelector<SVGLineElement>('.side-paddle');
	const hand = g.querySelector<SVGCircleElement>('.side-hand');
	if (!up || !fore || !grip || !face || !hand) return;
	type V = [number, number];
	const [s0, e0] = endsOf(up);
	const h0 = endsOf(fore)[1];
	const p0 = [...endsOf(grip), ...endsOf(face)];
	const s1: V = [home.upperArm[0], home.upperArm[1]];
	const e1: V = [home.upperArm[2], home.upperArm[3]];
	const h1: V = [home.forearm[2], home.forearm[3]];
	const p1: V[] = [
		[home.grip[0], home.grip[1]],
		[home.grip[2], home.grip[3]],
		[home.face[0], home.face[1]],
		[home.face[2], home.face[3]],
	];
	// 向きと長さ: 上腕（肩 → ひじ）、前腕（ひじ → 手）、パドルの4つの端（手 → 端）
	const polar = (a: V, b: V) => [Math.atan2(b[1] - a[1], b[0] - a[0]), Math.hypot(b[0] - a[0], b[1] - a[1])];
	const from = [polar(s0, e0), polar(e0, h0), ...p0.map((q) => polar(h0, q))];
	const to = [polar(s1, e1), polar(e1, h1), ...p1.map((q) => polar(h1, q))];
	const prev = turns.get(g);
	const ds = from.map(([a], i) => {
		let d = to[i][0] - a;
		d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
		// 前のこまの回り方に近いほう（2π ずらした候補から選ぶ）
		if (prev) d += 2 * Math.PI * Math.round((prev[i] - d) / (2 * Math.PI));
		return d;
	});
	turns.set(g, ds);
	const at = (i: number) => {
		const a = from[i][0] + ds[i] * w;
		const r = from[i][1] + (to[i][1] - from[i][1]) * w;
		return [Math.cos(a) * r, Math.sin(a) * r];
	};
	const add = (a: V, v: number[]): V => [a[0] + v[0], a[1] + v[1]];
	const s: V = [s0[0] + (s1[0] - s0[0]) * w, s0[1] + (s1[1] - s0[1]) * w];
	const e = add(s, at(0));
	const h = add(e, at(1));
	const p = [2, 3, 4, 5].map((i) => add(h, at(i)));
	const line = (el: SVGLineElement, a: V, b: V) => {
		setAttr(el, 'x1', String(a[0]));
		setAttr(el, 'y1', String(a[1]));
		setAttr(el, 'x2', String(b[0]));
		setAttr(el, 'y2', String(b[1]));
		removeAttr(el, 'transform');
	};
	line(up, s, e);
	line(fore, e, h);
	line(grip, p[0], p[1]);
	line(face, p[2], p[3]);
	setAttr(hand, 'cx', String(h[0]));
	setAttr(hand, 'cy', String(h[1]));
	removeAttr(hand, 'transform');
	syncArm(g);
}

/** 1人分の形を覚える（snapshotSide の1人分） */
export function snapshotGroup(g: Element): Map<string, string> {
	const m = new Map<string, string>();
	for (const [sel, attrs] of PARTS) {
		const el = g.querySelector(sel);
		if (el) for (const a of attrs) m.set(`${sel}|${a}`, getAttr(el, a) ?? '');
	}
	return m;
}

/** 1人分: 今描いてある形（目標）を、覚えた形 old から t の所まで戻して描く（t = 1 で今の形のまま） */
export function blendGroup(g: Element, old: Map<string, string>, t: number) {
	if (t >= 1) return;
	for (const [sel, attrs] of PARTS) {
		const el = g.querySelector(sel);
		if (!el) continue;
		for (const a of attrs) {
			const v = mix(old.get(`${sel}|${a}`) ?? '', getAttr(el, a) ?? '', t);
			setAttr(el, a, v === '' ? null : v);
		}
	}
}
