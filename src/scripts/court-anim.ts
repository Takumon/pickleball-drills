import { swingPath, flickLines } from '../lib/swing-path';
import { syncArm } from '../lib/arm-shape';
import { BLEND_MS, baseValue, blendGroup, forgetHome, keepBase, restoreBase, sideBlender, snapshotGroup, snapshotSide, towardHome } from '../lib/side-blend';
import { homePoseAt, sideFigure, type PoseAngles, type SideFigure, type SideFigureInput } from '../lib/side-figure';
import { fitPoses, mixPose, renderSide } from '../lib/side-render';
import { arcLerp, bendSide, clampReach, limitShoulder, solveElbow } from '../lib/arm-ik';
import { JOINT_RANGES } from '../lib/joint-range';
import { baseShot, keyPoseOf, SWING_TIMING, WAIST_FT, WRIST_CASE_DEFAULT, WRIST_CASES, WRIST_COMPARE, wristCaseNow, wristCompareOn } from '../config/court';
/**
 * コート図のアニメーション。場面（.frame）を1つずつ表示し、
 * 打球はボールを線に沿って動かし（線も伸ばして描く）、人の動きは人を移動先まで動かす。
 */
const SHOT_MS = 900;
/** 打つ前に一度弾ませる球（data-pre）で、弾んでから打点まで上がる時間（ミリ秒） */
const PRE_MS = 800;
/** そのうち、手から落としたボールが地面に着くまでの時間と、落とす手の高さ（ft） */
const PRE_DROP_MS = 420;
const HAND_FT = 3;
/**
 * トラップ（相手から来た球を面で受けて、ほんの少し上げる）: 受けた高さから POP_FT だけ上がってから落ちる。
 * 前の手の終わり（球が届いたパドルの位置と高さ）から途切れずにつながるようにする
 */
const TRAP_POP_FT = 0.8;
const TRAP_DROP_MS = 620;
/** 弾んでから打点まで上がる時間 */
const PRE_RISE_MS = PRE_MS - PRE_DROP_MS;
/** 受けた高さ h0 から pop だけ上がって地面（0）に落ちる放物線（u: 0〜1） */
/** ボレーのトラップ: 受けた高さ h0 から pop だけ上がって、打つ高さ h1 まで落ちる放物線（弾ませない） */
const popTo = (h0: number, pop: number, h1: number) => {
	const a = 2 * pop + Math.sqrt(Math.max(0, 4 * pop * pop + 4 * pop * (h0 - h1)));
	const b = h0 + a - h1;
	return (u: number) => h0 + a * u - b * u * u;
};
const popArc = (h0: number, pop: number) => {
	const a = 2 * pop + Math.sqrt(4 * pop * pop + 4 * pop * h0);
	const b = h0 + a;
	return (u: number) => Math.max(0, h0 + a * u - b * u * u);
};
/** ボールの大きさ（高さ 1ft あたり）。高さそのものは右の帯（横から見た図）で見せる */
const BALL_R_GROUND = 0.6;
const BALL_R_PER_FT = 0.05;
const BALL_R_MAX = 1;
const PAUSE_MS = 700;
const LOOP_PAUSE_MS = 1600;
/**
 * 打つ動き（config/court.ts の shotSwing。data-swing = 振りかぶり[上,前],振り抜き[上,前]）:
 * 相手の球が飛んでくる手の後半（PREP_FROM から）に振りかぶり、打つ手で振りかぶり → 打つ所 → 振り抜きと SWING_MS で振り、
 * RETURN_MS で元の構えへ戻る。ボールは、パドルが打つ所を通る瞬間に飛び出す。SWING_SCALE を 0 にすると打つ動きはなくなる（振りの大きさ・腕を回す角度・決めのポーズのどれも）
 */
const SWING_SCALE: number = 1;
/** 振る時間・振り抜いた形で少し止める時間（フォロースルーが見えるように）・構えへ戻る時間。値は config/court.ts の SWING_TIMING */
const SWING_MS = SWING_TIMING.swing;
const HOLD_MS = SWING_TIMING.hold;
const RETURN_MS = SWING_TIMING.ret;
const PREP_FROM = 0.55;
/**
 * 打っていない間、上から見た人をボールへ向ける（書き手と決めた 2026-11-29。全部の図に共通）。
 * 打ったあとの基本の位置では、パドルはずっとフォアの構えのままではなく、ボールを指している。体もボールへ向けておくのがセオリー。
 * TRACK_BACK_FROM: 次の手で打つ人が、元の構えへ戻り始める時刻（球が飛ぶ時間の割合）。TRACK_DEG_PER_MS: 向ける先が変わったときに回す速さの上限
 */
const TRACK_BACK_FROM = 0.4;
const TRACK_DEG_PER_MS = 0.4;
/** 上体をボールへ向ける角度の上限（前から左右へ）。足はネットと平行のまま、上体をひねって球を体の前に置く */
const TRACK_TORSO_MAX_DEG = 60;
/** パドルの先を向ける向きの上限（前から左右へ）。これより後ろの球（頭の上を越えたロブなど）は、真横を指して待つ（腕を背中へ回さない） */
const TRACK_PADDLE_MAX_DEG = 90;
/** 肩からこれより近い球は、向きが定まらないので、向きを変えずに待つ（ft） */
const TRACK_NEAR_FT = 1;
/** 振りの間に手を伸ばせる量（腕の長さとの比）。0.93 でひじは約 135° */
const REACH_RATIO = 0.93;
const easeInOut = (u: number) => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2);
/**
 * 打っていない人がボールへ向く重み（0 = 元の構え、1 = ボールへ向く）。s: 打つ人の振り始めからの時間（ms）、t: 球が飛ぶ時間の割合。
 * この手で打つ人（hitter）は振り終わってから 0 → 1、次の手で打つ人（prep）は TRACK_BACK_FROM から 1 → 0。両方なら小さいほう。
 * 上から見た図でボールを指す重みと、横から見た図でホームポジションに寄せる重みは、この同じ値を使う（2つの図で切り替わる時刻をそろえる）
 */
const trackWeight = (hitter: boolean, prep: boolean, s: number, t: number) => {
	const ease = (x: number) => easeInOut(Math.max(0, Math.min(1, x)));
	return Math.min(hitter ? ease((s - SWING_MS - HOLD_MS) / RETURN_MS) : 1, prep ? 1 - ease((t - TRACK_BACK_FROM) / (1 - TRACK_BACK_FROM)) : 1);
};
const easeInv = (c: number) => (c < 0.5 ? Math.sqrt(c / 2) : 1 - Math.sqrt((1 - c) / 2));
type Vec = [number, number];
type Vec3 = [number, number, number];
const REST: Vec3 = [0, 0, 0];
/** 次の手の球の振りかぶりを、今の手の止まった形から始める点（hitterRig の base。形は REST と同じで、別のもの） */
const HERE: Vec3 = [0, 0, 0];
/** 打ったあとに戻る形を、次の手の止まった形にする点（hitterRig の base を mode 'home' で使うとき。形は REST と同じで、別のもの） */
const NEXT: Vec3 = [0, 0, 0];
/** 線を引き直す（元の端を data-o* に覚えておき、restoreLine で戻す）。3次元で動かすフリックで使う */
function setLine(el: SVGLineElement, [x1, y1, x2, y2]: number[]) {
	if (el.dataset.ox1 === undefined) for (const k of ['x1', 'y1', 'x2', 'y2']) el.dataset[`o${k}`] = el.getAttribute(k) ?? '0';
	el.removeAttribute('transform');
	el.setAttribute('x1', String(x1));
	el.setAttribute('y1', String(y1));
	el.setAttribute('x2', String(x2));
	el.setAttribute('y2', String(y2));
}
function restoreLine(el: Element) {
	const d = (el as SVGElement).dataset;
	if (d.ox1 === undefined) return;
	for (const k of ['x1', 'y1', 'x2', 'y2']) el.setAttribute(k, d[`o${k}`]!);
	for (const k of ['ox1', 'oy1', 'ox2', 'oy2']) delete d[k];
}
/** 上から見た1人の腕とパドルの線の端を、体の中心からの距離で覚える（パドルは打つ動きで動かした分も足す） */
function topOf(g: Element) {
	const body = g.querySelector('circle.body');
	const arm = g.querySelector('.arm');
	const paddle = g.querySelector('.paddle');
	if (!body || !arm || !paddle) return undefined;
	const c = [Number(body.getAttribute('cx')), Number(body.getAttribute('cy'))];
	const m = paddle.getAttribute('transform')?.match(/translate\(([-\d.e]+)[ ,]+([-\d.e]+)\)/);
	const t = m ? [Number(m[1]), Number(m[2])] : [0, 0];
	const ends = (el: Element, d = [0, 0]) => ['x1', 'y1', 'x2', 'y2'].map((k, i) => Number(el.getAttribute(k)) + d[i % 2] - c[i % 2]);
	return { c, arm: ends(arm), paddle: ends(paddle, t) };
}
type TopSnap = Map<string, NonNullable<ReturnType<typeof topOf>>>;
function snapshotTop(frame: Element): TopSnap {
	const snap: TopSnap = new Map();
	for (const g of frame.querySelectorAll<SVGGElement>('[data-player-id]')) {
		const s = topOf(g);
		if (s) snap.set(g.dataset.playerId ?? '', s);
	}
	return snap;
}
/**
 * 上から見た人の構えが手の切り替わりで変わるとき（フォアの構えからバックの構えへなど）、前の手の終わりの腕とパドルから、
 * この手の形へ BLEND_MS かけてつなぐ（横から見た図と同じ決まり: 切り替わりでパドルや腕が跳ばないように。2026-11-29 に足した）。
 * この手で打つ人（hitters: id → 混ぜ終える時間 ms）は、打つ動きが毎こま腕とパドルを動かすので、構えの差（前の手の終わり − この手の初め）
 * だけを、打つ動きの上に足して減らしていき、打つ前に混ぜ終える（ループで最初の手へ戻るとき、最後の手をバックで打った人が
 * 最初の手をフォアで打つと、パドルの先が1こまで約3.5ft 跳んでいた）。返す関数は ms を受け取り、混ぜ終えたら true
 */
function topBlender(frame: Element, prev: TopSnap, hitters: Map<string, number>) {
	const items: { el: SVGLineElement; from: number[]; to: number[] }[] = [];
	const hits: { arm: SVGLineElement; paddle: SVGLineElement; arm0: number[]; paddle0: number[]; dArm: number[]; dPaddle: number[]; ms: number }[] = [];
	for (const g of frame.querySelectorAll<SVGGElement>('[data-player-id]')) {
		const id = g.dataset.playerId ?? '';
		const old = prev.get(id);
		const now = topOf(g);
		if (!old || !now) continue;
		const c = now.c;
		const same = (k: 'arm' | 'paddle') => old[k].every((v, i) => Math.abs(v - now[k][i]) < 0.05);
		if (hitters.has(id)) {
			if (same('arm') && same('paddle')) continue;
			const arm = g.querySelector<SVGLineElement>('.arm')!;
			const paddle = g.querySelector<SVGLineElement>('.paddle')!;
			const ends = (el: Element) => ['x1', 'y1', 'x2', 'y2'].map((k) => Number(el.getAttribute(k)));
			hits.push({
				arm,
				paddle,
				// 腕の手の先は、打つ動きが「元の端（data-x2）＋パドルを動かした分」に置き直すので、元の端から足す
				arm0: ['x1', 'y1', 'x2', 'y2'].map((k) => Number(arm.dataset[k] ?? arm.getAttribute(k))),
				paddle0: ends(paddle),
				dArm: old.arm.map((v, i) => v - now.arm[i]),
				dPaddle: old.paddle.map((v, i) => v - now.paddle[i]),
				ms: Math.max(1, Math.min(BLEND_MS, hitters.get(id) ?? BLEND_MS)),
			});
			continue;
		}
		for (const k of ['arm', 'paddle'] as const) {
			if (same(k)) continue;
			items.push({ el: g.querySelector<SVGLineElement>(`.${k}`)!, from: old[k].map((v, i) => v + c[i % 2]), to: now[k].map((v, i) => v + c[i % 2]) });
		}
	}
	const eased = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
	return (ms: number) => {
		const t = Math.min(1, ms / BLEND_MS);
		const e = eased(t);
		for (const it of items) {
			if (t >= 1) restoreLine(it.el);
			else setLine(it.el, it.from.map((v, i) => v + (it.to[i] - v) * e));
		}
		let all = t >= 1;
		for (const h of hits) {
			const th = Math.min(1, ms / h.ms);
			const left = 1 - eased(th);
			if (th < 1) all = false;
			const m = h.paddle.getAttribute('transform')?.match(/translate\(([-\d.e]+)[ ,]+([-\d.e]+)\)/);
			const tr = m ? [Number(m[1]), Number(m[2])] : [0, 0];
			['x1', 'y1', 'x2', 'y2'].forEach((k, i) => {
				h.paddle.setAttribute(k, String(h.paddle0[i] + h.dPaddle[i] * left));
				h.arm.setAttribute(k, String(h.arm0[i] + (i >= 2 ? tr[i % 2] : 0) + h.dArm[i] * left));
			});
		}
		return all;
	};
}
/**
 * 打つ人のパドルと腕を、打つ所からのずれ [上へ, 前へ]（ft）だけ動かす道具。上から見た図は前へのずれだけを、打球の向きに動かす。
 * 横から見た図は、手を肩を中心にした弧で動かし、パドルを手のまわりに回し、腕は長さを変えずに曲げ直す
 */
