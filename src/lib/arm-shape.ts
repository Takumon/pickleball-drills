import { bendSide, solveElbow } from './arm-ik';
import { consolidatedMatrix, getAttr, setAttr } from './attr-store';

/**
 * 腕の形: 関節から関節まで、太さが変わる台形（元の太さ w1 → 先の太さ w2）の path。
 * 上腕は肩 約9.5cm → ひじ 約7.5cm、前腕はひじ 約8cm → 手首 約5.5cm（日本人成人男性の平均的な周りの長さから。
 * 線の丸い端は使わず、ひじは丸（.side-elbow）でつなぐ）
 */
export function taper(x1: number, y1: number, x2: number, y2: number, w1: number, w2: number): string {
	const dx = x2 - x1;
	const dy = y2 - y1;
	const l = Math.hypot(dx, dy) || 1e-6;
	const nx = -dy / l;
	const ny = dx / l;
	const f = (v: number) => +v.toFixed(3);
	const p = [
		[x1 + (nx * w1) / 2, y1 + (ny * w1) / 2],
		[x2 + (nx * w2) / 2, y2 + (ny * w2) / 2],
		[x2 - (nx * w2) / 2, y2 - (ny * w2) / 2],
		[x1 - (nx * w1) / 2, y1 - (ny * w1) / 2],
	];
	return `M${p.map((q) => q.map(f).join(' ')).join(' L')} Z`;
}

/** 横から見た人の腕の形を、データを持つ線（.side-upperarm・.side-arm）の今の位置に合わせる。打つ動きで線を動かしたあとに呼ぶ */
export function syncArm(side: Element | null | undefined) {
	if (!side) return;
	const pairs: [string, string][] = [
		['.side-upperarm', '.side-upperarm-shape'],
		['.side-arm', '.side-forearm-shape'],
	];
	for (const [lineSel, shapeSel] of pairs) {
		const line = side.querySelector<SVGLineElement>(lineSel);
		const shape = side.querySelector<SVGPathElement>(shapeSel);
		if (!line || !shape) continue;
		const n = (a: string) => Number(getAttr(line, a));
		setAttr(shape, 'd', taper(n('x1'), n('y1'), n('x2'), n('y2'), Number(shape.dataset.w1), Number(shape.dataset.w2)));
	}
	const up = side.querySelector<SVGLineElement>('.side-upperarm');
	const elbow = side.querySelector<SVGCircleElement>('.side-elbow');
	if (up && elbow) {
		setAttr(elbow, 'cx', getAttr(up, 'x2') ?? '0');
		setAttr(elbow, 'cy', getAttr(up, 'y2') ?? '0');
	}
	syncLeftArm(side);
}

/**
 * 両手でパドルを持つ人（ダブルバックハンド。書き手 2026-12-01）の左腕（横から見た図）。左手は右手のすぐ上（パドルの側）のグリップを握る。
 * 左手の位置は、右手からグリップの上の端（面の始まり）へ LEFT_HAND_ALONG の所。左肩は右肩から shoulderShift（図の座標。data-shift の [横, 縦]）だけずらす
 * （両手のバックでは上体を左へひねるので、横から見ると左肩は右肩より少し後ろに見える）。上腕と前腕の長さは右腕と同じで、ひじは右腕と同じ側に曲げる。
 * 右腕とパドルの位置から決まるので、打つ動き・ホームポジション・手の切り替わりのどこで右腕が動いても、左手はグリップから離れない
 */
export const LEFT_HAND_ALONG = 0.9;
/** 横から見た図で、左肩を右肩より後ろに置く量（ft。約10cm）。両手のバックでは上体を左へひねるので、横から見ると左肩は右肩より少し後ろに見える。6cm では左腕がほとんど右腕に隠れた */
export const LEFT_SHOULDER_BACK_FT = 0.35;
export function leftArm(
	shoulder: [number, number],
	elbow: [number, number],
	hand: [number, number],
	gripEnd: [number, number],
	shift: [number, number],
) {
	const upper = Math.hypot(elbow[0] - shoulder[0], elbow[1] - shoulder[1]);
	const lower = Math.hypot(hand[0] - elbow[0], hand[1] - elbow[1]);
	const s2: [number, number] = [shoulder[0] + shift[0], shoulder[1] + shift[1]];
	const h2: [number, number] = [hand[0] + (gripEnd[0] - hand[0]) * LEFT_HAND_ALONG, hand[1] + (gripEnd[1] - hand[1]) * LEFT_HAND_ALONG];
	const side = bendSide(shoulder[0], shoulder[1], elbow[0], elbow[1], hand[0], hand[1]);
	const e2 = solveElbow(s2[0], s2[1], h2[0], h2[1], upper, lower, side);
	return { shoulder: s2, elbow: e2, hand: h2 };
}
/**
 * 線の両端に、その線の transform（打つ動きでパドルを動かした分）を当てた座標。
 * transform は DOM の consolidate で読む（前と同じ。読んだあとも transform をそのまま描くので、中の変換のまとまり方も前と同じにする。lib/attr-store.ts）
 */
function lineEnds(el: SVGLineElement): [[number, number], [number, number]] {
	const n = (a: string) => Number(getAttr(el, a));
	const pts: [number, number][] = [
		[n('x1'), n('y1')],
		[n('x2'), n('y2')],
	];
	const m = consolidatedMatrix(el);
	const f = m ? pts.map(([x, y]) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f] as [number, number]) : pts;
	return [f[0], f[1]];
}
/** 横から見た人の左腕（.side-arm2 のまとまりと .side-hand2）を、右腕の線とグリップの今の位置に合わせる。左腕を描かない人には何もしない */
function syncLeftArm(side: Element) {
	const g2 = side.querySelector<SVGGElement>('.side-arm2');
	const up = side.querySelector<SVGLineElement>('.side-upperarm');
	const fore = side.querySelector<SVGLineElement>('.side-arm');
	const grip = side.querySelector<SVGLineElement>('.side-grip');
	if (!g2 || !up || !fore || !grip) return;
	const n = (el: Element, a: string) => Number(getAttr(el, a));
	const shift = (g2.dataset.shift ?? '0,0').split(',').map(Number) as [number, number];
	const a = leftArm([n(up, 'x1'), n(up, 'y1')], [n(up, 'x2'), n(up, 'y2')], [n(fore, 'x2'), n(fore, 'y2')], lineEnds(grip)[1], shift);
	const u = g2.querySelector<SVGPathElement>('.side-upperarm2-shape');
	const f = g2.querySelector<SVGPathElement>('.side-forearm2-shape');
	const e = g2.querySelector<SVGCircleElement>('.side-elbow2');
	const h = side.querySelector<SVGCircleElement>('.side-hand2');
	if (u) setAttr(u, 'd', taper(...a.shoulder, ...a.elbow, Number(u.dataset.w1), Number(u.dataset.w2)));
	if (f) setAttr(f, 'd', taper(...a.elbow, ...a.hand, Number(f.dataset.w1), Number(f.dataset.w2)));
	if (e) {
		setAttr(e, 'cx', String(a.elbow[0]));
		setAttr(e, 'cy', String(a.elbow[1]));
	}
	if (h) {
		setAttr(h, 'cx', String(a.hand[0]));
		setAttr(h, 'cy', String(a.hand[1]));
	}
}
