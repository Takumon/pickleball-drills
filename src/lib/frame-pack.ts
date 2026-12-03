/**
 * アニメーションの手（コマ。Court.astro の svg.frame）を、見た目と動きを変えずに小さく書き出す（書き手の指摘 2026-12-02:
 * 練習メニューでドリルを開くときの読み込みが遅い）。
 *
 * コマは手ごとに図を丸ごと描くので、コマどうしで同じものが何度も出る（1本のドリルの開く中身で 60万字。drp007）。
 * まとめる範囲（ふつうは図1つ。派生形ごとの図は、派生形の図をまとめて1つ）の中で、次の3つをする。
 * 1. つや・矢印の先・模様（<defs> の中身）は、どのコマも同じなので、範囲に1回だけ書く。範囲の最初のコマのすぐ前に見えない svg（.court-defs）を置き、
 *    そこに入れて、どのコマからも同じ id で指す。id は図の uid から作るので、練習メニューで複数のドリルを1ページに並べてもぶつからない。
 *    見えない svg は図（figure.court）の中に置く。つやの色は CSS（court.css の .court .cone-stop など）が決めるので、図の外では黒くなる。
 *    display: none にもしない（display: none の中のグラデーションは描かれないことがあるため）。大きさ 0 で、流れの外に置く。
 *    visibility: visible も付ける。派生形の図をまとめたときは、選んでいない派生形の図（visibility: hidden）の中に置くことがあり、
 *    矢印の先や球の模様の中身は置いた場所の visibility を受け継ぐので、hidden のままだと、見えている図でも描かれない。
 * 2. 前のコマとまったく同じ要素（中身ごと。動かない人の横から見た形、コートの線など）は、短い印（<g data-dup="コマの番号.要素の番号">）にして、
 *    ページで図を動かす前に、前のコマの要素を写して戻す（unpackScope。court-anim.ts の setup の最初）。
 *    戻したあとの形は印にする前とまったく同じなので、アニメーションの決まり（court-anim.ts・side-blend.ts）はそのまま動く。
 *    図の最初のコマは印にしない（スクリプトが動く前、動かないときにも、最初のコマだけは見えるため。court.css）。
 * 3. 座標の数を、ブラウザが読んだ値が変わらない、いちばん短い書き方にする（shortNumber）。
 *
 * コマの番号は範囲の中のコマを、要素の番号はコマの svg の中の要素を、文書の順（querySelectorAll の順）に数えたもの。
 */

/** 印に置き換える要素の、書き出した長さの下限（字。これより短い要素は、印にしても短くならない） */
const DUP_MIN = 48;

interface Node {
	open: string;
	close: string;
	children: (Node | string)[];
	/** コマの中の要素の番号（文書の順） */
	ord: number;
	html?: string;
}

/** コマの svg の中身を木にする（コードで書き出した SVG なので、属性の値に < > は入らない。Astro が &lt; &gt; にする） */
function parseSvg(svg: string): Node {
	const root: Node = { open: '', close: '', children: [], ord: -1 };
	const stack = [root];
	let ord = 0;
	const re = /<(\/?)([a-zA-Z][\w:-]*)\b[^>]*?(\/?)>|[^<]+/g;
	let m: RegExpExecArray | null;
	while ((m = re.exec(svg))) {
		const top = stack[stack.length - 1];
		if (!m[2]) {
			top.children.push(m[0]);
		} else if (m[1]) {
			top.close = m[0];
			stack.pop();
		} else {
			// いちばん外の <svg> は数えない（番号はその中の要素だけ）
			const node: Node = { open: m[0], close: '', children: [], ord: stack.length === 1 ? -1 : ord++ };
			top.children.push(node);
			if (!m[3]) stack.push(node);
		}
	}
	return root.children[0] as Node;
}
const html = (n: Node | string): string => (typeof n === 'string' ? n : (n.html ??= n.open + n.children.map(html).join('') + n.close));

/**
 * コマの <defs> の中身を、まとめた範囲に1つの見えない svg へ移す。コマの id（`${図の uid}a${i}-名前`。CourtFrame.astro）は、
 * 最初の図の uid に d を付けた `${uid}d-名前` にそろえる。同じ名前でも中身がコマで違うもの（派生形で柵の位置が違うときの柵の陰など）は、そのコマに残す
 */
