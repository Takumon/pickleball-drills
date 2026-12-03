/**
 * 図の属性の控え（書き手の指示 2026-12-03:「アニメーションが無駄になんか重かったりとか…チューニングしていきたい」）。
 * アニメーションの1コマでは、横から見た人を止まった形に戻してから、打つ動き・ホームポジション・手の切り替わりの混ぜで描き直す。
 * そのまま DOM に書くと、同じ属性を1コマに何度も書き、最後に元の値へ戻るものも多い（1コマで約120回書き、実際に変わるのは約33か所）。
 * そこで、まとめて描く間（batch）は、属性の読み書きをこの控え（JS の表）の上で行い、終わりに、DOM と違う値だけを DOM に書く。
 * batch の外では、値が変わるときだけ DOM に直に書く。
 * 控えに書いた属性を読むときは、必ず getAttr で読む（DOM の getAttribute や transform.baseVal は、まだ書いていない前の値を返す）
 */
type Val = string | null;
const pending = new Map<Element, Map<string, Val>>();
let depth = 0;
/**
 * transform を DOM の consolidate で読んだ要素（consolidatedMatrix）。consolidate は、属性の文字列はそのままで、中の変換の並び
 * （translate・rotate）を1つの行列にまとめ直す。同じ文字列を書き直すと、中は元の並びに戻る（描くときの計算が、小数の端で変わりうる）。
 * 前は毎回 DOM に書いていたので、この要素の transform は、文字列が同じでも書く（見た目を前と同じにするため）
 */
const consolidated = new WeakSet<Element>();

/** 属性を読む（控えに書いた値があればそれ、なければ DOM の値） */
export function getAttr(el: Element, name: string): string | null {
	const p = pending.get(el);
	if (p?.has(name)) return p.get(name)!;
	return el.getAttribute(name);
}

/** DOM に書く（値が変わるときだけ） */
function write(el: Element, name: string, v: Val) {
	const cur = el.getAttribute(name);
	if (cur === v && !(name === 'transform' && consolidated.has(el))) return;
	if (name === 'transform') consolidated.delete(el);
	if (v === null) {
		if (cur !== null) el.removeAttribute(name);
	} else el.setAttribute(name, v);
}

/** 属性を書く（v が null なら外す）。batch の間は控えに書き、batch の外では DOM に書く */
export function setAttr(el: Element, name: string, v: Val) {
	if (depth === 0) return write(el, name, v);
	let p = pending.get(el);
	if (!p) pending.set(el, (p = new Map()));
	p.set(name, v);
}
export const removeAttr = (el: Element, name: string) => setAttr(el, name, null);

/** 控えの値を DOM に書く */
export function flush() {
	for (const [el, p] of pending) for (const [name, v] of p) write(el, name, v);
	pending.clear();
}

/** fn の間の書き込みを控えにためて、最後に DOM に書く（入れ子にしてよい。いちばん外の終わりで書く） */
export function batch<T>(fn: () => T): T {
	depth++;
	try {
		return fn();
	} finally {
		if (--depth === 0) flush();
	}
}

/** 1つの属性の控えを、いま DOM に書く */
function commit(el: Element, name: string) {
	const p = pending.get(el);
	if (!p?.has(name)) return;
	write(el, name, p.get(name)!);
	p.delete(name);
}

/**
 * 要素の transform を、DOM の consolidate で読む（前と同じ読み方。中の変換が1つの行列にまとまるのも前と同じ）。
 * 読んだあとも transform を書き直さず、そのまま描く所（両手で持つ人の左腕・両手に持つ球）で使う。控えに書いた値は、先に DOM に書く
 */
export function consolidatedMatrix(el: Element): DOMMatrixReadOnly | SVGMatrix | null {
	commit(el, 'transform');
	const m = (el as SVGGraphicsElement).transform?.baseVal?.consolidate()?.matrix ?? null;
	if (m) consolidated.add(el);
	return m;
}

let scratch: SVGGElement | undefined;
/**
 * 控えの transform（なければ DOM の値）を行列にする。図の要素には触らない（consolidate のように属性の文字列を変えない）。
 * 文書の外に置いた要素に同じ文字列を書いて、ブラウザに読ませる（数の読み方や cos・sin の計算が、図の要素に書いて読んだときと同じになるように。
 * 文書の外なので、図の並べ直しや描き直しは起きない）。transform がなければ null。読んだすぐあとに transform を書き直す所（ホームポジションの腕とパドル）で使う
 */
export function parsedMatrix(el: Element): SVGMatrix | null {
	const s = getAttr(el, 'transform');
	if (!s) return null;
	scratch ??= document.createElementNS('http://www.w3.org/2000/svg', 'g');
	scratch.setAttribute('transform', s);
	return scratch.transform.baseVal.consolidate()?.matrix ?? null;
}

/**
 * 図の要素の中の、sel に当たる最初の要素（root と sel ごとに覚えておく）。横から見た人の部品のように、図を用意したあとで
 * 入れ替わらない要素だけに使う（毎コマ・手の切り替わりごとに、同じ部品を何十回も探していたため）
 */
const parts = new WeakMap<Element, Map<string, Element | null>>();
export function part<T extends Element = Element>(root: Element, sel: string): T | null {
	let m = parts.get(root);
	if (!m) parts.set(root, (m = new Map()));
	let el = m.get(sel);
	if (el === undefined) m.set(sel, (el = root.querySelector(sel)));
	return el as T | null;
}