function hitterRig(frame: SVGSVGElement, ball: SVGPathElement, base?: SVGGElement | null, mode: 'prep' | 'home' = 'prep') {
	const id = ball.dataset.hitter;
	if (!id) return undefined;
	const g = frame.querySelector<SVGGElement>(`[data-player-id="${id}"]`);
	const paddle = g?.querySelector<SVGLineElement>('.paddle');
	const arm = g?.querySelector<SVGLineElement>('.arm');
	if (!paddle || !arm) return undefined;
	const side = frame.querySelector<SVGGElement>(`[data-side-player="${id}"]`);
	// 決めのポーズ（data-keyposes）がある打ち方は、関節の角度のあいだを動かす（案A）
	if (ball.dataset.keyposes && side?.dataset.poseInput) return poseRig(ball, paddle, arm, side);
	// 横から見た図: パドル（グリップと面）は手のまわりに回し、手は動かすだけ
	const sidePaddle = side ? [...side.querySelectorAll<SVGElement>('.side-paddle, .side-grip')] : [];
	const sideHand = side?.querySelector<SVGCircleElement>('.side-hand');
	const hx = Number(sideHand?.getAttribute('cx') ?? 0);
	const hy = Number(sideHand?.getAttribute('cy') ?? 0);
	const forearm = side?.querySelector<SVGLineElement>('.side-arm');
	const upperArm = side?.querySelector<SVGLineElement>('.side-upperarm');
	// 3次元で動かす振り（フォアのフリック）: 横から見たグリップと面の線を、毎こま引き直す
	const lateral = ball.dataset.lateral !== undefined;
	const [latStart, latEnd, latBulge] = (ball.dataset.lateral ?? '-105,60').split(',').map(Number);
	// 振りの中でひじの曲げ方を変える（data-elbow-bend）・グリップが見える間（data-grip-front）。図の見方のカードと同じ
	const elbowBend = ball.dataset.elbowBend?.split(',').map(Number);
	const gripFront = ball.dataset.gripFront?.split(',').map(Number);
	const sideGrip = side?.querySelector<SVGLineElement>('.side-grip');
	const sideFace = side?.querySelector<SVGLineElement>('.side-paddle');
	const ftK = Number(sideFace?.getAttribute('stroke-width')) / 0.078 || 1;
	// 線の元の端を覚えておく（途中で止めても戻せるように）
	const keep = (el?: SVGLineElement | null) => {
		if (!el) return;
		for (const a of ['x1', 'y1', 'x2', 'y2']) el.dataset[a] ??= el.getAttribute(a) ?? '0';
	};
	[arm, forearm, upperArm].forEach(keep);
	const d = (el: SVGLineElement | null | undefined) => (el ? Math.hypot(Number(el.dataset.x2) - Number(el.dataset.x1), Number(el.dataset.y2) - Number(el.dataset.y1)) : 0);
	const armLen = { upper: d(upperArm), lower: d(forearm) };
	const n0 = (el: SVGLineElement | null | undefined, k: string) => Number(el?.dataset[k]);
	const armSide = bendSide(n0(upperArm, 'x1'), n0(upperArm, 'y1'), n0(upperArm, 'x2'), n0(upperArm, 'y2'), n0(forearm, 'x2'), n0(forearm, 'y2'));
	const len = ball.getTotalLength();
	const a = ball.getPointAtLength(0);
	const z = ball.getPointAtLength(Math.min(len, 3));
	const n = Math.hypot(z.x - a.x, z.y - a.y) || 1;
	const ux = (z.x - a.x) / n;
	const uy = (z.y - a.y) / n;
	const sideK = Number(frame.dataset.sideK) || 0.8;
	const v = (ball.dataset.swing ?? '0,-0.5,0.3,0.6,0,0').split(',').map((x) => Number(x) * SWING_SCALE);
	// [上へ, 前へ, パドルの回り（度）]
	let back: Vec3 = [v[0], v[1], v[4] ?? 0];
	let follow: Vec3 = [v[2], v[3], v[5] ?? 0];
	// 回る向き: 前から上へ（+）は、図ではネットの向きによって時計回りか反時計回りになる
	const turnSign = -Math.sign(uy || 1);
	const set = (el: SVGLineElement, k: 'x1' | 'y1' | 'x2' | 'y2', d: number) => el.setAttribute(k, String(Number(el.dataset[k]) + d));
	// 横から見た図の手の位置: 構えの手からのずれ（届かない所なら、届く所で止める）
	const sx0 = n0(upperArm, 'x1');
	const sy0 = n0(upperArm, 'y1');
	const rx = n0(forearm, 'x2');
	const ry = n0(forearm, 'y2');
	/**
	 * 次の手の球を打つ人の振りかぶり（base: 次の手の、同じ人の横から見た形）: 振りかぶりの手の位置とパドルの向きは、次の手の止まった形
	 * （その球の打つ所）から決める。今の手の止まった形は、別の打ち方・別の高さの形のことがある（ループで最初の手へ戻るとき、
	 * スピードアップを打った人が最初の手でディンクを打つなど）。その形に次の球の振りの値を当てると、手が肩の近くへ来て、
	 * ひじが畳まれすぎ、肩も後ろへ回りすぎていた（関節の可動域のチェックで分かった 2026-11-29）。
	 * 腕の形（肩から見た手の位置）とパドルの向き（今の形からの回り turn）だけを次の形に合わせ、肩は今の形のまま
	 * （体の形の違いは、手が切り替わるときの混ぜ（lib/side-blend.ts）がつなぐ）。肩から見た手の位置を合わせるので、関節の角度は次の形と同じになる
	 */
	const baseRig = (() => {
		if (!base || !side || base === side || ball.dataset.lateral !== undefined || ball.dataset.pivot) return undefined;
		const v = (g: Element, sel: string, a: string) => Number(baseValue(g, sel, a));
		const hx2 = sx0 + v(base, '.side-arm', 'x2') - v(base, '.side-upperarm', 'x1');
		const hy2 = sy0 + v(base, '.side-arm', 'y2') - v(base, '.side-upperarm', 'y1');
		const ang = (g: Element) => (Math.atan2(v(g, '.side-paddle', 'y2') - v(g, '.side-paddle', 'y1'), v(g, '.side-paddle', 'x2') - v(g, '.side-paddle', 'x1')) * 180) / Math.PI;
		const turn = ((((ang(base) - ang(side)) % 360) + 540) % 360) - 180;
		return [hx2, hy2, turn].every(Number.isFinite) ? { rx: hx2, ry: hy2, turn } : undefined;
	})();
	const rtx = baseRig?.rx ?? rx;
	const rty = baseRig?.ry ?? ry;
	// 手を伸ばせる所: 腕をいっぱいに伸ばさず、ひじが少し曲がった所まで（REACH_RATIO。テニスのフォアハンドの研究では、
	// 振りかぶりでひじ 120°、打つ所で 130〜140°）。構えのほうが遠ければ構えの所まで。
	// 次の形に合わせる（base）ときは、構えの所は、今の形と次の形を合わせる割合（w）で混ぜた所
	const dCur = Math.hypot(rx - sx0, ry - sy0);
	const dBase = Math.hypot(rtx - sx0, rty - sy0);
	const dAt = (w: number) => dCur + (dBase - dCur) * w;
	const reachAt = (w: number) => Math.max((armLen.upper + armLen.lower) * REACH_RATIO, dAt(w) + 1e-6);
	/**
	 * 手を肩に近づけられる所: ひじの曲げが可動域の上限（lib/joint-range.ts の JOINT_RANGES）になる距離まで。それより近い所へ動かすときは、
	 * 肩からの向きはそのままで、その距離まで離す（ひじが畳まれすぎないように。書き手と決めた 2026-11-29: 範囲から外れる関節は
	 * 隣の関節で吸収する）。構え（打つ所の形）のほうが近ければ構えの所まで（打つ瞬間の形は変えない）
	 */
	const elbowMax = JOINT_RANGES.elbow.max;
	const nearMax = Math.sqrt(armLen.upper ** 2 + armLen.lower ** 2 - 2 * armLen.upper * armLen.lower * Math.cos(((180 - elbowMax) * Math.PI) / 180));
	const nearAt = (w: number) => Math.min(nearMax, dAt(w) - 1e-6);
	// 手首の角度（lib/joint-range.ts と同じ測り方: 前腕の延長に対するパドルの向き。掌屈 +・背屈 −）。rot はパドルを手のまわりに回した角度（度）
	const front = Math.sign(uy || 1);
	const fromDown = (vx: number, vy: number) => (Math.atan2(vy * front, -vx) * 180) / Math.PI;
	const pad0 = ['x1', 'y1', 'x2', 'y2'].map((a) => Number(side ? baseValue(side, '.side-paddle', a) : NaN));
	const wristAt = (hx2: number, hy2: number, rot: number) => {
		if (!pad0.every(Number.isFinite)) return 0;
		const [ex, ey] = solveElbow(sx0, sy0, hx2, hy2, armLen.upper, armLen.lower, armSide);
		const q = (rot * Math.PI) / 180;
		const [vx, vy] = [pad0[2] - pad0[0], pad0[3] - pad0[1]];
		const pad = fromDown(vx * Math.cos(q) - vy * Math.sin(q), vx * Math.sin(q) + vy * Math.cos(q));
		return ((((pad - fromDown(hx2 - ex, hy2 - ey)) % 360) + 540) % 360) - 180;
	};
	const { min: wMin, max: wMax } = JOINT_RANGES.wrist;
	/**
	 * 手を肩から離す（ひじが畳まれすぎるとき）: ひじの曲げが可動域の上限（lib/joint-range.ts）になる距離まで離し、それでも手首が範囲
	 * （1° 内側）から外れるときは、同じ向きにもう少し離す（ひじを伸ばして前腕の向きを変え、手首の曲げを吸収する）。離すほど手首が
	 * 範囲に近づく間だけ離す。手が肩に近すぎない所では何もしない
	 */
	const wristOver = (w: number) => Math.max(0, wMin + 1 - w, w - (wMax - 1));
	const keepOff = ([x, y]: [number, number], rot: number, w: number): [number, number] => {
		const near = nearAt(w);
		const reach = reachAt(w);
		const d = Math.hypot(x - sx0, y - sy0);
		if (d >= near || d < 1e-6) return [x, y];
		const at = (r: number): [number, number] => [sx0 + ((x - sx0) / d) * r, sy0 + ((y - sy0) / d) * r];
		let r = near;
		let over = wristOver(wristAt(...at(r), rot));
		while (over > 0 && r < reach * 0.995) {
			const r2 = Math.min(reach * 0.995, r + 0.02);
			const o2 = wristOver(wristAt(...at(r2), rot));
			if (o2 >= over) break;
			[r, over] = [r2, o2];
		}
		return at(r);
	};
	// 次の形に合わせる割合。振りかぶり（mode 'prep'）: 振りかぶり始めの点（HERE: 今の止まった形）は 0、ほかの点は 1（今の形から、次の形の振りかぶりへ動く）。
	// 打ったあと（mode 'home'。ループの最後の手で打ち、最初の手でまた打つ人）: 戻る点（NEXT）だけ 1。振りと打つ瞬間は今の形のまま、
	// 振り抜いたあと、最初の手の止まった形へ戻る（今の形の止まった形へ戻ると、別の打ち方の構え（スピードアップの打つ瞬間など）が見えるため）
	const baseW = (v: Vec3) => (!baseRig ? 0 : mode === 'home' ? (v === NEXT ? 1 : 0) : v !== HERE ? 1 : 0);
	const handAt = (v: Vec3): [number, number] => {
		const [up, fwd] = v;
		const w = baseW(v);
		return clampReach(sx0, sy0, rx + (rtx - rx) * w + up * sideK, ry + (rty - ry) * w + Math.sign(uy) * fwd, reachAt(w));
	};
	/**
	 * 関節を軸に回す振り（data-pivot）: 腕とパドルを1つのかたまりとして、肩（ロールボレー）かひじ（フリック）のまわりに回す。
	 * 手首の角度は変えない（パドルの回りは、腕の回りと同じ）。振りかぶりと振り抜きは、回す角度（turn）だけで決まる
	 */
	const pivot = ball.dataset.pivot;
	// まっすぐ押し出す振り（data-straight）
	const straight = ball.dataset.straight !== undefined;
	const pcx = pivot === 'elbow' ? n0(upperArm, 'x2') : sx0;
	const pcy = pivot === 'elbow' ? n0(upperArm, 'y2') : sy0;
	if (pivot && forearm && upperArm) {
		// 腕を回す角度（data-pivot-turn。なければパドルと同じ）
		const arm = (ball.dataset.pivotTurn ?? '').split(',').map((x) => Number(x) * SWING_SCALE);
		const turned = (deg: number, armDeg: number): Vec3 => {
			const a = (turnSign * armDeg * Math.PI) / 180;
			const x = pcx + (rx - pcx) * Math.cos(a) - (ry - pcy) * Math.sin(a);
			const y = pcy + (rx - pcx) * Math.sin(a) + (ry - pcy) * Math.cos(a);
			return [(x - rx) / sideK, (y - ry) * Math.sign(uy || 1), deg];
		};
		back = turned(back[2], arm.length === 2 ? arm[0] : back[2]);
		follow = turned(follow[2], arm.length === 2 ? arm[1] : follow[2]);
	}
	/**
	 * 打つ所からのずれ p → q の途中（t）の形にする。上から見た図は前へのずれをまっすぐ、
	 * 横から見た図は手を肩を中心にした弧で動かす（lib/arm-ik.ts の arcLerp。ひじが急に曲がらないように）
	 */
	// パドルを手のまわりに回す角度（図の向き。次の形に合わせるときは、その形のパドルの向きへの回りも足す）
	const rotAt = (p: Vec3, q: Vec3, t: number) => turnSign * (p[2] + (q[2] - p[2]) * t) + (baseRig ? baseRig.turn * (baseW(p) + (baseW(q) - baseW(p)) * t) : 0);
	const apply = (p: Vec3, q: Vec3 = p, t = 0) => {
		const fwd = p[1] + (q[1] - p[1]) * t;
		const turn = p[2] + (q[2] - p[2]) * t;
		const dx = ux * fwd;
		const dy = uy * fwd;
		paddle.setAttribute('transform', fwd ? `translate(${dx} ${dy})` : '');
		set(arm, 'x2', dx);
		set(arm, 'y2', dy);
		let sx = 0;
		let sy = 0;
		if (forearm && upperArm) {
			// 手は軸（関節を軸に回す振りはその関節、ほかは肩）を中心にした弧で動かす
			const a = handAt(p);
			const b = handAt(q);
			const path: [number, number] = straight ? [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] : arcLerp(pcx, pcy, a, b, t);
			const w = baseW(p) + (baseW(q) - baseW(p)) * t;
			const lim = limitShoulder(sx0, sy0, ...clampReach(sx0, sy0, ...path, reachAt(w)), Math.sign(uy || 1));
			// 3次元で動かす振り（フリック）は、ひじの曲げ方を振りの中で変える（elbowBend）ので、離す決まりを当てない
			const [cx, cy] = lateral ? lim : keepOff(lim, rotAt(p, q, t), w);
			sx = cx - rx;
			sy = cy - ry;
		}
		const rot = rotAt(p, q, t);
		if (lateral && sideGrip && sideFace) {
			const ln = flickLines(turn, hx + sx, hy + sy, ftK, Math.sign(uy || 1), latStart, latEnd, Number.isFinite(latBulge) ? latBulge : undefined);
			// 図の見方のカードと同じ描き方: 面の幅は描かず、パドルの軸の線（グリップとつながる。35% より短くしない）
			setLine(sideGrip, ln.gripAxis);
			setLine(sideFace, ln.axis);
			// パドルが手より手前の間（data-grip-front）は、手の上にパドルを描いてグリップを見せる
			const s01 = 0.5 + turn / 200;
			const front = !!gripFront && s01 >= gripFront[0] && s01 < gripFront[1];
			if (sideHand) {
				if (front && sideHand.compareDocumentPosition(sideGrip) & Node.DOCUMENT_POSITION_PRECEDING) sideGrip.before(sideHand);
				if (!front && sideHand.compareDocumentPosition(sideFace) & Node.DOCUMENT_POSITION_FOLLOWING) sideFace.after(sideHand);
			}
		} else {
			[sideGrip, sideFace].forEach((el) => el && restoreLine(el));
			if (sideHand && sideFace && sideHand.compareDocumentPosition(sideFace) & Node.DOCUMENT_POSITION_FOLLOWING) sideFace.after(sideHand);
			sidePaddle.forEach((el) => el.setAttribute('transform', sx || sy || rot ? `translate(${sx} ${sy}) rotate(${rot} ${hx} ${hy})` : ''));
		}
		sideHand?.setAttribute('transform', sx || sy ? `translate(${sx} ${sy})` : '');
		// 腕は、肩から動いた手まで、上腕と前腕の長さを変えずに曲げ直す
		if (forearm && upperArm) {
			const n = (el: SVGLineElement, k: string) => Number(el.dataset[k]);
			const hxx = n(forearm, 'x2') + sx;
			const hyy = n(forearm, 'y2') + sy;
			const bendS = Math.max(0, Math.min(1, 0.5 + turn / 200));
			const bend = lateral && elbowBend ? elbowBend[0] + (elbowBend[1] - elbowBend[0]) * bendS : 1;
			const [ex, ey] = solveElbow(n(upperArm, 'x1'), n(upperArm, 'y1'), hxx, hyy, armLen.upper, armLen.lower, armSide * bend);
			forearm.setAttribute('x2', String(hxx));
			forearm.setAttribute('y2', String(hyy));
			forearm.setAttribute('x1', String(ex));
			forearm.setAttribute('y1', String(ey));
			upperArm.setAttribute('x2', String(ex));
			upperArm.setAttribute('y2', String(ey));
			syncArm(side);
		}
	};
	// パドルが打つ所を通る時刻（振りの中の割合）: 振りかぶりと振り抜きの長さの比
	// 途中の点（data-swing の7つ目から、3つずつ）
	const via: Vec3[] = [];
	for (let i = 6; i + 2 < v.length; i += 3) via.push([v[i], v[i + 1], v[i + 2]]);
	const path = swingPath(back, follow, via);
	// ほかの球と同じ構えから打つ打ち方（data-setup）は、振りかぶった形が構え
	const setup = ball.dataset.setup !== undefined;
	// 構えから打つ打ち方（setup）は、球を待つ手の初めのうちに構え（back）へ移る。打ったあとは止まった形（REST）へ戻り、次の手の止まった形とつながる
	// 打ったあとは、どの打ち方も止まった形（REST）へ戻る。前は setup の打ち方は構え（back）へ戻していたが、フリックの振り抜き
	// （パドルの先が上）から、ヘッドを下げた構えへ戻ると、打ったあとにパドルが垂れ下がって見えた（書き手の指摘 2026-11-28）
	// 振り終わりで止める打ち方（data-hold。フリック）は、打ったあとも振り終わりの形のまま（手を戻さない）
	const hold = ball.dataset.hold !== undefined;
	return { apply, back, follow, contact: path.contact, at: path.at, home: hold ? follow : baseRig && mode === 'home' ? NEXT : REST, prepFrom: baseRig && mode === 'prep' ? HERE : REST, setup };
}
/**
 * 決めのポーズで動かす道具: 構え（ready）→ 引き切り（back）→ 打つ瞬間（contact）→ 振り抜き（finish）→ 構え の角度のあいだを混ぜ、
 * 毎コマ横から見た人を組み立て直す（lib/side-figure.ts の angles）。体の前後の位置は打つ瞬間のまま動かさない。
 * ほかの打ち方の道具と同じ形で使えるように、ポーズを点 [番号, 0, 0] で表す（0 = 打つ瞬間、1 = 引き切り、2 = 振り抜き、3 = 構え）
 */