function shareDefs(frames: string[]): { frames: string[]; defs: string } {
	const shared = new Map<string, string>();
	const local = new Set<string>();
	// コマの uid は、どのコマにもある矢印の先の id から読む
	const fids = frames.map((f) => f.match(/<marker id="([^"]+)-arrow"/)?.[1]);
	if (fids.some((x) => !x)) return { frames, defs: '' };
	const sid = `${fids[0]!.replace(/a\d+$/, '')}d`;
	const perFrame = frames.map((f, i) => {
		const fid = fids[i]!;
		const m = f.match(/<defs>([\s\S]*?)<\/defs>/);
		const items = m ? [...m[1].matchAll(/<([a-zA-Z]+)\b[^>]*\bid="([^"]+)"[^>]*>[\s\S]*?<\/\1>/g)] : [];
		// 中身が id のある定義だけでできていないコマ（今はない）は、手を付けない
		if (m && items.map((it) => it[0]).join('') !== m[1]) return { f, fid, m: null, items: [], names: [] };
		const names = items.map((it) => it[2].slice(fid.length + 1));
		for (const [k, it] of items.entries()) {
			const name = names[k];
			// 中のほかの定義への参照（模様の中のつやなど）も、そろえた id で比べる
			const norm = it[0].split(`#${fid}-`).join(`#${sid}-`).replace(`id="${fid}-${name}"`, `id="${sid}-${name}"`);
			if (!it[2].startsWith(`${fid}-`)) local.add(name);
			else if (shared.has(name) && shared.get(name) !== norm) local.add(name);
			else shared.set(name, norm);
		}
		return { f, fid, m, items, names };
	});
	for (const n of local) shared.delete(n);
	// コマに残す定義を指す定義（模様の中のつやなど）も、コマに残す
	for (let more = true; more; ) {
		more = false;
		for (const [name, v] of shared)
			if ([...local].some((n) => v.includes(`url(#${sid}-${n})`))) {
				shared.delete(name);
				local.add(name);
				more = true;
			}
	}
	const out = perFrame.map(({ f, fid, m, items, names }) => {
		if (!m) return f;
		const keep = items.filter((_, k) => !shared.has(names[k])).map((it) => it[0]);
		let s = f.replace(m[0], keep.length ? `<defs>${keep.join('')}</defs>` : '');
		for (const name of shared.keys()) s = s.split(`url(#${fid}-${name})`).join(`url(#${sid}-${name})`);
		return s;
	});
	// 見えない svg は span で包む（span は Starlight の本文の「前の要素との間を空ける」決まりの対象外。svg のままだと、すぐ後のコマに
	// 上の余白が付く。svg.frame:not(:first-of-type) を隠す決まり（court.css）も、span の中の svg は数えない）
	const defs = shared.size
		? `<span class="court-defs" aria-hidden="true" style="position:absolute;width:0;height:0;overflow:hidden;visibility:visible"><svg width="0" height="0" focusable="false"><defs>${[...shared.values()].join('')}</defs></svg></span>`
		: '';
	return { frames: out, defs };
}

/**
 * 前のコマと同じ要素を印にする。図の最初のコマ（data-step="0"）は印にしない（スクリプトが動く前から見えるため。派生形の図も、
 * ドリルのページを ?variant= で開くと、スクリプトの前に見える）。最初のコマも、あとのコマの印の元にはなる
 */