function poseRig(ball: SVGPathElement, paddle: SVGLineElement, arm: SVGLineElement, side: SVGGElement) {
	const input = JSON.parse(side.dataset.poseInput!) as SideFigureInput;
	// ポーズは打つ高さに合わせる（fitPoses）
	const fit = fitPoses(input, JSON.parse(ball.dataset.keyposes!) as Record<'ready' | 'back' | 'contact' | 'finish', PoseAngles>);
	const poses = fit.poses;
	const contactFig = sideFigure({ ...input, angles: poses.contact, bodyBack: fit.bodyBack });
	const order = [poses.contact, poses.back, poses.finish, poses.ready];
	for (const a of ['x1', 'y1', 'x2', 'y2']) arm.dataset[a] ??= arm.getAttribute(a) ?? '0';
	const len = ball.getTotalLength();
	const a0 = ball.getPointAtLength(0);
	const z = ball.getPointAtLength(Math.min(len, 3));
	const n = Math.hypot(z.x - a0.x, z.y - a0.y) || 1;
	const ux = (z.x - a0.x) / n;
	const uy = (z.y - a0.y) / n;
	const at = (v: Vec3) => order[Math.round(v[0])] ?? poses.contact;
	// 構え（3）から引き始めるときは、そのとき描いてある形（止まった形や、別の打ち方の構え）からなめらかにつなぐ。
	// 形は引き始めの最初の呼び出しで覚える（道具を作った後に、ほかの道具が形を変えることがあるため）
	let restShape: Map<string, string> | undefined;
	const apply = (p: Vec3, q: Vec3 = p, t = 0) => {
		// 構えから動く途中だけ混ぜる（構えに止まっているとき・戻り終えたときは、構えそのものを描く）
		const leaving = Math.round(p[0]) === 3 && Math.round(q[0]) !== 3;
		if (leaving && !restShape) restShape = snapshotGroup(side);
		const fig = sideFigure({ ...input, angles: mixPose(at(p), at(q), t), bodyBack: fit.bodyBack });
		side.dataset.posed = '1';
		renderSide(side, fig);
		if (leaving && restShape) blendGroup(side, restShape, t);
		// 上から見た図: 手が打つ瞬間より前に出たぶんだけ、パドルを打球の向きへ動かす
		const fwd = (fig.hand.cy - contactFig.hand.cy) * Math.sign(uy || 1);
		paddle.setAttribute('transform', fwd ? `translate(${ux * fwd} ${uy * fwd})` : '');
		arm.setAttribute('x2', String(Number(arm.dataset.x2) + ux * fwd));
		arm.setAttribute('y2', String(Number(arm.dataset.y2) + uy * fwd));
	};
	// 振りを止める設定（SWING_SCALE = 0）では、打つ瞬間のポーズのまま動かさない
	if (SWING_SCALE === 0) order.splice(0, 4, poses.contact, poses.contact, poses.contact, poses.contact);
	const back: Vec3 = [1, 0, 0];
	// 振り抜きの点は 1.5（四捨五入で 2 = 振り抜き）。道のりの比で、打つ瞬間が振りの 40% の所に来る（図の見方のカードと同じ）
	const follow: Vec3 = [1.5, 0, 0];
	const path = swingPath(back, follow);
	return { apply, back, follow, contact: path.contact, at: path.at, home: [3, 0, 0] as Vec3, prepFrom: [3, 0, 0] as Vec3, setup: false };
}
type Rig = NonNullable<ReturnType<typeof hitterRig>>;
/** 手の位置の振り（shotSwing）だけで動かす打ち方か（決めのポーズ・3次元の振り・関節を軸に回す振りでない）。次の手の形に合わせる（hitterRig の base）のは、この打ち方だけ */
const plainSwing = (b: SVGPathElement) => !b.dataset.keyposes && b.dataset.lateral === undefined && !b.dataset.pivot;
/** 走るときの1歩の時間（ミリ秒） */
const RUN_STEP_MS = 260;
/** 走る人が後ろへ向きを変える割合（動きのはじめ）。この間に、ホームポジションから走る形へ移る */
const RUN_TURN = 0.15;
/**
 * ロブに下がって、弾んでから打つ人（data-run の動き）の横から見た形（書き手と決めた）:
 * 相手がロブを打ったら後ろ（ベースラインの側）へ向きを変え、まっすぐ走る（足を交互に出し、腕を振る。パドルは持ったまま）。
 * 着く少し前に、前足を一歩踏み込んで止まり、体をネットのほうへ向け直す（両足が前後に開き、前足に体重が乗る。オープンスタンスで前を向く）。
 * tm は動きの進み（0〜1）、ms は動き出してからの時間
 */
function runnerRig(side: SVGGElement) {
	const input = JSON.parse(side.dataset.poseInput!) as SideFigureInput;
	// 後ろを向いた形は、ネットの向きを逆にして描く（立つ位置を軸に左右が入れ替わる）
	const away: SideFigureInput = { ...input, toNet: -input.toNet };
	// 足: [ももの向き, ひざの曲げ]。前へ出す足はひざを伸ばし、後ろへ蹴った足はひざを曲げる
	// （後ろへ蹴った足のすねは、ほぼ水平まで。それより上げると、かかとがお尻に付くような形になる）
	const leg = (u: number): [number, number] => [30 * u, 20 + 30 * (0.5 - 0.5 * u)];
	const runFig = (ms: number) => {
		const sw = Math.sin((ms / RUN_STEP_MS) * Math.PI);
		return sideFigure({ ...away, bodyBack: 0, angles: { knee: 25, lean: 18, shoulder: 25 - 40 * sw, elbow: 85, paddle: 20 }, legs: { near: leg(sw), far: leg(-sw) } });
	};
	// 踏み込んだ形の腕は、次に打つ球（ドロップ）の引いた形に近づける（腕を下ろしてパドルを体の横で低く引く）。
	// 構えの形（パドルを前に立てる）で止めると、次の手で振りかぶるときにパドルが一気に動いて跳ぶ
	const stepFig = sideFigure({ ...input, bodyBack: 0, angles: { knee: 35, lean: 20, shoulder: -5, elbow: 20, paddle: -25 }, legs: { near: [28, 25], far: [-18, 12] } });
	// 向きを変える割合（はじめ）と、踏み込んで前を向き直り始める割合（おわり）
	const TURN = RUN_TURN;
	const STEP = 0.8;
	let fromShape: Map<string, string> | undefined;
	let runShape: Map<string, string> | undefined;
	return (tm: number, ms: number) => {
		if (tm <= 0) return;
		side.dataset.posed = '1';
		if (tm < TURN) {
			fromShape ??= snapshotGroup(side);
			renderSide(side, runFig(ms));
			blendGroup(side, fromShape, easeInOut(tm / TURN));
		} else if (tm < STEP) renderSide(side, runFig(ms));
		else if (tm < 1) {
			if (!runShape) {
				renderSide(side, runFig(ms));
				runShape = snapshotGroup(side);
			}
			renderSide(side, stepFig);
			blendGroup(side, runShape, easeInOut((tm - STEP) / (1 - STEP)));
		} else renderSide(side, stepFig);
	};
}
/**
 * 打つ手の中の時刻 s（ミリ秒）での形を、r.apply で作る: 振りかぶり → 打つ所 → 振り抜き → 止める → 構えへ戻る。
 * 振りは打つ所で2つに分け、どちらも弧で動かす（打つ瞬間にパドルが必ず打つ所を通る）
 */
const swingAt = (r: Rig, s: number) => {
	if (s < 0) return r.apply(r.back);
	if (s < SWING_MS) {
		return r.apply(...r.at(easeInOut(s / SWING_MS)));
	}
	if (s < SWING_MS + HOLD_MS) return r.apply(r.follow);
	if (s < SWING_MS + HOLD_MS + RETURN_MS) return r.apply(r.follow, r.home, easeInOut((s - SWING_MS - HOLD_MS) / RETURN_MS));
	return r.apply(r.home);
};
/**
 * 最後の手から最初の手へ戻るとき（ループ）: 人は最初の手の立ち位置まで歩いて戻り、ボールは新しい球になるなら消してから出し直す。
 * 図が途切れたり、人やボールが跳んだりして見えないようにするため（docs/diagrams.md「アニメーション」の連続性）
 */
const REWIND_MS = 700;
const BALL_FADE_MS = 300;