function dedupe(frames: string[]): string[] {
	const seen = new Map<string, string>();
	return frames.map((f, k) => {
		const root = parseSvg(f);
		const emit = (n: Node | string): string => {
			if (typeof n === 'string') return n;
			const s = html(n);
			const ref = n.ord >= 0 && s.length >= DUP_MIN ? seen.get(s) : undefined;
			if (ref) return `<g data-dup="${ref}"></g>`;
			return n.open + n.children.map(emit).join('') + n.close;
		};
		const out = /^<svg\b[^>]*\sdata-step="0"/.test(f) ? f : emit(root);
		// このコマの要素を覚える（id のある要素は写すと id がぶつかるので覚えない）
		const remember = (n: Node | string) => {
			if (typeof n === 'string') return;
			const s = html(n);
			if (n.ord >= 0 && s.length >= DUP_MIN && !seen.has(s) && !/\sid="/.test(s)) seen.set(s, `${k}.${n.ord}`);
			n.children.forEach(remember);
		};
		remember(root);
		return out;
	});
}

/**
 * ブラウザ（Chrome・Safari）が SVG の数を読む手順（Blink の svg_parser_utilities.cc の GenericParseNumber）を、そのまま float で写したもの。
 * 整数の部分は右の桁から、小数の部分は 0.1 を掛けながら、1桁ずつ float で足す（正しく丸めた値とは、最後の桁が違うことがある）
 */
function svgFloat(s: string): number {
	const f = Math.fround;
	let i = 0;
	let sign = 1;
	if (s[i] === '+') i++;
	else if (s[i] === '-') {
		sign = -1;
		i++;
	}
	const isDigit = (c: string | undefined) => c !== undefined && c >= '0' && c <= '9';
	const start = i;
	while (isDigit(s[i])) i++;
	let integer = 0;
	let mult = 1;
	for (let j = i - 1; j >= start; j--) {
		integer = f(integer + f(mult * (s.charCodeAt(j) - 48)));
		mult = f(mult * 10);
	}
	let decimal = 0;
	let frac = 1;
	if (s[i] === '.') {
		i++;
		while (isDigit(s[i])) {
			frac = f(frac * f(0.1));
			decimal = f(decimal + f((s.charCodeAt(i) - 48) * frac));
			i++;
		}
	}
	let n = f(f(integer + decimal) * sign);
	if (s[i] === 'e' || s[i] === 'E') {
		i++;
		let es = 1;
		if (s[i] === '+') i++;
		else if (s[i] === '-') {
			es = -1;
			i++;
		}
		let e = 0;
		while (isDigit(s[i])) e = f(f(e * 10) + (s.charCodeAt(i++) - 48));
		if (e) n = f(n * f(10 ** (es * e)));
	}
	return n;
}
/**
 * 座標の数を、ブラウザが読んだ値（float）が変わらない、いちばん短い書き方にする（例: 25.833499563671428 → 25.8335）。
 * 図の形はブラウザの中では float なので、見た目は1ピクセルも変わらない。上の svgFloat（Chrome・Safari の読み方）と、
 * 正しく丸めた float（ほかの読み方）の両方で、元と同じ値になる書き方だけを使う
 */
function shortNumber(t: string): string {
	if (t.length <= 6) return t;
	const v = Number(t);
	if (!Number.isFinite(v)) return t;
	const [a, b] = [svgFloat(t), Math.fround(v)];
	for (let p = 1; p <= 17; p++) {
		const c = String(Number(v.toPrecision(p)));
		if (c.length >= t.length) break;
		if (svgFloat(c) === a && Math.fround(Number(c)) === b) return c;
	}
	return t;
}
/**
 * 短くする属性: ブラウザが SVG の数の読み方（svgFloat）で読む、形の属性（d と points）だけ。
 * 長さの属性（x・cx・r・width など）は変えない。Chrome は長さを CSS の数（double）のまま持って計算するので、
 * float が同じでも、元と違う数にすると1ピクセルの色が少し変わることがあった（4th006・dnk001。ピクセルを比べて確かめた）。
 * CSS として読む属性（stroke-width など）と、アニメーションが文字のまま読み書きする data-* と transform も変えない
 */
const SHORT_ATTRS = new Set(['d', 'points']);
const shortNumbers = (svg: string) =>
	svg.replace(/<[a-zA-Z][^>]*>/g, (tag) =>
		tag.replace(/ ([a-zA-Z][\w-]*)="([^"]*)"/g, (m, k: string, v: string) => (SHORT_ATTRS.has(k) ? ` ${k}="${v.replace(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g, shortNumber)}"` : m)),
	);

/** コマ（CourtFrame.astro の svg.frame）を探す */
const FRAME_RE = /<svg\b[^>]*\bclass="court-svg frame"[^>]*>[\s\S]*?<\/svg>/g;

/**
 * HTML の中のアニメーションの手（svg.frame）を小さくする。コマのほかの部分は変えない。
 * 印の元にするコマは、この HTML の中のコマ（文書の順に数える）。ページでは同じ範囲（data-frame-pack を付けた要素の中）で戻す（unpackScope）。
 * 範囲は、ふつうは図1つ（Court.astro）。派生形ごとの図は、図どうしでほとんど同じなので、派生形の図をまとめて1つの範囲にする（DrillDetail.astro）。
 * 見えない svg（つやなどの定義）は、最初のコマのすぐ前（最初の図の中）に足す
 */