function setup(root: HTMLElement) {
	const frames = [...root.querySelectorAll<SVGSVGElement>('svg.frame')];
	// 横から見た人の止まった形を、動かす前に覚えておく（ホームポジションを毎コマこの形の上に重ねる）
	frames.forEach((f) => f.querySelectorAll('[data-side-player]').forEach(keepBase));
	const dots = [...root.querySelectorAll<HTMLElement>('[data-step-dot]')];
	// ゲーム形式の点の目盛り: 手の始まりは「前の点」、手が終わったら「後の点」へ印を動かす
	const track = root.querySelector<HTMLElement>('[data-score-track]');
	const marker = track?.querySelector<HTMLElement>('.score-marker');
	const scoreTo = Number(track?.dataset.scoreTo) || 1;
	const setScore = (v: number | undefined, instant: boolean) => {
		if (!marker || v === undefined || Number.isNaN(v)) return;
		marker.classList.toggle('instant', instant);
		marker.style.setProperty('--pos', String((v + scoreTo) / (scoreTo * 2)));
	};
	const scoreOf = (f: SVGSVGElement, k: 'scoreBefore' | 'scoreAfter') => (f.dataset[k] !== undefined ? Number(f.dataset[k]) : undefined);
	const toggleBtn = root.querySelector<HTMLButtonElement>('[data-act="toggle"]')!;
	let current = 0;
	// 「視差効果を減らす」設定のときは自動再生せず、ボタンで1手ずつ切り替えて静止した図を見せる
	const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	let playing = !reduce;
	let raf = 0;
	let blendRaf = 0;
	let topRaf = 0;
	// 上から見た人をボールへ向ける: 人ごとの向ける角度（上体・腕。打つ前後に弱める前の角度）と、最後に回した時刻
	const trackRot = new Map<string, [number, number]>();
	let trackT = 0;
	let timer = 0;

	const stop = () => {
		cancelAnimationFrame(raf);
		cancelAnimationFrame(blendRaf);
		cancelAnimationFrame(topRaf);
		clearTimeout(timer);
	};

	/** 場面 i を表示し、その手を動かす。終わったら done を呼ぶ */
	/** 線 path の長さの割合 ratio の位置にあるボール（地面の位置と高さ ft） */
	type BallPos = { x: number; y: number; h: number };
	const ballAt = (path: SVGPathElement, ratio: number): BallPos => {
		const p = path.getPointAtLength(path.getTotalLength() * ratio);
		// 高さ（data-h: 線に沿った高さ ft の列）を補間する
		const hs = path.dataset.h?.split(',').map(Number);
		let h = 0;
		if (hs) {
			const x = ratio * (hs.length - 1);
			const i = Math.min(Math.floor(x), hs.length - 2);
			h = hs[i] + (hs[i + 1] - hs[i]) * (x - i);
		}
		return { x: p.x, y: p.y, h };
	};
	/**
	 * 手 i を始めるときにボールがある位置（= それより前で最後に打った手の終わり）。
	 * 人が動くだけの手では、この位置にボールを置いておく。どの手から見ても同じになるよう、前もって決めておく
	 */
	const startBall: (BallPos | undefined)[] = [];
	{
		let last: BallPos | undefined;
		frames.forEach((f, k) => {
			startBall[k] = last;
			const p = f.querySelector<SVGPathElement>('path[data-kind="ball"]');
			if (p) {
				// 隠れている図では長さを測れないので、一時的に見せて測る
				const prev = f.style.display;
				f.style.display = '';
				last = ballAt(p, 1);
				f.style.display = prev;
			}
		});
	}

	function show(i: number, animate: boolean, done?: () => void) {
		stop();
		// 手が切り替わる前の、横から見た人の形（次の手の始まりへなめらかにつなぐため）
		const prevSnap = animate && current !== i && frames[current]?.style.display !== 'none' ? snapshotSide(frames[current]) : undefined;
		const prevTop = animate && current !== i && frames[current]?.style.display !== 'none' ? snapshotTop(frames[current]) : undefined;
		// 前の手の終わりのボールの位置（トラップは、球が届いた所から始める。線の先はパドルの少し手前で終わるため）
		const prevBall = (() => {
			if (!animate || current === i) return undefined;
			const m = frames[current]?.querySelector('.ball')?.getAttribute('transform')?.match(/translate\(([-\d.e]+)[ ,]+([-\d.e]+)\)/);
			return m ? { x: Number(m[1]), y: Number(m[2]) } : undefined;
		})();
		// 前の混ぜ途中で止めた残り（data-blend-ty）を消す
		root.querySelectorAll<HTMLElement>('[data-blend-ty], [data-move-ty]').forEach((g) => {
			delete g.dataset.blendTy;
			delete g.dataset.moveTy;
		});
		current = i;
		frames.forEach((f, k) => (f.style.display = k === i ? '' : 'none'));
		dots.forEach((d, k) => d.classList.toggle('active', k === i));
		const frame = frames[i];
		// 点の目盛り: 動かす手は前の点から、止まった図は後の点を見せる
		setScore(scoreOf(frames[i], animate ? 'scoreBefore' : 'scoreAfter'), true);
		// 「失点」は、動かす手では手が終わってから出す
		frames[i].querySelectorAll('[data-lost], [data-win]').forEach((t) => t.classList.toggle('on', !animate));
		frames[i].classList.toggle('won', !animate && !!frames[i].querySelector('[data-win]'));
		// ループで消したボールを、次に見せるときは元に戻す
		frame.querySelectorAll<SVGElement>('.ball, .side-ball').forEach((b) => (b.style.opacity = ''));
		const ball = frame.querySelector<SVGGElement>('.ball')!;
		const balls = [...frame.querySelectorAll<SVGPathElement>('path[data-kind="ball"]')];
		const sideBall = frame.querySelector<SVGCircleElement>('.side-ball');
		// 球を2つ以上同時に使う手: 2つ目からのボールは、1つ目のボールの絵を写して足す（どの球も同時に飛ぶ）
		const ballEls = balls.map((_, k) => {
			if (k === 0) return { b: ball, s: sideBall };
			let b = frame.querySelector<SVGGElement>(`.ball[data-k="${k}"]`);
			let sb = frame.querySelector<SVGCircleElement>(`.side-ball[data-k="${k}"]`);
			if (!b) {
				b = ball.cloneNode(true) as SVGGElement;
				b.dataset.k = String(k);
				ball.after(b);
			}
			if (!sb && sideBall) {
				sb = sideBall.cloneNode(true) as SVGCircleElement;
				sb.dataset.k = String(k);
				sideBall.after(sb);
			}
			return { b, s: sb };
		});
		const sideTrace = frame.querySelector<SVGPathElement>('.side-trace');
		const sideX0 = Number(frame.dataset.sideX0);
		const sideK = Number(frame.dataset.sideK);
		const sideMax = Number(frame.dataset.sideMax);
		const sideX = (h: number) => sideX0 + Math.min(h, sideMax) * sideK;
		// 横から見た高さの帯に描く、ボールの通り道（打つ手の線を細かく区切った点）
		// 球ごとに通り道を描く（球を2つ以上同時に使う手では、2つ目からの通り道の線を写して足す）
		const traces = balls.map((b, k) => {
			let el = sideTrace;
			if (k > 0 && sideTrace) {
				el = frame.querySelector<SVGPathElement>(`.side-trace[data-k="${k}"]`);
				if (!el) {
					el = sideTrace.cloneNode(true) as SVGPathElement;
					el.dataset.k = String(k);
					sideTrace.after(el);
				}
			}
			return { el, pts: Array.from({ length: 41 }, (_, j) => ballAt(b, j / 40)) };
		});
		const drawTrace = (ratio: number) => {
			const n = Math.round(ratio * 40);
			for (const t of traces) {
				const pts = t.pts.slice(0, n + 1);
				t.el?.setAttribute('d', pts.length > 1 ? 'M' + pts.map((p) => `${sideX(p.h)} ${p.y}`).join(' L') : '');
			}
		};
		const moves = [...frame.querySelectorAll<SVGPathElement>('path[data-kind="move"]')];
		const movers = moves.map((m) => {
			const g = frame.querySelector<SVGGElement>(`[data-player-id="${m.dataset.player}"]`);
			// 横から見た図の人も、奥行き（縦）だけ一緒に動かす
			const sg = frame.querySelector<SVGGElement>(`[data-side-player="${m.dataset.player}"]`);
			// 動く量は、線の長さではなく体の中心の差（data-shift）。線は丸と重ならないよう両端を縮めてあり、
			// 線の端まで動かすと、次の手で動いた先に描かれた人と位置がずれて、一瞬跳んで見えるため
			const shift = m.dataset.shift?.split(',').map(Number);
			const len = m.getTotalLength();
			const start = m.getPointAtLength(0);
			const end = m.getPointAtLength(len);
			const [dx, dy] = shift ?? [end.x - start.x, end.y - start.y];
			return { g, sg, dx, dy, delay: Number(m.dataset.delay) || 0, run: m.dataset.run !== undefined && sg ? runnerRig(sg) : undefined };
		});
		const lens = balls.map((b) => b.getTotalLength());
		// 線はマスク側の線（.reveal）を伸ばして見せる。本体の線は点線・破線のまま描ける
		const reveals = balls.map((b) => frame.querySelector<SVGPathElement>(`path.reveal[data-i="${b.dataset.i}"]`));
		// 伸びている途中は、線の先端をボールの位置にぴったり合わせる（端は丸めない）。
		// 伸び切ったら全体を見せ、矢印の先も表示する（端を丸めて矢印の先まで覆う）
		const setReveal = (k: number, ratio: number) => {
			const r = reveals[k];
			if (!r) return;
			if (ratio >= 1) {
				r.style.strokeDasharray = 'none';
				r.style.strokeLinecap = 'round';
			} else {
				r.style.strokeDasharray = `${lens[k] * ratio} ${lens[k] + 10}`;
				r.style.strokeLinecap = 'butt';
			}
			r.style.strokeDashoffset = '0';
		};
		// バウンドの印: ボールがその位置を通ったときに出す（data-at = 線の長さに対する割合）
		const marks = [...frame.querySelectorAll<SVGGElement>('.bounce:not([data-pre-ring])')];
		// 手から弾ませる球の輪（弾んだ瞬間に出す）
		const preRings = [...frame.querySelectorAll<SVGGElement>('[data-pre-ring]')];
		// トラップの間だけ出す「トラップ」の文字
		const trapLabels = [...frame.querySelectorAll<SVGTextElement>('[data-trap-label]')];
		const setTrapLabels = (on: boolean) => trapLabels.forEach((t) => t.classList.toggle('on', on));
		const setPreRings = (on: boolean) =>
			preRings.forEach((m) => {
				if (on && !m.classList.contains('on')) m.classList.add('on', ...(animate ? ['pop'] : []));
				if (!on) m.classList.remove('on', 'pop');
			});
		const showMarks = (ratio: number) =>
			marks.forEach((m) => {
				const on = ratio >= Number(m.dataset.at) - 0.001;
				if (on && !m.classList.contains('on')) m.classList.add('on', ...(animate ? ['pop'] : []));
				if (!on) m.classList.remove('on', 'pop');
			});
		// ボールを描く: コートの図ではボールを線の上（打つ人・受ける人のパドルの位置）に置き、高いほど少し大きく描く。
		// 高さは右の帯（横から見た図）で見せる。pos がなければ隠す
		const drawBall = (pos?: BallPos, k = 0) => {
			const el = ballEls[k] ?? { b: ball, s: sideBall };
			if (!pos) {
				el.b.setAttribute('transform', 'translate(-10 -10) scale(0.55)');
				el.s?.setAttribute('cx', '-10');
				return;
			}
			const r = Math.min(BALL_R_MAX, BALL_R_GROUND + pos.h * BALL_R_PER_FT);
			el.b.setAttribute('transform', `translate(${pos.x} ${pos.y}) scale(${r})`);
			el.s?.setAttribute('cx', `${sideX(pos.h)}`);
			el.s?.setAttribute('cy', `${pos.y}`);
		};
		/** 球 k の打つ前（手から落とす・トラップ）の位置と、地面までの落ち方 */
		const preOf = (k: number) => {
			const p = balls[k]?.dataset.pre?.split(',').map(Number);
			if (!p) return undefined;
			const th = balls[k].dataset.preFromH !== undefined ? Number(balls[k].dataset.preFromH) : undefined;
			// ボレーのトラップ（data-pre-pop）: 弾ませずに、打つ高さまで落ちてきたところで打つ（弾んで上がる時間はない）
			const pop = balls[k].dataset.prePop !== undefined && th !== undefined;
			// 受けた球の位置（前の手の終わり）。パドルの近く（2ft 以内）のときだけ使い、トラップの間にパドルの位置へ寄せる
			const near = th !== undefined && prevBall && Math.hypot(prevBall.x - p[0], prevBall.y - p[1]) < 2 ? prevBall : undefined;
			return {
				fx: near?.x ?? p[0],
				fy: near?.y ?? p[1],
				x: p[0],
				y: p[1],
				h0: th ?? HAND_FT,
				dropMs: th !== undefined ? TRAP_DROP_MS : PRE_DROP_MS,
				pop,
				fall: pop ? popTo(th, TRAP_POP_FT, ballAt(balls[k], 0).h) : th !== undefined ? popArc(th, TRAP_POP_FT) : (u: number) => HAND_FT * (1 - u * u),
			};
		};
		const reset = () => {
			setTrapLabels(false);
			showMarks(animate ? -1 : 1);
			balls.forEach((_, k) => setReveal(k, animate ? 0 : 1));
			// 動く人だけでなく、ループで最初の立ち位置へ戻した人（rewind）の移動も消す
			frame.querySelectorAll('[data-player-id], [data-side-player]').forEach((g) => g.setAttribute('transform', ''));
			// 打つ動きの途中で止めたパドルと腕も元に戻す
			frame.querySelectorAll<SVGElement>('.paddle, .side-paddle, .side-grip, .side-hand, .arm-set').forEach((p) => p.removeAttribute('transform'));
			frame.querySelectorAll<SVGElement>('.side-paddle, .side-grip, .arm, .paddle').forEach(restoreLine);
			// グリップを見せるために手より前に動かしたパドル（data-grip-front）を、元の順（手が上）に戻す（コードレビューの指摘）
			frame.querySelectorAll('[data-side-player]').forEach((g) => {
				const hand = g.querySelector('.side-hand');
				const face = g.querySelector('.side-paddle');
				if (hand && face && hand.compareDocumentPosition(face) & Node.DOCUMENT_POSITION_FOLLOWING) face.after(hand);
			});
			frame.querySelectorAll<SVGLineElement>('.arm, .side-arm, .side-upperarm').forEach((a) => {
				for (const k of ['x1', 'y1', 'x2', 'y2']) if (a.dataset[k]) a.setAttribute(k, a.dataset[k]!);
			});
			frame.querySelectorAll('[data-side-player]').forEach((g) => syncArm(g));
			// 決めのポーズで動かしたが、止まった形が決めのポーズでない人は、もとの止まった形に描き直す
			frame.querySelectorAll<SVGGElement>('[data-posed]:not([data-pose-static])').forEach((g) => {
				renderSide(g, sideFigure(JSON.parse(g.dataset.poseInput!) as SideFigureInput));
				delete g.dataset.posed;
			});
			// 決めのポーズで描いた人は、止まった形（構え）に描き直す
			frame.querySelectorAll<SVGGElement>('[data-pose-static]').forEach((g) =>
				renderSide(
					g,
					sideFigure({ ...(JSON.parse(g.dataset.poseInput!) as SideFigureInput), angles: JSON.parse(g.dataset.poseStatic!) as PoseAngles, bodyBack: Number(g.dataset.poseBodyBack) }),
				),
			);
			// ホームポジションを重ねた形も、止まった形に戻す
			frame.querySelectorAll('[data-side-player]').forEach(restoreBase);
			// 打つ手なら打つ人のパドルから、人が動くだけの手なら前の手の終わりの位置にボールを置く
			setPreRings(!animate && !!preOf(0));
			if (!balls.length) drawBall(startBall[i]);
			balls.forEach((b, k) => {
				const pr = preOf(k);
				drawBall(animate && pr ? { x: pr.fx, y: pr.fy, h: pr.h0 } : ballAt(b, animate ? 0 : 1), k);
			});
			drawTrace(animate ? 0 : 1);
		};
		reset();
		if (!animate) {
			movers.forEach(({ g, sg, dx, dy }) => {
				g?.setAttribute('transform', `translate(${dx} ${dy})`);
				sg?.setAttribute('transform', `translate(0 ${dy})`);
			});
			return;
		}
		// 打球の種類ごとの時間（data-ms）。1つの場面に複数あるときは一番長いものに合わせる
		// 動き出しが遅れる人（data-delay）は、その分も含める
		const durations = [...balls, ...moves].map((p) => (Number(p.dataset.ms) || SHOT_MS) + (Number(p.dataset.delay) || 0));
		const duration = durations.length ? Math.max(...durations) : SHOT_MS;
		// 打つ前に一度弾ませる球: 手前で弾んだボールが打点まで上がってから、打球が始まる
		// トラップなら、受けた高さから少し上がって落ちる。手から落とす球出しなら、手の高さから落ちる
		// 打つ前に弾ませる球が1つでもあれば、その球が地面まで落ちて打点まで上がる時間だけ、打球を待つ
		const pres = balls.map((_, k) => preOf(k));
		// 打つ動き: この手で打つ人の道具（rigs）と、次の手で打つ人の道具（preps。この手の後半で振りかぶる）
		// トラップしてから打つ球（data-pre-from-h）: 打つ人は、球が来た所でパドルを球に当てて受け（打つ所の形）、
		// 球がポンと上がって落ちる間に振りかぶってから打つ（前は振りかぶった形のまま受けていて、パドルが球に触れずに球だけが跳ねていた）
		const trapped = (b: SVGPathElement) => b.dataset.preFromH !== undefined;
		// ループの最後の手で打ち、最初の手でもまた打つ人は、振り抜いたあと、最初の手の止まった形へ戻る（hitterRig の mode 'home'）
		// （最初の手の球が、手の位置の振りで動かす打ち方のときだけ。決めのポーズ・3次元の振り・関節を軸に回す振りは、構えから振りかぶるので、
		// 打つ所の止まった形へ戻すと、かえって振りかぶりの始まりとつながらない）
		const loopBase = (id?: string) => {
			const fb = i === frames.length - 1 && frames.length > 1 ? frames[0].querySelector<SVGPathElement>(`path[data-kind="ball"][data-hitter="${id}"]`) : null;
			return fb && plainSwing(fb) ? frames[0].querySelector<SVGGElement>(`[data-side-player="${id}"]`) : undefined;
		};
		const rigs = balls.flatMap((b) => {
			const r = hitterRig(frame, b, loopBase(b.dataset.hitter), 'home');
			return r ? [Object.assign(r, { trap: trapped(b) })] : [];
		});
		const next = frames[i + 1];
		// 走って下がる人（data-run）は、走る形のまま次の手へつなぐので、この手の後半で振りかぶらない
		const runners = new Set(moves.filter((m) => m.dataset.run !== undefined).map((m) => m.dataset.player));
		const preps = next
			? [...next.querySelectorAll<SVGPathElement>('path[data-kind="ball"]')].flatMap((nb) => {
					if (runners.has(nb.dataset.hitter)) return [];
					// 次の手でトラップする人は、振りかぶらずに、打つ所の形で球を待つ
					if (trapped(nb)) return [];
					const r = hitterRig(frame, nb, next.querySelector<SVGGElement>(`[data-side-player="${nb.dataset.hitter}"]`));
					return r ? [r] : [];
				})
			: [];
		// この手で打つ人と、次の手（最後の手なら最初の手）で打つ人。上から見た図の向きと、横から見た図のホームポジションで同じものを使う
		const hitterIds = new Set(balls.map((b) => b.dataset.hitter));
		const prepIds = new Set([...(next ?? frames[0]).querySelectorAll<SVGPathElement>('path[data-kind="ball"]')].map((b) => b.dataset.hitter));
		const weightOf = (id: string, s: number, t: number) => trackWeight(hitterIds.has(id), prepIds.has(id), s, t);
		// 上から見た人をボールへ向ける（全部の図に共通。書き手と決めた 2026-11-29）: 打っていない人は、上体を体の中心を軸にボールへ向け
		// （前から左右 TRACK_TORSO_MAX_DEG まで）、残りは腕とパドルを肩を軸に回して、パドルの先でボールを指す。
		// この手で打つ人は振り終わってから向け始め、次の手で打つ人は、この手の後半で元の構えへ戻す（次の手の始まりとつながる）。
		// 向ける角度（trackRot）は回す速さに上限を付けて追い、打つ前後に弱める割合（w）は時刻で決めて、あとから掛ける
		// （打つ人は、打つ瞬間に必ず元の構えにいる。速さの上限のせいで戻りきらないことがない）
		const track = (() => {
			if (!animate) return undefined;
			const groups = [...frame.querySelectorAll<SVGGElement>('[data-player-id]')];
			// どのボールを指すか（球を2つ以上同時に使う手）: 自分へ来る球 → 自分が打った球 → いちばん近い球。
			// 人が動くだけの手は、前の手の終わりに置いたボール（.ball）
			const targets = balls.length
				? balls.map((b, k) => ({ el: ballEls[k].b, hitter: b.dataset.hitter, receiver: b.dataset.receiver }))
				: [{ el: ball as SVGGElement, hitter: undefined, receiver: undefined }];
			const wrap = (d: number) => ((((d + 540) % 360) + 360) % 360) - 180;
			const deg = (y: number, x: number) => (Math.atan2(y, x) * 180) / Math.PI;
			const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));
			return (s: number, t: number) => {
				const now = performance.now();
				const maxStep = TRACK_DEG_PER_MS * Math.min(20, now - trackT);
				trackT = now;
				// 見えているボールだけ（ループで消している間、まだ出していない球は数えない）
				const shown = targets.flatMap((tg) => {
					if (tg.el.style.opacity === '0' || /translate\(-10 -10\)/.test(tg.el.getAttribute('transform') ?? '')) return [];
					const [x, y] = translateOf(tg.el);
					return [{ ...tg, x, y }];
				});
				for (const g of groups) {
					const id = g.dataset.playerId ?? '';
					const set = g.querySelector('.arm-set');
					const arm = g.querySelector('.arm');
					const paddle = g.querySelector('.paddle');
					const body = g.querySelector('circle.body');
					if (!set || !arm || !paddle || !body) continue;
					// この手で打ち、次の手でも打つ人（ループの最後の手で打ち、最初の手で球出しする人など）は、小さいほうに合わせる（trackWeight）
					const w = weightOf(id, s, t);
					const [gx, gy] = translateOf(g);
					const [px, py] = translateOf(paddle);
					const cx = Number(body.getAttribute('cx'));
					const cy = Number(body.getAttribute('cy'));
					const sx = Number(arm.getAttribute('x1'));
					const sy = Number(arm.getAttribute('y1'));
					const tx = Number(paddle.getAttribute('x2')) + px;
					const ty = Number(paddle.getAttribute('y2')) + py;
					const dist = (b: { x: number; y: number }) => Math.hypot(b.x - gx - cx, b.y - gy - cy);
					const nearest = (bs: typeof shown) => bs.reduce<(typeof shown)[number] | undefined>((a, b) => (!a || dist(b) < dist(a) ? b : a), undefined);
					const target = nearest(shown.filter((b) => b.receiver === id)) ?? nearest(shown.filter((b) => b.hitter === id)) ?? nearest(shown);
					const prev = trackRot.get(id);
					// 見えているボールがなければ、元の構えへ戻す
					let aim: [number, number] = target ? (prev ?? [0, 0]) : [0, 0];
					if (target) {
						// 人の g の中の座標にしたボール
						const bx = target.x - gx;
						const by = target.y - gy;
						// 前（ネットの向き）からのボールの向き。後ろの球は、TRACK_PADDLE_MAX_DEG の向きにあるとみなす
						const fwd = g.dataset.facing === 'down' ? 90 : -90;
						const phi = clamp(wrap(deg(by - cy, bx - cx) - fwd), TRACK_PADDLE_MAX_DEG);
						const r = Math.hypot(bx - cx, by - cy);
						const ax = cx + r * Math.cos(((fwd + phi) * Math.PI) / 180);
						const ay = cy + r * Math.sin(((fwd + phi) * Math.PI) / 180);
						// 1. 上体: 体の中心を軸に、前からボールの向きへ回す
						const torso = clamp(phi, TRACK_TORSO_MAX_DEG);
						// 2. 残りは腕で: 回したあとの肩から見て、パドルの先がボールを指すように、肩を軸に回す
						const rot = (x: number, y: number, a: number): [number, number] => {
							const q = (a * Math.PI) / 180;
							return [cx + (x - cx) * Math.cos(q) - (y - cy) * Math.sin(q), cy + (x - cx) * Math.sin(q) + (y - cy) * Math.cos(q)];
						};
						const [s2x, s2y] = rot(sx, sy, torso);
						const [t2x, t2y] = rot(tx, ty, torso);
						// 肩のすぐ近くの球（受けたパドルの上など）は、向きが定まらないので前の向きのまま
						if (Math.hypot(ax - s2x, ay - s2y) > TRACK_NEAR_FT) aim = [torso, wrap(deg(ay - s2y, ax - s2x) - deg(t2y - s2y, t2x - s2x))];
					}
					// 向ける先が変わったとき（新しい球が別の所から出る、手の切り替わり、どの球を指すかが変わる）に跳ばないよう、回す速さに上限を付ける
					if (prev) aim = [prev[0] + clamp(aim[0] - prev[0], maxStep), prev[1] + clamp(aim[1] - prev[1], maxStep)];
					trackRot.set(id, aim);
					const torso = aim[0] * w;
					const armD = aim[1] * w;
					// 変換は右から: 肩を軸に腕を回してから、体の中心を軸に上体ごと回す
					if (Math.abs(torso) < 0.01 && Math.abs(armD) < 0.01) set.removeAttribute('transform');
					else set.setAttribute('transform', `rotate(${torso} ${cx} ${cy}) rotate(${armD} ${sx} ${sy})`);
				}
			};
		})();
		/**
		 * 横から見た人のホームポジション（書き手の指示 2026-11-29）: 上から見た人がボールを指している間（trackWeight の重み w）、
		 * 横から見た人はホームポジションで構える。毎コマ、止まった形に戻して打つ動きを描き（restoreBase → 打つ動きの道具）、
		 * その上にホームポジションを w だけ重ねる（towardHome）。打つ瞬間（w = 0）は今までどおりの形。決まり:
		 * - 振り終わりで止める打ち方（フリック）を打った人は、この手の間は重ねない（振り終わりの形のまま止める決まりのほうを取る）
		 * - ロブに下がって走る人は、走り出したら重ねない（走る形を取る）。走り出す瞬間の形（ホームポジションを重ねた形）から、
		 *   向きを変える間（RUN_TURN）に走る形へ移る（runnerRig が、走り出す瞬間に描いてある形を覚えて混ぜる）
		 * - ホームポジションは、今いる奥行き（動いている人は動いた先までの途中）で決める（lib/side-figure.ts の homePoseAt）。
		 *   体の前後の位置は止まった形と同じにし、足が前後に滑らないようにする
		 */
		const holdIds = new Set(balls.filter((b) => b.dataset.hold !== undefined).map((b) => b.dataset.hitter));
		const running = new Set<string>();
		const homes = animate
			? [...frame.querySelectorAll<SVGGElement>('[data-side-player]')].map((g) => {
					const input = JSON.parse(g.dataset.poseInput!) as SideFigureInput;
					const bodyBack = g.dataset.poseBodyBack !== undefined ? Number(g.dataset.poseBodyBack) : sideFigure(input).bodyBack;
					let cache: { key: string; fig: SideFigure } | undefined;
					const figAt = (y: number) => {
						const angles = homePoseAt(y);
						const key = Object.values(angles).map((v) => v.toFixed(2)).join(',');
						if (cache?.key !== key) cache = { key, fig: sideFigure({ ...input, angles, bodyBack }) };
						return cache.fig;
					};
					// 今いる奥行き: 立つ位置に、この手で動いた量（data-move-ty）を足す。手の切り替わりの混ぜ残り（data-blend-ty）は、
					// 形の数のずれを打ち消すための移動なので足さない
					const depth = () => input.y + Number(g.dataset.moveTy ?? 0);
					return { g, id: g.dataset.sidePlayer ?? '', depth, figAt };
				})
			: [];
		const restoreSide = () => homes.forEach((h) => restoreBase(h.g));
		const homeOf = (id: string) => homes.find((h) => h.id === id);
		const homeMix = (s: number, t: number) => {
			for (const h of homes) {
				const w = holdIds.has(h.id) || running.has(h.id) ? 0 : weightOf(h.id, s, t);
				if (w <= 0.001) {
					forgetHome(h.g);
					continue;
				}
				towardHome(h.g, h.figAt(h.depth()), w);
			}
		};
		// 動かす手は、振りかぶった形から始める（前の手の後半で振りかぶってある）
		const AT_BALL: Vec3 = [0, 0, 0];
		if (animate) rigs.forEach((r) => r.apply(r.trap ? AT_BALL : r.back));
		// パドルが打つ所を通る時刻（easeInOut で振るので、ease の逆で求める）
		const hitDelay = rigs.length ? SWING_MS * easeInv(rigs[0].contact) : 0;
		const drops = pres.flatMap((pr) => (pr ? [pr.dropMs] : []));
		const dropMs = drops.length ? Math.min(...drops) : 0;
		// 弾ませる球は、弾んで打点まで上がる時間（PRE_RISE_MS）も待つ。ボレーのトラップは落ちてきたところで打つので、上がる時間はない
		const preMs = drops.length ? Math.max(...pres.flatMap((pr) => (pr ? [pr.dropMs + (pr.pop ? 0 : PRE_RISE_MS)] : []))) : 0;
		// 打つ前に弾ませる球・トラップした球は、ボールが打点に来た瞬間に打つ（書き手の指摘: 打点に来てから打つまで間が空いていた）。
		// そのため振りは、打点に来る hitDelay 前から始める（弾んでいる間・落ちてくる間に振る）
		const swingStart = Math.max(0, preMs - hitDelay);
		const hitAt = swingStart + hitDelay;
		const t0 = performance.now();
		const tick = (now: number) => {
			const elapsed = now - t0;
			// 横から見た人を止まった形に戻してから、打つ動きを描く（ホームポジションは最後に重ねる）
			restoreSide();
			if (preMs > 0 && elapsed < preMs) {
				rigs.forEach((r) => {
					// トラップする人: 球を受けた形から、振り始めまでに振りかぶる
					if (r.trap && elapsed < swingStart) r.apply(AT_BALL, r.back, easeInOut(Math.min(1, elapsed / Math.max(1, swingStart))));
					else swingAt(r, elapsed - swingStart);
				});
				setTrapLabels(true);
				setPreRings(elapsed >= dropMs && pres.some((pr) => pr && !pr.pop));
				// 打つ前に弾ませる球（手から落とす・トラップ）は、球ごとに地面まで落ちて弾み、打点まで上がる
				pres.forEach((pr, k) => {
					const start = ballAt(balls[k], 0);
					if (!pr) return drawBall(start, k);
					const rise = preMs - pr.dropMs;
					if (pr.pop) {
						// ボレーのトラップ: ポンと上げて、打つ高さまで落ちる（弾ませない）
						const u = Math.min(1, elapsed / pr.dropMs);
						return drawBall({ x: pr.fx + (start.x - pr.fx) * u, y: pr.fy + (start.y - pr.fy) * u, h: pr.fall(u) }, k);
					}
					if (elapsed < pr.dropMs) {
						// 地面まで: 手から落とす球はだんだん速く、トラップした球はポンと少し上がってから落ちる
						const v = elapsed / pr.dropMs;
						drawBall({ x: pr.fx + (pr.x - pr.fx) * v, y: pr.fy + (pr.y - pr.fy) * v, h: pr.fall(v) }, k);
					} else {
						// 弾んで打点まで上がる（上がるにつれてゆるむ）
						const u = Math.min(1, (elapsed - pr.dropMs) / rise);
						const up = Math.sin((u * Math.PI) / 2);
						drawBall({ x: pr.x + (start.x - pr.x) * u, y: pr.y + (start.y - pr.y) * u, h: start.h * up }, k);
					}
				});
				track?.(elapsed - swingStart, 0);
				homeMix(elapsed - swingStart, 0);
				raf = requestAnimationFrame(tick);
				return;
			}
			setPreRings(preMs > 0 && pres.some((pr) => pr && !pr.pop));
			// 「トラップ」の文字は、打つまで残す
			setTrapLabels(elapsed < hitAt + 150);
			// 振り: swingStart から振り、パドルが打つ所を通る瞬間（hitAt）にボールが飛び出す
			const s = elapsed - swingStart;
			rigs.forEach((r) => swingAt(r, s));
			const flight = Math.max(0, elapsed - hitAt);
			const t = Math.min(1, flight / duration);
			// 次の手で打つ人は、この手の後半で振りかぶる
			// ほかの球と同じ構えから打つ打ち方（setup）は、手の初めのうちに構えへ移る
			preps.forEach((r) => {
				const from = r.setup ? 0 : PREP_FROM;
				const to = r.setup ? 0.35 : 1;
				if (t > from) r.apply(r.prepFrom, r.back, easeInOut(Math.min(1, (t - from) / (to - from))));
			});
			const eb = Math.sin((t * Math.PI) / 2); // ボール: 打った瞬間が速く、少しずつ減速する
			showMarks(eb);
			drawTrace(eb);
			balls.forEach((b, k) => {
				// 失敗した球（data-span）: ほかの球と同じ速さで進むので、線が短いぶん早く端に着き、そこで止まる
				const span = Number(b.dataset.span) || 1;
				const e = Math.min(1, eb / span);
				setReveal(k, e);
				drawBall(ballAt(b, e), k);
			});
			track?.(s, t);
			movers.forEach(({ g, sg, dx, dy, delay, run }) => {
				// 動き出しが遅れる人は、遅れたぶん短い時間で同じ終わりの時刻に着く
				const tm = Math.min(1, Math.max(0, (flight - delay) / (duration - delay)));
				const em = tm < 0.5 ? 2 * tm * tm : 1 - (-2 * tm + 2) ** 2 / 2;
				g?.setAttribute('transform', `translate(${dx * em} ${dy * em})`);
				// 手の切り替わりで形を混ぜている間は、前の手で動いた分の残り（data-blend-ty。lib/side-blend.ts）も足す。
				// 混ぜる側も同じ式で書けるように、動いた量を data-move-ty に残す
				if (sg) {
					sg.dataset.moveTy = String(dy * em);
					sg.setAttribute('transform', `translate(0 ${dy * em + Number(sg.dataset.blendTy ?? 0)})`);
				}
				// 走る人: 走り出すこまでは、ホームポジションを重ねた形を先に描いてから走る形へ移す（runnerRig がその形を覚えて、そこから混ぜる）
				const id = sg?.dataset.sidePlayer ?? '';
				if (run && sg && tm > 0 && !running.has(id)) {
					const h = homeOf(id);
					const w = weightOf(id, s, t);
					if (h && w > 0.001) towardHome(sg, h.figAt(h.depth()), w);
					running.add(id);
				}
				run?.(tm, flight - delay);
			});
			homeMix(s, t);
			// 振り抜いて元の構えに戻るまでは、手を終えない（途中で次の手に切り替わると、パドルが跳ぶため）
			if (t < 1 || (rigs.length > 0 && s < SWING_MS + HOLD_MS + RETURN_MS)) raf = requestAnimationFrame(tick);
			else {
				balls.forEach((_, k) => setReveal(k, 1));
				showMarks(1);
				drawTrace(1);
				// ボールは消さずに、届いた位置に残す（次の手はそこから始まる）
				balls.forEach((b, k) => drawBall(ballAt(b, 1), k));
				preps.forEach((r) => r.apply(r.back));
				setScore(scoreOf(frame, 'scoreAfter'), false);
				frame.querySelectorAll('[data-lost], [data-win]').forEach((t) => t.classList.add('on'));
				// 「〇 の勝ち」を出すときは、線の名前を薄くして重ならないようにする
				frame.classList.toggle('won', !!frame.querySelector('[data-win]'));
				done?.();
			}
		};
		raf = requestAnimationFrame(tick);
		// 横から見た人: 切り替えた瞬間から、ホームポジションを重ねた形で見せる（前の手の終わりの形とつなぐ前に重ねる）
		homeMix(-Infinity, 0);
		// 横から見た人: 前の手の終わりの形から、この手の形へ BLEND_MS でつなぐ（打つ動きのあとに混ぜるので、tick より後に呼ぶ）
		if (prevSnap) {
			// この手で打つ人は、打つ瞬間（hitAt）の 8 割までに混ぜ終える
			const quick = new Map(balls.flatMap((b) => (b.dataset.hitter ? [[b.dataset.hitter, hitAt * 0.8] as [string, number]] : [])));
			const step = sideBlender(frame, prevSnap, new Set(moves.map((m) => m.dataset.player ?? '')), quick);
			// 切り替えた瞬間から前の形で見せる（次の描画を待つと、一瞬だけ次の手の形が見えるため）
			step(0);
			const b0 = performance.now();
			const blend = (now: number) => {
				if (!step(now - b0)) blendRaf = requestAnimationFrame(blend);
			};
			blendRaf = requestAnimationFrame(blend);
		}
		// 上から見た人: 構えが変わった人の腕とパドルを、前の手の終わりからつなぐ
		if (prevTop) {
			// この手で打つ人は、打つ瞬間（hitAt）の 8 割までに混ぜ終える（横から見た図と同じ）
			const step = topBlender(frame, prevTop, new Map(balls.flatMap((b) => (b.dataset.hitter ? [[b.dataset.hitter, hitAt * 0.8] as [string, number]] : []))));
			step(0);
			const t0 = performance.now();
			const blend = (now: number) => {
				if (!step(now - t0)) topRaf = requestAnimationFrame(blend);
			};
			topRaf = requestAnimationFrame(blend);
		}
		// 上から見た人を、切り替えた瞬間から前の手の終わりの向きで見せる（次の描画を待つと、一瞬だけ元の構えが見えるため）。
		// 構えをつなぐ（topBlender の step(0)）より後に呼ぶ: 腕を回す軸の肩は、つないだ形の肩にする
		track?.(-Infinity, 0);
	}

	/** 要素の translate(x y) を読む */
	const translateOf = (el: Element | null): [number, number] => {
		const m = el?.getAttribute('transform')?.match(/translate\(([-\d.e]+)[ ,]+([-\d.e]+)\)/);
		return m ? [Number(m[1]), Number(m[2])] : [0, 0];
	};
	/** 最初の手で、最初のボールが出る位置（手から弾ませる球なら弾む位置）。ループのつながりを見るのに使う */
	const firstBallStart = (): BallPos | undefined => {
		const p = frames[0].querySelector<SVGPathElement>('path[data-kind="ball"]');
		if (!p) return undefined;
		const pre = p.dataset.pre?.split(',').map(Number);
		if (pre) return { x: pre[0], y: pre[1], h: p.dataset.preFromH !== undefined ? Number(p.dataset.preFromH) : HAND_FT };
		const prev = frames[0].style.display;
		frames[0].style.display = '';
		const b = ballAt(p, 0);
		frames[0].style.display = prev;
		return b;
	};
	/**
	 * 最後の手 i から最初の手へ戻る: 人を最初の立ち位置まで動かし、ボールが最初の手の始まりとつながらなければ消す
	 */
	function rewind(i: number, done: () => void) {
		const frame = frames[i];
		const first = frames[0];
		const moves: { g: Element; from: [number, number]; to: [number, number] }[] = [];
		frame.querySelectorAll('[data-player-id]').forEach((g) => {
			const id = (g as HTMLElement).dataset.playerId;
			const body = g.querySelector('circle.body');
			const body0 = first.querySelector(`[data-player-id="${id}"] circle.body`);
			if (!body || !body0) return;
			const to: [number, number] = [
				Number(body0.getAttribute('cx')) - Number(body.getAttribute('cx')),
				Number(body0.getAttribute('cy')) - Number(body.getAttribute('cy')),
			];
			moves.push({ g, from: translateOf(g), to });
			const sg = frame.querySelector(`[data-side-player="${id}"]`);
			// 横から見た人の前後の位置は、data-pose-input の y（立つ奥行き）で比べる（頭は形の path なので座標を持たない）
			const sg0 = first.querySelector<HTMLElement>(`[data-side-player="${id}"]`);
			const yOf = (el: Element | null | undefined) => Number(JSON.parse((el as HTMLElement | null)?.dataset.poseInput ?? '{}').y);
			if (sg && sg0 && Number.isFinite(yOf(sg)) && Number.isFinite(yOf(sg0))) moves.push({ g: sg, from: translateOf(sg), to: [0, yOf(sg0) - yOf(sg)] });
		});
		// ボール: 最初の手の始まりが、最後の手の終わりと同じ所でなければ（新しい球を出す、別の人から始まる）、消してから出し直す
		const lastP = [...frame.querySelectorAll<SVGPathElement>('path[data-kind="ball"]')][0];
		const end = lastP ? ballAt(lastP, 1) : startBall[i];
		const start = firstBallStart();
		const fresh = !!first.querySelector('path[data-kind="ball"][data-fresh]');
		// 位置が同じでも、高さが違えば（例: 肩の高さで受けた球を、膝の高さのディンクで打ち始める）つながらないので出し直す
		const fade = !!start && (fresh || !end || Math.hypot(start.x - end.x, start.y - end.y) > 0.5 || Math.abs(start.h - end.h) > 0.5);
		const balls = [...frame.querySelectorAll<SVGElement>('.ball, .side-ball')];
		// 最初の手で打つ人は、戻る間に振りかぶる（最初の手は振りかぶった形から始まる）
		const firstHitters: (string | undefined)[] = [];
		const preps0 = [...first.querySelectorAll<SVGPathElement>('path[data-kind="ball"]')].flatMap((nb) => {
			const r = hitterRig(frame, nb, first.querySelector<SVGGElement>(`[data-side-player="${nb.dataset.hitter}"]`));
			if (r) firstHitters.push(nb.dataset.hitter);
			return r ?? [];
		});
		// 最後の手で打ち、最初の手の止まった形へ戻った人（hitterRig の mode 'home' が効く打ち方: 決めのポーズ・3次元の振り・関節を軸に回す振り・振り終わりで止める振りでないもの）
		const lastHitters = new Set(
			[...frame.querySelectorAll<SVGPathElement>('path[data-kind="ball"]')].filter((b) => plainSwing(b) && b.dataset.hold === undefined).map((b) => b.dataset.hitter),
		);
		// 振り終わりで止めた人（data-hold。フリック）は、戻る間に振り終わりの形から止まった形へ戻す（一瞬で切り替わって見えないように。
		// コードレビューの指摘 2026-11-28）。最初の手で打つ人は、そのあとで振りかぶりへ動かす（preps0 が上書きする）
		const holds0 = [...frame.querySelectorAll<SVGPathElement>('path[data-kind="ball"][data-hold]')].flatMap((nb) => hitterRig(frame, nb) ?? []);
		// 点の目盛りは、繰り返しの最初で動かさずに一度に戻す（+2 から 0 へ流れて戻ると、点が動いたように見えるため）
		setScore(scoreOf(first, 'scoreBefore'), true);
		const t0 = performance.now();
		const tick = (now: number) => {
			const t = Math.min(1, (now - t0) / REWIND_MS);
			const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
			for (const m of moves) m.g.setAttribute('transform', `translate(${m.from[0] + (m.to[0] - m.from[0]) * e} ${m.from[1] + (m.to[1] - m.from[1]) * e})`);
			if (fade) balls.forEach((b) => (b.style.opacity = String(Math.max(0, 1 - (now - t0) / BALL_FADE_MS))));
			holds0.forEach((r) => r.apply(r.follow, REST, e));
			// 最後の手で打った人は、もう最初の手の止まった形にいる（hitterRig の mode 'home'）ので、そこから振りかぶる（REST は次の形の止まった形）
			preps0.forEach((r, k) => r.apply(r.prepFrom === HERE && lastHitters.has(firstHitters[k]) ? REST : r.prepFrom, r.back, e));
			if (t < 1) raf = requestAnimationFrame(tick);
			else done();
		};
		raf = requestAnimationFrame(tick);
	}

	/**
	 * 手 i の前の間。ふつうは PAUSE_MS（1手ずつ区切ると、誰が何を打ったかを読み取りやすい）。
	 * 手 i がトラップ（受けた球を面でポンと上げてから打つ）で始まるときは、受けた球の続きの動きなので、間を入れずに続ける
	 */
	const pauseBefore = (i: number) =>
		frames[i]?.querySelector<SVGPathElement>('path[data-kind="ball"]')?.dataset.preFromH !== undefined ? 0 : PAUSE_MS;

	function playFrom(i: number) {
		show(i, true, () => {
			if (!playing) return;
			const last = i === frames.length - 1;
			if (!last) {
				timer = window.setTimeout(() => playFrom(i + 1), pauseBefore(i + 1));
				return;
			}
			// 最後の手: 少し止めて見せてから、最初の立ち位置へ戻し、最初の手へ
			timer = window.setTimeout(() => {
				if (!playing) return;
				rewind(i, () => {
					if (playing) timer = window.setTimeout(() => playFrom(0), PAUSE_MS);
				});
			}, LOOP_PAUSE_MS - REWIND_MS);
		});
	}

	function setPlaying(p: boolean) {
		playing = p;
		toggleBtn.textContent = p ? '❚❚' : '▶︎';
		toggleBtn.setAttribute('aria-label', p ? '一時停止' : '再生');
		toggleBtn.classList.toggle('paused', !p);
	}

	root.querySelector('[data-act="prev"]')!.addEventListener('click', () => {
		setPlaying(false);
		show((current - 1 + frames.length) % frames.length, !reduce);
	});
	root.querySelector('[data-act="next"]')!.addEventListener('click', () => {
		setPlaying(false);
		show((current + 1) % frames.length, !reduce);
	});
	toggleBtn.addEventListener('click', () => {
		if (playing) {
			setPlaying(false);
			stop();
		} else {
			setPlaying(true);
			playFrom(current);
		}
	});
	dots.forEach((d, k) =>
		d.addEventListener('click', () => {
			setPlaying(false);
			show(k, !reduce);
		}),
	);

	// 画面に見えている間だけ動かす
	const io = new IntersectionObserver((entries) => {
		for (const e of entries) {
			if (e.isIntersecting && playing) playFrom(current);
			else if (!e.isIntersecting) stop();
		}
	});
	io.observe(root);
	if (reduce) {
		toggleBtn.hidden = true;
		setPlaying(false);
		show(0, false);
	} else {
		// 動かす前は、最初の手の始まりの形で見せる（終わりの形から始めると、再生が始まる瞬間に人やボールが跳ぶため）
		show(0, true);
		stop();
	}
}