export function packFrames(html: string): string {
	const frames = html.match(FRAME_RE) ?? [];
	if (frames.length < 2) return html;
	const { frames: f2, defs } = shareDefs(frames.map(shortNumbers));
	const out = dedupe(f2);
	let k = 0;
	// 見えない svg は最初のコマのすぐ前に置く（ページを読み込む途中でも、コマより先に定義があるように）
	return html.replace(FRAME_RE, () => (k === 0 ? defs : '') + out[k++]);
}

/** 図の枠（courtPlaceholder）に残す、コートの地の部分（コマの svg の直下の要素の class の最初の語） */
const GROUND = new Set(['apron', 'surface', 'kitchen', 'lines', 'net']);
/** 横から見た図（g.side）の中で、図の枠に残す地の部分 */
const SIDE_GROUND = new Set(['side-panel', 'side-ground', 'side-net']);

/**
 * 書き出した図（Court.astro の figure.court）を、あとで中身を差し替える「図の枠」にする（トップページのカルーセルの2枚目から。
 * 書き手の指示 2026-12-03: トップページの初期表示を速く。1枚目のほかは遅延読み込みでよい）。
 * - 大きさは図と同じにする（差し替えたときにカードの幅や高さが変わらないように）。図の外側（コマのバー・点の目盛り）はそのまま残し、
 *   最初のコマの svg（viewBox と class）も残す。中身はコートの地（面・キッチン・線・ネットと、横から見た図の枠・地面・ネット）だけにする。
 *   人・球・線の名前・ほかのコマ・つやなどの定義は書き出さない（その分、トップページの HTML が小さくなる）。
 * - data-court-anim を data-court-later に替える（court-anim.ts が、この枠を図として準備しないように）。
 */
export function courtPlaceholder(figure: string): string {
	let first = true;
	return figure
		.replace(/<span class="court-defs"[^>]*>[\s\S]*?<\/span>/, '')
		.replace(FRAME_RE, (svg) => {
			if (!first) return '';
			first = false;
			const root = parseSvg(svg);
			const cls = (n: Node) => n.open.match(/\bclass="([^"\s]*)/)?.[1] ?? '';
			const keep = root.children.flatMap((n) => {
				if (typeof n === 'string') return [];
				if (GROUND.has(cls(n))) return [html(n)];
				if (cls(n) === 'side') {
					const ground = n.children.filter((c): c is Node => typeof c !== 'string' && SIDE_GROUND.has(cls(c)));
					return [n.open + ground.map(html).join('') + n.close];
				}
				return [];
			});
			return root.open + keep.join('') + root.close;
		})
		.replace(' data-court-anim', ' data-court-later')
		.replace(' data-frame-pack=""', '')
		.replace(' data-frame-pack', '');
}

/**
 * packFrames の印を、前のコマの要素の写しに戻す。コマを文書の順に戻し、戻し終えたコマの要素を文書の順に覚えて、あとのコマの印の元にする
 */
function unpackFrames(frames: Element[]) {
	const lists: Element[][] = [];
	frames.forEach((f, k) => {
		f.querySelectorAll('[data-dup]').forEach((ph) => {
			const [fi, ei] = (ph.getAttribute('data-dup') ?? '').split('.').map(Number);
			const src = lists[fi]?.[ei];
			if (src) ph.replaceWith(src.cloneNode(true));
		});
		lists[k] = [...f.querySelectorAll('*')];
	});
}
const unpacked = new WeakSet<Element>();
/**
 * 図（[data-court-anim]）を動かす前に呼ぶ（court-anim.ts の setup の最初）。図を含む範囲（data-frame-pack）の印を、範囲ごとに1回だけ戻す。
 * 派生形の図をまとめた範囲では、ほかの派生形の図のコマも元になるので、範囲の中の全部のコマを一度に戻す
 */
export function unpackScope(root: Element) {
	const scope = root.closest('[data-frame-pack]');
	if (!scope || unpacked.has(scope)) return;
	unpacked.add(scope);
	unpackFrames([...scope.querySelectorAll('svg.frame')]);
}