/**
 * 見比べ中（書き手の判断待ち 2026-11-29）: スピードアップを打つ瞬間の手首の案（config/court.ts の WRIST_CASES）。
 * ?wrist=compare のページで既定でない案を選んでいるときだけ、動かす前に、スピードアップを打つ（受ける）人の横から見た形を
 * その案で組み立て直し（data-pose-input にも案を書くので、ホームポジションを重ねる形も同じ案になる）、
 * スピードアップの振りのパドルの回り（data-swing の 5・6 番目）を案の値にする。
 * 決めのポーズがある案（案 d。WRIST_CASES の keyPoses）は、ビルドのときに決めのポーズを持つ打ち方（components/CourtFrame.astro）と
 * 同じ印を付ける: 打つ球に data-keyposes（poseRig で動かす）、スピードアップの構えの人に、打つ高さに合わせた構えのポーズ
 * （data-pose-static）と体の前後の位置（data-pose-body-back）。決まったら、この関数と initWristCompare を消す
 */
function applyWristCase(root: ParentNode) {
	const c = wristCaseNow();
	if (c === WRIST_CASE_DEFAULT) return;
	const kp = keyPoseOf('speedup', undefined, c);
	root.querySelectorAll<SVGGElement>('[data-side-player][data-pose-input]').forEach((g) => {
		const input = JSON.parse(g.dataset.poseInput!) as SideFigureInput;
		if (!input.shot || baseShot(input.shot) !== 'speedup' || g.dataset.poseStatic !== undefined) return;
		input.wrist = c;
		g.dataset.poseInput = JSON.stringify(input);
		if (kp && (input.hand !== 'bh' || input.hitH > WAIST_FT)) {
			const fit = fitPoses(input, kp.poses);
			g.dataset.poseStatic = JSON.stringify(fit.poses.ready);
			g.dataset.poseBodyBack = String(fit.bodyBack);
			renderSide(g, sideFigure({ ...input, angles: fit.poses.ready, bodyBack: fit.bodyBack }));
		} else renderSide(g, sideFigure(input));
	});
	root.querySelectorAll<SVGPathElement>('path[data-kind="ball"][data-swing]').forEach((b) => {
		if (baseShot(b.dataset.type ?? '') !== 'speedup') return;
		const v = b.dataset.swing!.split(',');
		[v[4], v[5]] = WRIST_CASES[c].turn.map(String);
		b.dataset.swing = v.join(',');
		// 打つ人に構えのポーズを付けたとき（上）だけ、決めのポーズで振る（poseRig は打つ人の data-pose-input を使う）
		const hitter = b.closest('svg')?.querySelector<SVGGElement>(`[data-side-player="${b.dataset.hitter}"]`);
		if (kp && hitter?.dataset.poseStatic !== undefined) b.dataset.keyposes = JSON.stringify(kp.poses);
	});
}

/** 選び直したときに、読み込み直す前のスクロールの位置を覚えておく名前（sessionStorage） */
const WRIST_SCROLL_KEY = 'pb-wrist-scroll';
let wristCompareReady = false;
/**
 * 見比べ中（書き手の判断待ち 2026-11-29）: ?wrist=compare のページだけ、選択欄（data-wrist-compare）を出す。
 * 選ぶと案を覚え（URL の wcase と localStorage）、同じ所までスクロールした状態で読み込み直す（ページの全部の図が選んだ案で描き直される）。
 * 図の見方のカード（data-wrist-case）は、選んだ案のものだけを出す。サイトの中へのリンクにも ?wrist=compare と案を付け、
 * 図の見方からドリルのページへ移っても見比べを続けられるようにする
 */
function initWristCompare() {
	if (wristCompareReady || !wristCompareOn()) return;
	wristCompareReady = true;
	const now = wristCaseNow();
	document.querySelectorAll<HTMLElement>('[data-wrist-case]').forEach((el) => (el.hidden = el.dataset.wristCase !== now));
	document.querySelectorAll<HTMLElement>('[data-wrist-compare]').forEach((box) => {
		const label = document.createElement('label');
		const title = document.createElement('span');
		title.textContent = 'スピードアップを打つ瞬間の手首（見比べ）';
		const select = document.createElement('select');
		for (const [key, v] of Object.entries(WRIST_CASES)) select.add(new Option(v.label, key, false, key === now));
		label.append(title, select);
		const note = document.createElement('p');
		note.className = 'wrist-compare-note';
		note.textContent = `${WRIST_CASES[now].note}選ぶと、このページの全部の図が描き直されます。`;
		box.replaceChildren(label, note);
		box.hidden = false;
		select.addEventListener('change', () => {
			try {
				localStorage.setItem(WRIST_COMPARE.storage, select.value);
			} catch {
				// 覚えられなくても、URL の wcase で選んだ案を描く
			}
			try {
				sessionStorage.setItem(WRIST_SCROLL_KEY, String(window.scrollY));
			} catch {
				// 戻せなければ、ページの上から見せる
			}
			const u = new URL(location.href);
			u.searchParams.set(WRIST_COMPARE.caseParam, select.value);
			location.replace(u.toString());
		});
	});
	const base = import.meta.env.BASE_URL;
	document.querySelectorAll<HTMLAnchorElement>('a[href]').forEach((a) => {
		if (a.getAttribute('href')!.startsWith('#')) return;
		const u = new URL(a.href, location.href);
		if (u.origin !== location.origin || !u.pathname.startsWith(base)) return;
		u.searchParams.set(WRIST_COMPARE.param, WRIST_COMPARE.value);
		u.searchParams.set(WRIST_COMPARE.caseParam, now);
		a.href = u.toString();
	});
	try {
		const y = sessionStorage.getItem(WRIST_SCROLL_KEY);
		if (y !== null) {
			sessionStorage.removeItem(WRIST_SCROLL_KEY);
			requestAnimationFrame(() => window.scrollTo(0, Number(y)));
		}
	} catch {
		// 戻せなければ、ページの上から見せる
	}
}

/**
 * まだ動かしていないコート図のアニメーションを動かす。
 * ページを開いたときのほか、メニュー表示のように、あとからドリルの中身を差し込んだときにも呼ぶ。
 */
export function setupCourtAnimations(root: ParentNode = document) {
	initWristCompare();
	root.querySelectorAll<HTMLElement>('[data-court-anim]:not([data-court-ready])').forEach((el) => {
		el.dataset.courtReady = '';
		applyWristCase(el);
		setup(el);
	});
}

