import { swingPath, flickLines } from '../lib/swing-path';
import { syncArm } from '../lib/arm-shape';
import { BLEND_MS, baseValue, blendGroup, forgetHome, keepBase, restoreBase, sideBlender, snapshotGroup, snapshotSide, towardHome } from '../lib/side-blend';
import { holdsShotStance, homePoseAt, sideFigure, type PoseAngles, type SideFigure, type SideFigureInput } from '../lib/side-figure';
import { fitPoses, kitchenSwingPoses, mixJudge, mixPose, poseInputOf, renderJudge, renderSide, stillFigureOf } from '../lib/side-render';
import { arcLerp, bendSide, clampReach, limitShoulder, solveElbow } from '../lib/arm-ik';
import { JOINT_RANGES } from '../lib/joint-range';
import { COURT, SWING_TIMING, TOP_BALL_R, shotSpeedKmh, type JudgePose } from '../config/court';
import { unpackScope } from '../lib/frame-pack';
import { batch, consolidatedMatrix, getAttr, part, removeAttr, setAttr } from '../lib/attr-store';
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
/**
 * 手で投げる球（data-carry。書き手 2026-12-01: リセットキャッチボール）: 投げる手の初めに、球を手に乗せたまま、受ける形（keyPoses の catch）から
 * 引き切り（ひざを深く曲げて腰を落とした形）へ下がり、そこから投げる。CARRY_MS: 手の初めから、手から離れる（打つ瞬間）まで。
 * CARRY_ABSORB: そのうち、受ける形から引き切りへ下がり終える割合（振り始めまでの時間に対して）。残りは引き切りの形で止まる。
 * 前の手で受けた球（catch）は、受けた勢いを下半身で吸収する動きなので、手と手の間を入れずに続ける（pauseBefore）
 */
const CARRY_MS = 1000;
const CARRY_ABSORB = 0.7;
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
const BALL_R_GROUND = TOP_BALL_R.ground;
const BALL_R_PER_FT = TOP_BALL_R.perFt;
const BALL_R_MAX = TOP_BALL_R.max;
// 手と手の間と、1周のあとの間（書き手の指摘 2026-12-01: 待ちが長くてイライラする。700ms・1600ms から短くした）
const PAUSE_MS = 300;
const LOOP_PAUSE_MS = 1100;
/**
 * 回り続ける人（data-flow）の手の切れ目で、次の手の始まりを戻す上限（showNow の flowFrom）。手の終わりを見つけるこま・setTimeout・最初のこまの
 * 遅れ（2〜4こま）を埋める。画面に見えていなかったなどで大きく遅れたときは、戻しすぎない
 */
const FLOW_CARRY_MAX_MS = 100;
/** 画面の1こまの時間（ふつうの画面は 60こま/秒） */
const FRAME_MS = 1000 / 60;
/**
 * つなぐ動き（data-glide。書き手の指摘 2026-12-05。drv004）の、速さを上げる・下げる時間（ミリ秒）。
 * UP: 打った直後や止まった所から動き出すとき、この時間で人のふつうの速さまでなめらかに上げる。
 * DOWN: つないだ先の動き（data-glide-in）が行き先に着くとき、この時間でなめらかに止まる（止まる所がはっきり見える長さ）
 */
const GLIDE_RAMP = { up: 350, down: 900 } as const;
/** 勝ちが決まった手・球がコーンに当たった手のあとに、ふつうの間（PAUSE_MS）に足して止める時間（はじける印が消えるまで） */
const HIT_HOLD_MS = 900;
/**
 * 球が当たったコーンを当てた人の側へ移す（打球の takeCone。書き手の指摘 2026-12-04。dnk014: 「コーンに当てたら、そのコーンを自分の陣地に
 * 引き入れるみたいなモーションが欲しい」）。球が着いてから TAKE_DELAY_MS（コーンの揺れと光の筋がおさまるまで）待ち、TAKE_MS かけて
 * 移す先へすべらせる（動き始めと終わりをゆるめる）。はじける輪と光の筋は当たった所に残す。移したあとは、その手が終わるまで移す先に置く
 */
const TAKE_DELAY_MS = 650;
const TAKE_MS = 800;
/**
 * 「得点」が出た手（point のある手）のあとの間（書き手の指摘 2026-12-01。gam001: 間を 0.3秒にしたら、「得点」が出きる前に次の手へ移っていた）。
 * 「得点」がふわっと出きる（in。styles/court.css の .label-fx の出方 0.35s）→ 読める間そのまま見せる（read）→ ふわっと消える（out）まで待ってから、次の手へ移る。
 * 勝ちが決まった手は「〇 の勝ち」と一緒に HIT_HOLD_MS で見せる（消さない）
 */
const POINT_HOLD = { in: 350, read: 450, out: 250 } as const;
const POINT_HOLD_MS = POINT_HOLD.in + POINT_HOLD.read + POINT_HOLD.out;
/**
 * 判定役のサイン（config/court.ts の JUDGE_POSES。書き手 2026-12-02。rtn002）: 手が終わって「○」「アウト」「×」が出るのと同時に、横から見た判定役の腕を
 * 構えからサインの形へ SIGN_MS かけて動かす（文字が出きる POINT_HOLD.in より少し短く）。文字は「得点」と同じく POINT_HOLD のあいだ見せ、
 * 次の手へ移るときに、腕は手の切り替わりの混ぜ（lib/side-blend.ts）で構えへ戻る
 */
const SIGN_MS = 300;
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
	if (el.dataset.ox1 === undefined) for (const k of ['x1', 'y1', 'x2', 'y2']) el.dataset[`o${k}`] = getAttr(el, k) ?? '0';
	removeAttr(el, 'transform');
	setAttr(el, 'x1', String(x1));
	setAttr(el, 'y1', String(y1));
	setAttr(el, 'x2', String(x2));
	setAttr(el, 'y2', String(y2));
}
function restoreLine(el: Element) {
	const d = (el as SVGElement).dataset;
	if (d.ox1 === undefined) return;
	for (const k of ['x1', 'y1', 'x2', 'y2']) setAttr(el, k, d[`o${k}`]!);
	for (const k of ['ox1', 'oy1', 'ox2', 'oy2']) delete d[k];
}
/** 上から見た1人の腕とパドルの線の端を、体の中心からの距離で覚える（パドルは打つ動きで動かした分も足す） */
function topOf(g: Element) {
	const body = part(g, 'circle.body');
	const arm = part(g, '.arm');
	const paddle = part(g, '.paddle');
	if (!body || !arm || !paddle) return undefined;
	const c = [Number(getAttr(body, 'cx')), Number(getAttr(body, 'cy'))];
	const m = getAttr(paddle, 'transform')?.match(/translate\(([-\d.e]+)[ ,]+([-\d.e]+)\)/);
	const t = m ? [Number(m[1]), Number(m[2])] : [0, 0];
	const ends = (el: Element, d = [0, 0]) => ['x1', 'y1', 'x2', 'y2'].map((k, i) => Number(getAttr(el, k)) + d[i % 2] - c[i % 2]);
	// 両手でパドルを持つ人の左腕（.arm2 に opacity があるもの。素手の人の左腕には opacity がない）
	const arm2 = g.querySelector<SVGLineElement>('.arm2[opacity]');
	return { c, arm: ends(arm), paddle: ends(paddle, t), arm2: arm2 ? ends(arm2) : undefined, arm2Op: arm2 ? Number(getAttr(arm2, 'opacity')) : undefined };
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
	const fades: { el: SVGLineElement; from: number[]; to: number[]; op: [number, number] }[] = [];
	for (const g of frame.querySelectorAll<SVGGElement>('[data-player-id]')) {
		const id = g.dataset.playerId ?? '';
		const old = prev.get(id);
		const now = topOf(g);
		if (!old || !now) continue;
		const c = now.c;
		// 両手でパドルを持つ人の左腕: 両手で持つコマと持たないコマの切り替わりで、線と見え方（opacity）を混ぜる（ふっと出し入れする）。打つ人も同じ
		const arm2 = g.querySelector<SVGLineElement>('.arm2[opacity]');
		if (arm2 && old.arm2 && now.arm2 && old.arm2Op !== undefined && now.arm2Op !== undefined && old.arm2Op !== now.arm2Op)
			fades.push({ el: arm2, from: old.arm2.map((v, i) => v + c[i % 2]), to: now.arm2.map((v, i) => v + c[i % 2]), op: [old.arm2Op, now.arm2Op] });
		const same = (k: 'arm' | 'paddle') => old[k].every((v, i) => Math.abs(v - now[k][i]) < 0.05);
		if (hitters.has(id)) {
			if (same('arm') && same('paddle')) continue;
			const arm = part<SVGLineElement>(g, '.arm')!;
			const paddle = part<SVGLineElement>(g, '.paddle')!;
			const ends = (el: Element) => ['x1', 'y1', 'x2', 'y2'].map((k) => Number(getAttr(el, k)));
			hits.push({
				arm,
				paddle,
				// 腕の手の先は、打つ動きが「元の端（data-x2）＋パドルを動かした分」に置き直すので、元の端から足す
				arm0: ['x1', 'y1', 'x2', 'y2'].map((k) => Number(arm.dataset[k] ?? getAttr(arm, k))),
				paddle0: ends(paddle),
				dArm: old.arm.map((v, i) => v - now.arm[i]),
				dPaddle: old.paddle.map((v, i) => v - now.paddle[i]),
				ms: Math.max(1, Math.min(BLEND_MS, hitters.get(id) ?? BLEND_MS)),
			});
			continue;
		}
		for (const k of ['arm', 'paddle'] as const) {
			if (same(k)) continue;
			items.push({ el: part<SVGLineElement>(g, `.${k}`)!, from: old[k].map((v, i) => v + c[i % 2]), to: now[k].map((v, i) => v + c[i % 2]) });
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
		for (const f of fades) {
			if (t >= 1) restoreLine(f.el);
			else setLine(f.el, f.from.map((v, i) => v + (f.to[i] - v) * e));
			setAttr(f.el, 'opacity', String(t >= 1 ? f.op[1] : +(f.op[0] + (f.op[1] - f.op[0]) * e).toFixed(3)));
		}
		let all = t >= 1;
		for (const h of hits) {
			const th = Math.min(1, ms / h.ms);
			const left = 1 - eased(th);
			if (th < 1) all = false;
			const m = getAttr(h.paddle, 'transform')?.match(/translate\(([-\d.e]+)[ ,]+([-\d.e]+)\)/);
			const tr = m ? [Number(m[1]), Number(m[2])] : [0, 0];
			['x1', 'y1', 'x2', 'y2'].forEach((k, i) => {
				setAttr(h.paddle, k, String(h.paddle0[i] + h.dPaddle[i] * left));
				setAttr(h.arm, k, String(h.arm0[i] + (i >= 2 ? tr[i % 2] : 0) + h.dArm[i] * left));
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
	// キッチンの中で打つ人（lib/side-figure.ts の holdsShotStance）は、腕を大きく振らずに下半身で打つ（決めのポーズのない打ち方も、
	// 止まった形を打つ瞬間のポーズにして poseRig で動かす）。3次元で動かす振り（フリック）と関節を軸に回す振り（ロールボレー）は今までどおり
	const kitchen = !!side?.dataset.poseInput && holdsShotStance(poseInputOf(side)!) && ball.dataset.lateral === undefined && !ball.dataset.pivot;
	// 決めのポーズ（data-keyposes）がある打ち方は、関節の角度のあいだを動かす（案A）
	if ((ball.dataset.keyposes || kitchen) && side?.dataset.poseInput) return poseRig(ball, paddle, arm, side, kitchen);
	// 横から見た図: パドル（グリップと面）は手のまわりに回し、手は動かすだけ
	const sidePaddle = side ? [...side.querySelectorAll<SVGElement>('.side-paddle, .side-grip')] : [];
	const sideHand = side?.querySelector<SVGCircleElement>('.side-hand');
	const hx = Number((sideHand ? getAttr(sideHand, 'cx') : undefined) ?? 0);
	const hy = Number((sideHand ? getAttr(sideHand, 'cy') : undefined) ?? 0);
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
	const ftK = Number(sideFace ? getAttr(sideFace, 'stroke-width') : undefined) / 0.078 || 1;
	// 線の元の端を覚えておく（途中で止めても戻せるように）
	const keep = (el?: SVGLineElement | null) => {
		if (!el) return;
		for (const a of ['x1', 'y1', 'x2', 'y2']) el.dataset[a] ??= getAttr(el, a) ?? '0';
	};
	[arm, forearm, upperArm].forEach(keep);
	const d = (el: SVGLineElement | null | undefined) => (el ? Math.hypot(Number(el.dataset.x2) - Number(el.dataset.x1), Number(el.dataset.y2) - Number(el.dataset.y1)) : 0);
	const armLen = { upper: d(upperArm), lower: d(forearm) };
	const n0 = (el: SVGLineElement | null | undefined, k: string) => Number(el?.dataset[k]);
	const armSide = bendSide(n0(upperArm, 'x1'), n0(upperArm, 'y1'), n0(upperArm, 'x2'), n0(upperArm, 'y2'), n0(forearm, 'x2'), n0(forearm, 'y2'));
	const [ux, uy] = ballGeo(ball).dir;
	const sideK = Number(frame.dataset.sideK) || 0.8;
	const v = (ball.dataset.swing ?? '0,-0.5,0.3,0.6,0,0').split(',').map((x) => Number(x) * SWING_SCALE);
	// [上へ, 前へ, パドルの回り（度）]
	let back: Vec3 = [v[0], v[1], v[4] ?? 0];
	let follow: Vec3 = [v[2], v[3], v[5] ?? 0];
	// 回る向き: 前から上へ（+）は、図ではネットの向きによって時計回りか反時計回りになる
	const turnSign = -Math.sign(uy || 1);
	const set = (el: SVGLineElement, k: 'x1' | 'y1' | 'x2' | 'y2', d: number) => setAttr(el, k, String(Number(el.dataset[k]) + d));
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
		setAttr(paddle, 'transform', fwd ? `translate(${dx} ${dy})` : '');
		set(arm, 'x2', dx);
		set(arm, 'y2', dy);
		let sx = 0;
		let sy = 0;
		if (forearm && upperArm) {
			// 手は軸（関節を軸に回す振りはその関節、ほかは肩）を中心にした弧で動かす
			const a = handAt(p);
			const b = handAt(q);
			// 肩を中心に回す弧は、肩の動かせない範囲（体の後ろ）を通らない向きに回す（lib/arm-ik.ts の arcLerp。ひじを軸に回す振りは今までどおり短いほう）
			const path: [number, number] = straight
				? [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
				: arcLerp(pcx, pcy, a, b, t, pivot === 'elbow' ? undefined : Math.sign(uy || 1));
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
			sidePaddle.forEach((el) => setAttr(el, 'transform', sx || sy || rot ? `translate(${sx} ${sy}) rotate(${rot} ${hx} ${hy})` : ''));
		}
		if (sideHand) setAttr(sideHand, 'transform', sx || sy ? `translate(${sx} ${sy})` : '');
		// 腕は、肩から動いた手まで、上腕と前腕の長さを変えずに曲げ直す
		if (forearm && upperArm) {
			const n = (el: SVGLineElement, k: string) => Number(el.dataset[k]);
			const hxx = n(forearm, 'x2') + sx;
			const hyy = n(forearm, 'y2') + sy;
			const bendS = Math.max(0, Math.min(1, 0.5 + turn / 200));
			const bend = lateral && elbowBend ? elbowBend[0] + (elbowBend[1] - elbowBend[0]) * bendS : 1;
			const [ex, ey] = solveElbow(n(upperArm, 'x1'), n(upperArm, 'y1'), hxx, hyy, armLen.upper, armLen.lower, armSide * bend);
			setAttr(forearm, 'x2', String(hxx));
			setAttr(forearm, 'y2', String(hyy));
			setAttr(forearm, 'x1', String(ex));
			setAttr(forearm, 'y1', String(ey));
			setAttr(upperArm, 'x2', String(ex));
			setAttr(upperArm, 'y2', String(ey));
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
	return { apply, back, follow, contact: path.contact, at: path.at, home: hold ? follow : baseRig && mode === 'home' ? NEXT : REST, prepFrom: baseRig && mode === 'prep' ? HERE : REST, setup, prepTo: undefined as Vec3 | undefined, palm: undefined as (() => [number, number]) | undefined };
}
/**
 * 決めのポーズで動かす道具: 構え（ready）→ 引き切り（back）→ 打つ瞬間（contact）→ 振り抜き（finish）→ 構え の角度のあいだを混ぜ、
 * 毎コマ横から見た人を組み立て直す（lib/side-figure.ts の angles）。体の前後の位置は打つ瞬間のまま動かさない。
 * ほかの打ち方の道具と同じ形で使えるように、ポーズを点 [番号, 0, 0] で表す（0 = 打つ瞬間、1 = 引き切り、2 = 振り抜き、3 = 構え）
 */
/**
 * 決めのポーズで動かす道具の、変わらない部分（打つ高さに合わせたポーズと、打つ瞬間の形）。球の線と横から見た人の組ごとに1回だけ作って覚える
 * （手が切り替わるたびに作り直していた。2026-12-03）
 */
type PoseFit = { poses: Record<'ready' | 'back' | 'contact' | 'finish', PoseAngles>; bodyBack: number; contactFig: SideFigure };
const poseFits = new WeakMap<SVGPathElement, WeakMap<Element, PoseFit>>();
function poseFit(ball: SVGPathElement, side: SVGGElement, kitchen: boolean): PoseFit {
	let bySide = poseFits.get(ball);
	if (!bySide) poseFits.set(ball, (bySide = new WeakMap()));
	const known = bySide.get(side);
	if (known) return known;
	const input = poseInputOf(side)!;
	// ポーズは打つ高さに合わせる（fitPoses）。決めのポーズのない打ち方（キッチンの中で打つ人だけがここへ来る）は、止まった形（打つ所の形）を
	// 打つ瞬間のポーズと構えにし、引き切りは上腕を少し後ろへ、振り抜きは少し前へ回した形にする（KITCHEN_SWING の arm の割合をさらに掛ける）
	const fit = (() => {
		if (ball.dataset.keyposes) return fitPoses(input, JSON.parse(ball.dataset.keyposes) as Record<'ready' | 'back' | 'contact' | 'finish', PoseAngles>);
		const still = stillFigureOf(side);
		const c = still.angles;
		return { poses: { ready: c, back: { ...c, shoulder: c.shoulder - 10 }, contact: c, finish: { ...c, shoulder: c.shoulder + 15 } } as Record<'ready' | 'back' | 'contact' | 'finish', PoseAngles>, bodyBack: still.bodyBack };
	})();
	// キッチンの中で打つ人は、腕を大きく振らずに下半身で打つ（lib/side-render.ts の kitchenSwingPoses）
	const poses = kitchen ? kitchenSwingPoses(fit.poses) : fit.poses;
	const r = { poses, bodyBack: fit.bodyBack, contactFig: sideFigure({ ...input, angles: poses.contact, bodyBack: fit.bodyBack }) };
	bySide.set(side, r);
	return r;
}
function poseRig(ball: SVGPathElement, paddle: SVGLineElement, arm: SVGLineElement, side: SVGGElement, kitchen = false) {
	const input = poseInputOf(side)!;
	const { poses, contactFig, bodyBack } = poseFit(ball, side, kitchen);
	const fit = { bodyBack };
	// 4 = 受ける形（catch。手で投げる球だけ）。球を待つ人は、構えからこの形へ移って受け（prepTo）、投げる手の初めにこの形から引き切りへ下がる
	const catchPose = (poses as { catch?: PoseAngles }).catch;
	const order = [poses.contact, poses.back, poses.finish, poses.ready, ...(catchPose ? [catchPose] : [])];
	// 素手の人の左腕（.arm2）も、右腕と同じだけ手の先を動かす
	// 片手で投げ下ろす球（tossOver）は右手だけで投げるので、左腕は動かさない
	const arm2 = ball.dataset.type === 'tossOver' ? undefined : (arm.parentElement?.querySelector<SVGLineElement>('.arm2') ?? undefined);
	for (const el of [arm, arm2]) if (el) for (const a of ['x1', 'y1', 'x2', 'y2']) el.dataset[a] ??= getAttr(el, a) ?? '0';
	// 最後に描いた形の、面の真ん中（素手なら手のひらに乗った球の真ん中）。横から見た図の座標（運ぶ球を手に乗せて描くのに使う）
	let lastFig: SideFigure = contactFig;
	const [ux, uy] = ballGeo(ball).dir;
	const at = (v: Vec3) => order[Math.round(v[0])] ?? poses.contact;
	// 構え（3）から引き始めるときは、そのとき描いてある形（止まった形や、別の打ち方の構え）からなめらかにつなぐ。
	// 形は引き始めの最初の呼び出しで覚える（道具を作った後に、ほかの道具が形を変えることがあるため）
	let restShape: Map<string, string> | undefined;
	const apply = (p: Vec3, q: Vec3 = p, t = 0) => {
		// 構えから動く途中だけ混ぜる（構えに止まっているとき・戻り終えたときは、構えそのものを描く）
		const leaving = Math.round(p[0]) === 3 && Math.round(q[0]) !== 3;
		if (leaving && !restShape) restShape = snapshotGroup(side);
		const fig = sideFigure({ ...input, angles: mixPose(at(p), at(q), t), bodyBack: fit.bodyBack });
		lastFig = fig;
		side.dataset.posed = '1';
		renderSide(side, fig);
		if (leaving && restShape) blendGroup(side, restShape, t);
		// 上から見た図: 手が打つ瞬間より前に出たぶんだけ、パドルを打球の向きへ動かす
		const fwd = (fig.hand.cy - contactFig.hand.cy) * Math.sign(uy || 1);
		setAttr(paddle, 'transform', fwd ? `translate(${ux * fwd} ${uy * fwd})` : '');
		for (const el of [arm, arm2]) {
			if (!el) continue;
			setAttr(el, 'x2', String(Number(el.dataset.x2) + ux * fwd));
			setAttr(el, 'y2', String(Number(el.dataset.y2) + uy * fwd));
		}
	};
	const palm = (): [number, number] => {
		const [x1, y1, x2, y2] = lastFig.face;
		return [(x1 + x2) / 2, (y1 + y2) / 2];
	};
	// 振りを止める設定（SWING_SCALE = 0）では、打つ瞬間のポーズのまま動かさない
	if (SWING_SCALE === 0) order.splice(0, 4, poses.contact, poses.contact, poses.contact, poses.contact);
	const back: Vec3 = [1, 0, 0];
	// 振り抜きの点は 1.5（四捨五入で 2 = 振り抜き）。道のりの比で、打つ瞬間が振りの 40% の所に来る（図の見方のカードと同じ）
	const follow: Vec3 = [1.5, 0, 0];
	const path = swingPath(back, follow);
	return { apply, back, follow, contact: path.contact, at: path.at, home: [3, 0, 0] as Vec3, prepFrom: [3, 0, 0] as Vec3, setup: false, prepTo: catchPose ? ([4, 0, 0] as Vec3) : undefined, palm };
}
type Rig = NonNullable<ReturnType<typeof hitterRig>>;
/** 手の位置の振り（shotSwing）だけで動かす打ち方か（決めのポーズ・3次元の振り・関節を軸に回す振りでない）。次の手の形に合わせる（hitterRig の base）のは、この打ち方だけ */
const plainSwing = (b: SVGPathElement) => !b.dataset.keyposes && b.dataset.lateral === undefined && !b.dataset.pivot;
/**
 * 経由点のある人の動き（Court.astro の via。「前へ出て、すぐ戻る」。書き手の指摘 2026-11-30）の位置。
 * legs は経由点・行き先の、動き始めからの差。動きの進み tm（0〜1）を道のりの長さで区間に分け、区間ごとに経由点で一度止まる
 * （勢いが止まったら、すぐ次の区間へ動き出す。止まって待たない）。
 * 最初の区間: 動き出しの遅れがない人（打ちながら動く人）は、打った勢いで出るので、速く動き出して経由点で止まる（ease-out）。
 * 遅れて動く人と、2つ目からの区間は、ゆっくり動き出して止まる（ease-in-out。ほかの動きと同じ）
 */
function viaPath(legs: [number, number][], fromHit: boolean) {
	const pts: [number, number][] = [[0, 0], ...legs];
	const lens = legs.map((p, k) => Math.hypot(p[0] - pts[k][0], p[1] - pts[k][1]));
	const total = lens.reduce((a, b) => a + b, 0) || 1;
	const inOut = (u: number) => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2);
	return (tm: number): [number, number] => {
		let at = 0;
		for (let k = 0; k < legs.length; k++) {
			const span = lens[k] / total;
			if (tm <= at + span || k === legs.length - 1) {
				const u = span ? Math.min(1, Math.max(0, (tm - at) / span)) : 1;
				const e = k === 0 && fromHit ? Math.sin((u * Math.PI) / 2) : inOut(u);
				const [a, b] = [pts[k], pts[k + 1]];
				return [a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e];
			}
			at += span;
		}
		return pts[pts.length - 1];
	};
}
/**
 * 人の動きの道（動き始めからの差）。len は道のりの長さ（ft）、at(d) は道のりを d だけ進んだ所。
 * curve（Court.astro の detourMoveOf。3次ベジェの点を区間ごとに6つずつ）があれば、その曲線の上を進む（線と同じ曲線）。なければ、経由点を結ぶ折れ線
 */
function movePath(legs: [number, number][], curve?: number[]) {
	type Pt = [number, number];
	if (curve && curve.length >= 6 && curve.length % 6 === 0) {
		const segs: Pt[][] = [];
		let p0: Pt = [0, 0];
		for (let k = 0; k < curve.length; k += 6) {
			const seg: Pt[] = [p0, [curve[k], curve[k + 1]], [curve[k + 2], curve[k + 3]], [curve[k + 4], curve[k + 5]]];
			segs.push(seg);
			p0 = seg[3];
		}
		const bez = (b: Pt[], t: number): Pt => [0, 1].map((k) => (1 - t) ** 3 * b[0][k] + 3 * (1 - t) ** 2 * t * b[1][k] + 3 * (1 - t) * t * t * b[2][k] + t ** 3 * b[3][k]) as Pt;
		// 道のりの表: 区間ごとに細かく区切り、区切りまでの道のりを持つ（道のりから区間の中の t を求め、曲線の上の点を返す）
		const N = 64;
		const table: { seg: number; t: number; d: number }[] = [{ seg: 0, t: 0, d: 0 }];
		segs.forEach((b, i) => {
			let prev = b[0];
			for (let j = 1; j <= N; j++) {
				const q = bez(b, j / N);
				table.push({ seg: i, t: j / N, d: table[table.length - 1].d + Math.hypot(q[0] - prev[0], q[1] - prev[1]) });
				prev = q;
			}
		});
		const len = table[table.length - 1].d;
		const at = (d: number): Pt => {
			const want = Math.min(len, Math.max(0, d));
			let lo = 0;
			let hi = table.length - 1;
			while (hi - lo > 1) {
				const mid = (lo + hi) >> 1;
				if (table[mid].d < want) lo = mid;
				else hi = mid;
			}
			const [a, b] = [table[lo], table[hi]];
			const f = b.d > a.d ? (want - a.d) / (b.d - a.d) : 0;
			// 区間の切れ目をまたぐ所（a が前の区間の終わり）は、b の区間の t = 0 から
			const ta = a.seg === b.seg ? a.t : 0;
			return bez(segs[b.seg], ta + (b.t - ta) * f);
		};
		return { len, at };
	}
	const pts: Pt[] = [[0, 0], ...legs];
	const lens = legs.map((p, k) => Math.hypot(p[0] - pts[k][0], p[1] - pts[k][1]));
	const len = lens.reduce((a, b) => a + b, 0);
	const at = (d: number): Pt => {
		let rest = Math.min(len, Math.max(0, d));
		for (let k = 0; k < legs.length; k++) {
			if (rest <= lens[k] || k === legs.length - 1) {
				const f = lens[k] ? Math.min(1, rest / lens[k]) : 1;
				return [pts[k][0] + (pts[k + 1][0] - pts[k][0]) * f, pts[k][1] + (pts[k + 1][1] - pts[k][1]) * f];
			}
			rest -= lens[k];
		}
		return pts[pts.length - 1];
	};
	return { len, at };
}
/**
 * 速さをなめらかに上げ下げする進み方（書き手の指摘 2026-12-05。drv004: 動き出しで1こまに速さが跳ぶと、カクカクして見えた）。
 * 時刻 t（0〜dur）までに進む道のり。初めの up の間に、速さを 0（v0 があれば v0 から）から cruise まで上げ（速さは smoothstep で変わるので、
 * 速さの変わりも途切れない）、終わりの down の間に 0 まで下げる。down が 0 なら、cruise のまま終わる（つなぐ動き）
 */
function rampDist(t: number, dur: number, cruise: number, up: number, down: number) {
	const x = Math.min(dur, Math.max(0, t));
	// smoothstep の速さを積分した道のり（0〜1 の割合 u まで。u = 1 で 1/2）
	const area = (u: number) => u ** 3 - u ** 4 / 2;
	if (up > 0 && x < up) return cruise * up * area(x / up);
	const cruiseEnd = dur - down;
	if (x <= cruiseEnd || down <= 0) return cruise * (up / 2 + (x - up));
	const total = cruise * (dur - up / 2 - down / 2);
	return total - cruise * down * area((dur - x) / down);
}
/**
 * 回り道の人の動き（Court.astro の detour。レビューの指摘 2026-12-05。drv004: コーンをよけて回り込む動き）の位置。
 * 道（movePath）の上を、経由点で止まらずに進む。動きの進み tm（0〜1）に対して、速さをなめらかに上げ、一定の速さで進み、なめらかに下げる（rampDist）。
 * 動き出しの遅れがない人（打ちながら動く人）は、打った勢いで早めに速さを上げる（上げる時間 20%）。遅れて動く人は、上げる時間も下げる時間も 35%
 */
function detourPath(path: ReturnType<typeof movePath>, fromHit: boolean) {
	const up = fromHit ? 0.2 : 0.35;
	const down = 0.35;
	const cruise = 1 / (1 - up / 2 - down / 2);
	return (tm: number): [number, number] => path.at(rampDist(Math.min(1, Math.max(0, tm)), 1, cruise, up, down) * path.len);
}
/**
 * 球 b を打つ前の時間（手から落として弾ませる・トラップ・手で投げる球を手に乗せて運ぶ）。打つ前に何もしない球は undefined。
 * dropMs: 地面に着く（運ぶ球は手から離れる）まで。pop: 弾ませずに、落ちてきた所で打つ（ボレーのトラップ。運ぶ球も弾む時間を待たない）
 */
function preTimeOf(b: SVGPathElement): { dropMs: number; pop: boolean } | undefined {
	if (b.dataset.carry !== undefined) return { dropMs: CARRY_MS, pop: true };
	if (b.dataset.pre === undefined) return undefined;
	const trap = b.dataset.preFromH !== undefined;
	return { dropMs: trap ? TRAP_DROP_MS : PRE_DROP_MS, pop: trap && b.dataset.prePop !== undefined };
}
/**
 * 手の中の時刻（手の始まりからのミリ秒）と、手の長さ stepMs0。手を動かす showNow と、回り続ける人の手の長さを手を見せる前に見積もる
 * flowPeriod の両方が、これで数える（数え方を1か所にして、2つがずれないようにする。コードレビューの指摘 2026-12-05）。
 * balls: この手の球。others: 球の時間を決める人の動き（回り続ける人の動き data-flow は入れない。手の長さ全体にならして動くため）。
 * hitDelay: 振り始めからパドルが打つ所を通るまで（showNow が振りの形から求める）。flowPeriod は振りの形を組み立てる前に数えるので渡さず、
 * どの振りでも超えない長さで見積もる（打つ所を通るのは振り始めから SWING_MS 以内なので、振り始めは preMs より遅れず、打つのは preMs と SWING_MS の遅いほうより遅れない）。
 * swings: 打つ動きを描く人がいるか（振り抜いて構えに戻るまで手を終えない）。takes: 当たったら移すコーン（at: 球がコーンに着く線の割合）
 */
function handTiming(balls: SVGPathElement[], others: SVGPathElement[], hitDelay: number | undefined, swings: boolean, takes: { hit: boolean; at: number }[]) {
	// 打球の種類ごとの時間（data-ms）。1つの場面に複数あるときは一番長いものに合わせる
	// 動き出しが遅れる人（data-delay）は、その分も含める
	const durations = [...balls, ...others].map((p) => (Number(p.dataset.ms) || SHOT_MS) + (Number(p.dataset.delay) || 0));
	const duration = durations.length ? Math.max(...durations) : SHOT_MS;
	// 打つ前に一度弾ませる球が1つでもあれば、その球が地面まで落ちて打点まで上がる時間だけ、打球を待つ
	const pres = balls.flatMap((b) => preTimeOf(b) ?? []);
	const dropMs = pres.length ? Math.min(...pres.map((pr) => pr.dropMs)) : 0;
	// 弾ませる球は、弾んで打点まで上がる時間（PRE_RISE_MS）も待つ。ボレーのトラップは落ちてきたところで打つので、上がる時間はない
	const preMs = pres.length ? Math.max(...pres.map((pr) => pr.dropMs + (pr.pop ? 0 : PRE_RISE_MS))) : 0;
	// 打つ前に弾ませる球・トラップした球は、ボールが打点に来た瞬間に打つ（書き手の指摘: 打点に来てから打つまで間が空いていた）。
	// そのため振りは、打点に来る hitDelay 前から始める（弾んでいる間・落ちてくる間に振る）
	const swingStart = hitDelay === undefined ? preMs : Math.max(0, preMs - hitDelay);
	const hitAt = hitDelay === undefined ? Math.max(preMs, SWING_MS) : swingStart + hitDelay;
	// コーンを移す時刻（手の始まりから）: 球がコーンに着く時刻（ボールは eb = sin(t·π/2) で進むので、その逆で求める）から TAKE_DELAY_MS あと。
	// 並び直すコーン（hit: false）は、当たったコーンが移り始めるのと同時にすべる（列が詰まる・空くのと、取ったコーンが加わるのを一緒に見せる。書き手の指摘 2026-12-04）
	const hitTakeStarts = takes.filter((tk) => tk.hit).map((tk) => hitAt + (duration * 2 * Math.asin(tk.at)) / Math.PI + TAKE_DELAY_MS);
	const takeStarts = takes.map((tk) =>
		tk.hit || hitTakeStarts.length === 0 ? hitAt + (duration * 2 * Math.asin(tk.at)) / Math.PI + TAKE_DELAY_MS : Math.min(...hitTakeStarts),
	);
	const takeEnd = takes.length ? Math.max(...takeStarts) + TAKE_MS : 0;
	// コマのバーの区間が満ちるまでの時間: ボールや人が着くまでと、打った人が振り抜いて構えに戻るまでと、コーンを移し終えるまでの長いほう（tick が手を終える時刻）
	const stepMs0 = Math.max(hitAt + duration, swings ? swingStart + SWING_MS + HOLD_MS + RETURN_MS : 0, takeEnd);
	return { duration, dropMs, preMs, swingStart, hitAt, takeStarts, takeEnd, stepMs0 };
}
/**
 * 前の手の球が飛んでいる途中から始める手（データの startAt。書き手の指摘 2026-12-06。drv006）。前の手の球は、線の長さの割合 cut の所
 * （ネットを越えた所。Court.astro の tails）で前の手が終わり、続き（path[data-kind="tail"]）を次の手の始まりから飛ばす。
 * 球が cut の所に着く時刻の、球が飛ぶ時間に対する割合（ボールは eb = sin(t·π/2) で進むので、その逆）
 */
const cutTime = (cut: number) => (2 / Math.PI) * Math.asin(Math.min(1, Math.max(0, cut)));
/** 手の球が飛ぶ時間（showNow の duration と同じ数え方: 球と、球の時間を決める人の動き。回り続ける人・つないだ先の動きは入れない） */
function flightOf(frame: Element) {
	const balls = [...frame.querySelectorAll<SVGPathElement>('path[data-kind="ball"]')];
	const others = [...frame.querySelectorAll<SVGPathElement>('path[data-kind="move"]:not([data-flow]):not([data-glide-in])')];
	return handTiming(balls, others, undefined, false, []).duration;
}
/**
 * 回り続ける人の動き（Court.astro の data-flow。書き手が決めた 2026-12-05。drv005）の位置。
 * legs は経由点・行き先の、動き始めからの差。動きの進み u（0〜1）に比例して、道のりの上を同じ速さで進む（経由点でも止まらず、ゆるめない）。
 * u が 1 を少し超えたときは、最後の線をそのまま延ばした所を返す（手の終わりのこまが終わりの時刻を少し過ぎたとき。showNow の drawFlow）
 */
function flowPath(legs: [number, number][]) {
	const pts: [number, number][] = [[0, 0], ...legs];
	const lens = legs.map((p, k) => Math.hypot(p[0] - pts[k][0], p[1] - pts[k][1]));
	const total = lens.reduce((a, b) => a + b, 0);
	return (u: number): [number, number] => {
		let rest = u * total;
		for (let k = 0; k < legs.length; k++) {
			if (rest <= lens[k] || k === legs.length - 1) {
				const f = lens[k] ? Math.max(0, k === legs.length - 1 ? rest / lens[k] : Math.min(1, rest / lens[k])) : 1;
				const [a, b] = [pts[k], pts[k + 1]];
				return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
			}
			rest -= lens[k];
		}
		return pts[pts.length - 1];
	};
}
/** 走る人の踏み込んだ形（人ごとに1回だけ組み立てて覚える） */
const stepFigs = new WeakMap<Element, SideFigure>();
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
	const input = poseInputOf(side)!;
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
	let stepFig = stepFigs.get(side);
	if (!stepFig) stepFigs.set(side, (stepFig = sideFigure({ ...input, bodyBack: 0, angles: { knee: 35, lean: 20, shoulder: -5, elbow: 20, paddle: -25 }, legs: { near: [28, 25], far: [-18, 12] } })));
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
/**
 * 戻る道のりが長い人は、戻る時間を延ばす（2026-12-05。4th011・4th013: トランへ上がった球出し役が約2.6m を0.7秒で戻り、
 * いちばん速い所で約7m/s になった。書き手は drv004 で約9m/s を速すぎると言った）。
 * 人は動き出しの REWIND_RAMP_MS で速さを上げ、同じ速さで進み、着く前の REWIND_RAMP_MS で速さを下げて止まる（rewindAt）。
 * いちばん長く戻る人の道のり d から、戻る時間を d ÷ 人のふつうの速さ（shotSpeedKmh.move。12km/h）+ REWIND_RAMP_MS 以上にすると、
 * いちばん速い所が 12km/h を超えない（2.6m なら約1.14秒）。短い道のりは今までどおり REWIND_MS（そのときは 12km/h より遅い）
 */
const REWIND_RAMP_MS = REWIND_MS / 2;
const REWIND_FT_PER_MS = (shotSpeedKmh.move * 1000) / 3600 / 0.3048 / 1000;
const rewindMs = (ft: number) => Math.max(REWIND_MS, Math.ceil(ft / REWIND_FT_PER_MS + REWIND_RAMP_MS));
/** 戻る動きの、時刻 ms（0〜dur）までに進んだ割合（0〜1）。速さは 0 から直線で上がり、同じ速さで進み、直線で 0 まで下がる（跳ばず、速さも途切れない） */
const rewindAt = (ms: number, dur: number) => {
	const r = Math.min(REWIND_RAMP_MS, dur / 2);
	const v = 1 / (dur - r);
	const u = Math.max(0, Math.min(dur, ms));
	if (u < r) return (v * u * u) / (2 * r);
	if (u > dur - r) return 1 - (v * (dur - u) ** 2) / (2 * r);
	return v * (u - r / 2);
};
const BALL_FADE_MS = 300;

/**
 * 球の線（path[data-kind="ball"]）の長さ。線の形は動かしても変わらないので、1本につき1回だけ測って覚える。
 * 長さを測るたびに、ブラウザは図を並べ直してから測る（動かしている途中で測ると、毎こま並べ直しが1回増える）。
 * 0 は覚えない（見えていない図では 0 を返すブラウザがあるため。見えたときに測り直す）
 */
const pathLengths = new WeakMap<SVGPathElement, number>();
function lengthOf(path: SVGPathElement): number {
	const known = pathLengths.get(path);
	if (known !== undefined) return known;
	const len = path.getTotalLength();
	if (len > 0) pathLengths.set(path, len);
	return len;
}
/** 線の長さの割合 ratio の位置にあるボール（地面の位置と高さ ft） */
type BallPos = { x: number; y: number; h: number };
const ballAt = (path: SVGPathElement, ratio: number): BallPos => {
	const p = path.getPointAtLength(lengthOf(path) * ratio);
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
 * 球の線の形: 線の長さを 40 等分した 41 点（横から見た帯に描く通り道。0 が打つ所、40 が手の終わりの位置）と、打ち出す向き。
 * 線の形は動かしても変わらないので、1本につき1回だけ測って覚える（前は手が切り替わるたびに 41 点を測り直していた。2026-12-03）。
 * 隠れている手の線もそのまま測る（Chrome は見えている線と同じ値を返す）。測れなかったとき（長さ 0。隠れた線を測れないブラウザ）は覚えず、
 * 見えたときに測り直す（lengthOf と同じ）
 */
type BallGeo = { pts: BallPos[]; dir: [number, number] };
const ballGeos = new WeakMap<SVGPathElement, BallGeo>();
function ballGeo(path: SVGPathElement): BallGeo {
	const known = ballGeos.get(path);
	if (known) return known;
	const len = lengthOf(path);
	const pts = Array.from({ length: 41 }, (_, j) => ballAt(path, j / 40));
	// 打ち出す向き: 線の始まりから 3（図の単位）先までの向き（打つ人の道具が、パドルを打球の向きへ動かすのに使う）
	const a = pts[0];
	const z = path.getPointAtLength(Math.min(len, 3));
	const n = Math.hypot(z.x - a.x, z.y - a.y) || 1;
	const geo: BallGeo = { pts, dir: [(z.x - a.x) / n, (z.y - a.y) / n] };
	if (len > 0) ballGeos.set(path, geo);
	return geo;
}
/** 隠れている手の線でも測れるように、測れなかったときだけ、測る間その手を見せて測る（前の startBall と同じ） */
function ballGeoShown(path: SVGPathElement): BallGeo {
	const geo = ballGeo(path);
	if (ballGeos.has(path)) return geo;
	const f = path.closest<SVGSVGElement>('svg.frame');
	if (!f || f.style.display !== 'none') return geo;
	f.style.display = '';
	const shown = ballGeo(path);
	f.style.display = 'none';
	return shown;
}
/** 人の動きの線（data-shift のないもの）の、始まりから終わりへの差。1本につき1回だけ測って覚える（0 は覚えない） */
const moveDeltas = new WeakMap<SVGPathElement, [number, number]>();
function moveDelta(m: SVGPathElement): [number, number] {
	const known = moveDeltas.get(m);
	if (known) return known;
	const len = m.getTotalLength();
	const start = m.getPointAtLength(0);
	const end = m.getPointAtLength(len);
	const d: [number, number] = [end.x - start.x, end.y - start.y];
	if (len > 0) moveDeltas.set(m, d);
	return d;
}
/** 線の要素の点 (x, y) に、その要素の transform をかけた位置（transform は前と同じく DOM の consolidate で読む。lib/attr-store.ts） */
const transformed = (el: SVGGraphicsElement, x: number, y: number): [number, number] => {
	const m = consolidatedMatrix(el);
	return m ? [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f] : [x, y];
};
/**
 * 両手に球を持つ人（Court.astro の twoBallIds。書き手の指示 2026-12-01。vly009）の、投げない手の球を手に合わせる。
 * 上から見た図: 腕の先（.arm は右手、.arm2 は左手）が止まった形から動いた分だけ動かす（せーので両手を出すそぶりで、両手とも前へ出る）。
 * 横から見た図: 手のひら（素手の見えない面 .side-paddle の真ん中。投げる手の球が乗る所）から data-dy（体の側）ずらした所に置く。
 * 人や腕を動かす処理のあと（毎こまの最後）に呼ぶ
 */
/** 手ごとの、手に持った球と、それを合わせる腕・パドル（変わらないので、手ごとに1回だけ探して覚える。毎コマ探していた） */
type Held = { top: { b: SVGGElement; v: number[]; arm: SVGLineElement | null | undefined }[]; side: { c: SVGCircleElement; sg: SVGGElement | null; pad: SVGLineElement | null | undefined }[] };
const helds = new WeakMap<Element, Held>();
function syncHeld(frame?: Element) {
	if (!frame) return;
	let h = helds.get(frame);
	if (!h) {
		h = {
			top: [...frame.querySelectorAll<SVGGElement>('.held-ball')].map((b) => ({
				b,
				v: b.dataset.held!.split(',').map(Number),
				arm: b.closest('.arm-set')?.querySelector<SVGLineElement>(b.dataset.heldArm === 'arm2' ? '.arm2' : '.arm:not(.arm2)'),
			})),
			side: [...frame.querySelectorAll<SVGCircleElement>('.side-held-ball')].map((c) => {
				const sg = c.previousElementSibling as SVGGElement | null;
				return { c, sg, pad: sg?.querySelector<SVGLineElement>('.side-paddle') };
			}),
		};
		helds.set(frame, h);
	}
	h.top.forEach(({ b, v, arm }) => {
		const [x, y, hx, hy, r] = v;
		const [ax, ay] = arm ? transformed(arm, Number(getAttr(arm, 'x2')), Number(getAttr(arm, 'y2'))) : [hx, hy];
		setAttr(b, 'transform', `translate(${x + ax - hx} ${y + ay - hy}) scale(${r})`);
	});
	// 横から見た図の球は、人のまとまり（すぐ前の要素。薄く描く）の外に置いてあるので、まとまりの transform（前後の動き）もかける
	h.side.forEach(({ c, sg, pad }) => {
		if (!sg || !pad) return;
		const n = (a: string) => Number(getAttr(pad, a));
		const [mx, my] = transformed(sg, ...transformed(pad, (n('x1') + n('x2')) / 2, (n('y1') + n('y2')) / 2));
		setAttr(c, 'cx', String(mx));
		setAttr(c, 'cy', String(my + Number(c.dataset.dy)));
	});
}

/**
 * 手が終わったときに出る表示（「得点」「〇 の勝ち」「失敗」「×」「残りNつ」）と、トラップの間の「トラップ」「受ける」の出方と、弾む輪の光の筋
 * （書き手と決めた 2026-12-01: 文字の形と色は今のまま、出方を少し可愛く。3つの案から選んだ案 C）。
 * 文字を <g class="label-fx"> に入れ、出る・消える動きはこの g にかける（styles/court.css の「表示の出方」）。文字の on の付け外しは今までどおり。
 * 「得点」「〇 の勝ち」のまわりと、上から見た図の弾む輪のまわりには、コーンの「はじける」印と同じ光の筋を足す
 */
const SVG_NS = 'http://www.w3.org/2000/svg';
const fxNum = (n: number) => String(Math.round(n * 1000) / 1000);
const svgEl = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>) => {
	const el = document.createElementNS(SVG_NS, tag);
	for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, typeof v === 'number' ? fxNum(v) : v);
	return el;
};
/** 表示の文字の種類（出方を分ける） */
const labelKindOf = (t: SVGTextElement) =>
	// 判定役のサイン: 丸は「得点」と同じ（ふわっと上がって、光の筋）、アウトとバツは「×」と同じ（ぐらっと揺れる）
	t.classList.contains('call-good') ? 'point'
	: t.classList.contains('call-label') ? 'x'
	: t.classList.contains('point-label') ? 'point'
	: t.classList.contains('banner') ? 'fail'
	: t.classList.contains('win-label') ? 'win'
	: t.classList.contains('miss-x') ? 'x'
	: t.classList.contains('miss') ? 'left'
	: 'trap';
/** 中心 (cx, cy)・半径 (rx, ry) の楕円の外に、n 本の光の筋（長さ len）を並べた g */
const raysAround = (cls: string, cx: number, cy: number, rx: number, ry: number, n: number, len: number, phase: number) => {
	const g = svgEl('g', { class: cls });
	g.style.transformOrigin = `${fxNum(cx)}px ${fxNum(cy)}px`;
	for (let k = 0; k < n; k++) {
		const a = (k / n) * Math.PI * 2 + phase;
		const [ca, sa] = [Math.cos(a), Math.sin(a)];
		g.append(svgEl('line', { class: k % 2 ? 'ray-b' : 'ray-a', x1: cx + ca * rx, y1: cy + sa * ry, x2: cx + ca * (rx + len), y2: cy + sa * (ry + len) }));
	}
	return g;
};
/**
 * 手 frame の表示の文字を <g class="label-fx"> に入れ、光の筋を足す。光の筋の置き場所は文字の箱（getBBox）で決めるので、
 * frame が見えているとき（show で切り替えた直後）に呼ぶ。2回目からは何もしない
 */
function decorateLabels(frame: SVGSVGElement) {
	if (frame.dataset.labelFx !== undefined) return;
	frame.dataset.labelFx = '';
	frame.querySelectorAll<SVGTextElement>('.point-label, .win-label, .miss-x, .end-label.miss, .trap-label, .call-label').forEach((t) => {
		const kind = labelKindOf(t);
		const wrap = svgEl('g', { class: `label-fx label-${kind}` });
		t.before(wrap);
		wrap.append(t);
		const bb = t.getBBox();
		const [cx, cy] = [bb.x + bb.width / 2, bb.y + bb.height / 2];
		wrap.style.transformOrigin = `${fxNum(cx)}px ${fxNum(cy)}px`;
		// 「得点」「勝ち」が出るときに、文字のまわりに光の筋がはじける（生成りとライムを交互に）
		if (kind === 'point' || kind === 'win') {
			const n = kind === 'win' ? 10 : 6;
			wrap.prepend(raysAround('label-rays', cx, cy, bb.width / 2 + 0.5, bb.height / 2 + 0.4, n, kind === 'win' ? 1.1 : 0.7, Math.PI / n));
		}
	});
	// 球が弾んだ所の輪（上から見た図だけ。横から見た帯は輪だけ）: 輪のまわりに光の筋が4本はじける
	frame.querySelectorAll<SVGGElement>('.bounce:not(.side-bounce)').forEach((b) => {
		const c = b.querySelector('circle');
		if (!c) return;
		const [x, y, r] = ['cx', 'cy', 'r'].map((k) => Number(c.getAttribute(k)));
		b.append(raysAround('bounce-rays', x, y, r * 1.5, r * 1.5, 4, r * 1.3, Math.PI / 4));
	});
}

/**
 * 図のアニメーションのコマを、1つの requestAnimationFrame にまとめて回す（書き手の指示 2026-12-03: 無駄に重い処理を直す）。
 * どの図の、どの動き（手の動き・手の切り替わりの混ぜ・判定役のサイン・ループで戻る動き）も requestFrame で予約し、
 * 1つのコマの中で、予約した順に呼ぶ（ブラウザの requestAnimationFrame と同じ順）。呼んでいる間の属性の書き込みは控えにため
 * （lib/attr-store.ts の batch）、全部呼び終えてから、DOM と違う値だけを書く。1コマの中で描き直して元に戻る属性を DOM に書かず、
 * ほかの図の線の長さなどを読む前に、DOM を書き換えないため
 */
type FrameJob = { id: number; cb: FrameRequestCallback; live: boolean };
let frameJobs: FrameJob[] = [];
const frameIds = new Map<number, FrameJob>();
let frameSeq = 0;
let frameRaf = 0;
function runFrame(now: number) {
	frameRaf = 0;
	const jobs = frameJobs;
	frameJobs = [];
	batch(() => {
		for (const j of jobs) {
			frameIds.delete(j.id);
			if (!j.live) continue;
			j.live = false;
			// 1つの動きで失敗しても、ほかの動きは続ける（ブラウザの requestAnimationFrame と同じ）
			try {
				j.cb(now);
			} catch (e) {
				if (typeof reportError === 'function') reportError(e);
				else console.error(e);
			}
		}
	});
}
/** 次のコマで cb を呼ぶ（返す番号は cancelFrame に渡す） */
function requestFrame(cb: FrameRequestCallback): number {
	const id = ++frameSeq;
	const j = { id, cb, live: true };
	frameIds.set(id, j);
	frameJobs.push(j);
	// requestAnimationFrame はそのとき決まっているものを呼ぶ（開発用のチェックが、測る図の時計をあとから差し替えるため）
	if (!frameRaf) frameRaf = requestAnimationFrame(runFrame);
	return id;
}
/** 予約を取り消す。次のコマに呼ぶものがなくなったら、requestAnimationFrame も取り消す（時計を差し替える前の予約を残さないため） */
function cancelFrame(id: number) {
	const j = frameIds.get(id);
	if (!j) return;
	j.live = false;
	frameIds.delete(id);
	if (frameRaf && !frameJobs.some((x) => x.live)) {
		cancelAnimationFrame(frameRaf);
		frameRaf = 0;
		frameJobs = [];
	}
}

/** 判定役の構えとサインの形（data-judge-poses を読み解いた結果。人ごとに覚える） */
const judgePoses = new WeakMap<Element, { ready: JudgePose; sign: JudgePose }>();
function judgePosesOf(g: HTMLElement | SVGElement) {
	let p = judgePoses.get(g);
	if (!p) judgePoses.set(g, (p = JSON.parse(g.dataset.judgePoses!) as { ready: JudgePose; sign: JudgePose }));
	return p;
}
/** ホームポジションの形（奥行きで決まる角度ごと）を、人ごとに1つ覚える（手が切り替わっても、同じ角度なら組み立て直さない） */
const homeFigs = new WeakMap<Element, { key: string; fig: SideFigure }>();
/** 決めのポーズで描いた止まった形（data-pose-static。人ごとに1回だけ組み立てて覚える） */
const staticFigs = new WeakMap<Element, SideFigure>();
function staticFigureOf(g: SVGGElement): SideFigure {
	let f = staticFigs.get(g);
	if (!f) staticFigs.set(g, (f = sideFigure({ ...poseInputOf(g)!, angles: JSON.parse(g.dataset.poseStatic!) as PoseAngles, bodyBack: Number(g.dataset.poseBodyBack) })));
	return f;
}

/** 範囲だけを再生する図で、終わりの手のあとに止めて見せる最短の時間（その手の印を見せる時間が長ければ、そちら。pauseBefore） */
const RANGE_END_MS = 400;
/**
 * 図の手のうち、決めた範囲だけを1回再生する図（トップページの帯。書き手と決めた 2026-12-03。src/config/hero.ts・HeroCarousel.astro）。
 * 図を含む要素の data-anim-range="開始の手-終わりの手"（1から数える）で決める。書いていない図（ドリルのページ・練習メニュー）は、今までどおり全部の手を繰り返す。
 * - 動かす前は、開始の手の始まりの形で見せる（前の手からつながない。人と球は、その手の始まりの位置から動き出す）。
 * - 終わりの手が終わったら、その手の印を見せきるまで止めてから court-anim:rangeend を知らせ、終わりの形のまま止まる（最初の手へは戻らない）。
 * - court-anim:restart を受けたら、開始の手の始まりの形から、もう一度範囲を再生する。
 * - 「視差効果を減らす」設定では、終わりの手の止まった図（その手の印まで描いた形）を見せる。
 * 戻り値は 0 から数えた手の番号。範囲が図の手の数を超えるときは、図の中に収める
 */
function rangeOf(root: HTMLElement, n: number): { from: number; to: number } | undefined {
	const holder = root.closest('[data-anim-range]');
	const m = (holder ? getAttr(holder, 'data-anim-range') : null)?.match(/^(\d+)-(\d+)$/);
	if (!m || n === 0) return undefined;
	const from = Math.min(n - 1, Math.max(0, Number(m[1]) - 1));
	return { from, to: Math.min(n - 1, Math.max(from, Number(m[2]) - 1)) };
}

function setup(root: HTMLElement) {
	// 書き出しで前のコマと同じ要素を印にしたもの（lib/frame-pack.ts）を、元の要素の写しに戻す。コマを読むどの処理よりも先に行う
	unpackScope(root);
	const frames = [...root.querySelectorAll<SVGSVGElement>('svg.frame')];
	// 範囲だけを再生する図（トップページの帯）。ほかの図では undefined で、最初の手（home = 0）から全部の手を繰り返す
	const range = rangeOf(root, frames.length);
	const home = range?.from ?? 0;
	// ワンバウンドさせるために下がる人のすばやい1歩（Court.astro の quickStep）: 「手の番号:線の番号（data-i）」の組
	const quickMoves = new Set((root.dataset.quickMoves ?? '').split(',').filter(Boolean));
	// 横から見た人の止まった形を、動かす前に覚えておく（ホームポジションを毎コマこの形の上に重ねる）
	frames.forEach((f) => f.querySelectorAll('[data-side-player]').forEach(keepBase));
	// コマのバー（Court.astro）: 手ごとの区間（ボタン）。今の手の区間は、手の進み具合（--p: 0〜1）だけ満ちる
	const steps = root.querySelector<HTMLElement>('[data-steps]');
	const dots = [...root.querySelectorAll<HTMLElement>('[data-step-dot]')];
	const fills = dots.map((d) => d.querySelector<HTMLElement>('.anim-step-bar'));
	/** 今の手 i の区間を p まで満たす（前の手は満ちたまま、先の手は空） */
	const fillTo = (i: number, p: number) => {
		fills.forEach((f, k) => f?.style.setProperty('--p', String(k < i ? 1 : k > i ? 0 : p)));
	};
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
	let current = home;
	// 「視差効果を減らす」設定のときは自動再生せず、コマのバーで1手ずつ切り替えて静止した図を見せる
	const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	// 動かしてよいか。見る人が止める操作はない（書き手と決めた 2026-11-30: 止める必要はない）。
	// false にするのは、トップページのカルーセルが端のカードを止めるとき（court-anim:pause）だけ
	let playing = !reduce;
	// 画面に見えているか（見えていない間は動かさない）
	let visible = false;
	let raf = 0;
	/** 回り続ける人（data-flow）を、手が終わったあと次の手が始まるまで動かすこま */
	let flowRaf = 0;
	let blendRaf = 0;
	let topRaf = 0;
	let signRaf = 0;
	/**
	 * 再生の速さ（図のデータの playbackRate。Court.astro の data-playback-rate。書き手の指摘 2026-12-05。drv005）。書いていない図は 1。
	 * 図の時計そのものをこの倍率で進める: この図の動きは、時刻を clock()、次のこまを clockFrame・nextFrame（渡す時刻も図の時計）、
	 * 待ち（手と手の間・1周のあとの間）を later で数える。手の長さや球の速さなどデータの時間はそのままで、見た目だけが同じ倍率で速くなる。
	 * 押した長さなど、見る人の操作の時間は本当の時計のまま数える
	 */
	const rate = Math.min(3, Math.max(0.5, Number(root.dataset.playbackRate) || 1));
	/** 図の時計（ミリ秒）。本当の時計の rate 倍で進む。測るときに時計を差し替えられるよう、呼ぶたびに performance.now を読む */
	const clock = () => performance.now() * rate;
	/** 画面の1こまの、図の時計での長さ */
	const frameMs = FRAME_MS * rate;
	/** 次のこまで cb を呼ぶ（渡す時刻は図の時計） */
	const clockFrame = (cb: FrameRequestCallback) => requestFrame((now) => cb(now * rate));
	/** 図の時計で ms たったら cb を呼ぶ */
	const later = (cb: () => void, ms: number) => window.setTimeout(cb, ms / rate);
	/** 次の描画で cb を呼び、そのあとで手に持った球を手に合わせる（syncHeld。どの動かし方のあとでも手から離れないように） */
	const nextFrame = (cb: FrameRequestCallback) =>
		clockFrame((now) => {
			cb(now);
			syncHeld(frames[current]);
		});
	// CSS で動かす印（弾む輪・線の名前の出方・コーンの光など）も、同じ倍率で速める。操作の印（タップの矢印 .anim-tap）は除く
	if (rate !== 1) {
		const speedUp = () => {
			for (const a of root.getAnimations({ subtree: true })) {
				const target = (a.effect as KeyframeEffect | null)?.target;
				if (a.playbackRate !== rate && !(target instanceof Element && target.closest('.anim-tap'))) a.playbackRate = rate;
			}
		};
		root.addEventListener('animationstart', speedUp);
		root.addEventListener('transitionrun', speedUp);
	}
	// 上から見た人をボールへ向ける: 人ごとの向ける角度（上体・腕。打つ前後に弱める前の角度）と、最後に回した時刻
	const trackRot = new Map<string, [number, number]>();
	/** 両手でパドルを持つ人の、腕を肩で回す割合（track。両手のコマは 0、片手のコマは 1 へ移す） */
	const twoK = new Map<string, number>();
	let trackT = 0;
	let timer = 0;

	const stop = () => {
		cancelFrame(raf);
		cancelFrame(flowRaf);
		cancelFrame(blendRaf);
		cancelFrame(topRaf);
		cancelFrame(signRaf);
		clearTimeout(timer);
	};
	/** 判定役（data-judge-poses）を、構えからサインの形へ動かす（instant: すぐにサインの形にする。止まった図） */
	const signUp = (frame: Element, instant: boolean) => {
		const judges = [...frame.querySelectorAll<SVGGElement>('[data-judge-poses]')].map((g) => ({
			g,
			input: poseInputOf(g)!,
			...judgePosesOf(g),
		}));
		if (judges.length === 0) return;
		// signU: サインの形へどこまで動かしたか（0〜1）。次の手へ移るときに、そこから構えへ戻す（signDown）
		if (instant) return judges.forEach((j) => (renderJudge(j.g, j.input, j.sign), (j.g.dataset.signU = '1')));
		const t0 = clock();
		const step = (now: number) => {
			const u = Math.min(1, (now - t0) / SIGN_MS);
			judges.forEach((j) => {
				renderJudge(j.g, j.input, mixJudge(j.ready, j.sign, easeInOut(u)));
				j.g.dataset.signU = String(u);
			});
			if (u < 1) signRaf = clockFrame(step);
		};
		signRaf = clockFrame(step);
	};
	/**
	 * サインの形から構えへ戻す（出すときと同じ SIGN_MS、関節の角度で）。前の手 from でサインを出していた判定役を、今の手 frame で構えへ動かす。
	 * 毎こま、止まった形に戻す処理（tick の restoreSide）のあとに描く（tick より後に予約する）
	 */
	const signDown = (from: Element, frame: Element) => {
		const judges = [...from.querySelectorAll<SVGGElement>('[data-judge-poses][data-sign-u]')].flatMap((g0) => {
			const u0 = Number(g0.dataset.signU);
			delete g0.dataset.signU;
			const g = frame.querySelector<SVGGElement>(`[data-judge][data-side-player="${g0.dataset.sidePlayer}"]`);
			if (!g || !(u0 > 0)) return [];
			const { ready, sign } = judgePosesOf(g0);
			return [{ g, input: poseInputOf(g)!, ready, start: mixJudge(ready, sign, easeInOut(Math.min(1, u0))) }];
		});
		if (judges.length === 0) return;
		const draw = (u: number) => judges.forEach((j) => renderJudge(j.g, j.input, mixJudge(j.start, j.ready, easeInOut(u))));
		draw(0);
		const t0 = clock();
		const step = (now: number) => {
			const u = Math.min(1, (now - t0) / SIGN_MS);
			draw(u);
			if (u < 1) signRaf = clockFrame(step);
		};
		signRaf = clockFrame(step);
	};

	/**
	 * 手 i を始めるときにボールがある位置（= それより前で最後に打った手の終わり）。
	 * 人が動くだけの手では、この位置にボールを置いておく。どの手から見ても同じになるよう、手の並びだけで決める。
	 * 使う手（球を打たない手）が来たときに初めて測り、覚えておく（図の準備の時間を縮める。前は準備のときに全部の手で測っていて、
	 * そのとき全部の手が見えているので、ブラウザが全部の手を一度に並べ直していた。練習メニューで開くときの待ちの大半だった。2026-12-03）
	 */
	const startBalls = new Map<number, BallPos | undefined>();
	const startBall = (i: number): BallPos | undefined => {
		if (startBalls.has(i)) return startBalls.get(i);
		let last: BallPos | undefined;
		for (let k = i - 1; k >= 0; k--) {
			const p = frames[k].querySelector<SVGPathElement>('path[data-kind="ball"]');
			if (!p) continue;
			// 線の終わり（覚えた線の形の最後の点）。隠れている手で測れないブラウザでは、一時的に見せて測る（ballGeoShown）
			last = ballGeoShown(p).pts[40];
			break;
		}
		startBalls.set(i, last);
		return last;
	};

	/**
	 * 動かす準備まで済ませて、まだ動かし始めていない手（show の hold）。動かし始めるときに呼ぶ（playFrom）。
	 * 準備した形のまま待っている間だけ持つ（ほかの手を見せたら消す）。図を用意した直後に、見える所に入って動き出すとき、
	 * 同じ準備（show）を2回しないため（練習メニューで開いてから図が動き出すまでの待ちを縮める。2026-12-03）
	 */
	let prepared: ((done?: () => void) => void) | undefined;
	/** 一度でも手を切り替えたか（最初の切り替えまでは、全部の手が見えている） */
	let switched = false;

	/**
	 * 回り続ける人（data-flow）の、前の手の動きが終わる時刻（その手の始まり t0 + flowMs）。次の手へ自然に進んだとき（playFrom の cont）、
	 * 次の手の始まりをこの時刻まで戻して、手の切れ目で止まらないようにする（showNow の flowFrom）
	 */
	let flowEndAt: number | undefined;
	/**
	 * 手 i が、次の手（前の手の球の途中から始める手。データの startAt）へ球の続きを渡すなら、手を終える所（球の線の長さの割合。ネットを越えた所）。
	 * ふつうの手は undefined
	 */
	const cutOf = (i: number) => {
		const t = frames[i + 1]?.querySelector<SVGPathElement>('path[data-kind="tail"]');
		return t ? Number(t.dataset.cut) : undefined;
	};
	/** つなぐ動き（data-glide）の、手の終わりの速さ（ft/ミリ秒。人の ID ごと）。次の手のつないだ先の動き（data-glide-in）が、この速さで動き始める */
	const glideSpeeds = new Map<string, number>();
	/**
	 * 手 i を見せる。animate なら動かす（hold なら、動かす準備をして形を見せるだけにし、動かし始めは prepared に任せる）。
	 * cont: 前の手から自然に進んだ（タップやコマのバーで移ったのではない）。
	 * 準備の間の属性の書き込みは控えにため、最後にまとめて DOM に書く（lib/attr-store.ts。線の長さなどを読む前に DOM を書き換えない）
	 */
	function show(i: number, animate: boolean, done?: () => void, hold = false, cont = false) {
		batch(() => showNow(i, animate, done, hold, cont));
	}
	function showNow(i: number, animate: boolean, done?: () => void, hold = false, cont = false) {
		stop();
		prepared = undefined;
		/*
		 * 回り続ける人の手の切れ目（コードレビューの指摘 2026-12-05）: 前の手の動きはちょうど flowEndAt で止まる。次の手は、手の終わりを見つける
		 * こま・setTimeout・最初のこまのぶん遅れて始まるので、そのまま始めると、手の切れ目ごとに人が 2〜4こま止まって見えた。
		 * 自然に次の手へ進んだときだけ、この手の始まりを、前の手の動きが終わった時刻 flowEndAt にする（遅れた分を戻す。上限 FLOW_CARRY_MAX_MS。
		 * 球と人の時刻はそろったまま）。タップやコマのバーで移ったときは戻さない（その手の始まりから見せる）
		 */
		const flowFrom = cont && flowEndAt !== undefined ? Math.max(flowEndAt, clock() - FLOW_CARRY_MAX_MS * rate) : undefined;
		flowEndAt = undefined;
		// 手が切り替わる前の、横から見た人の形（次の手の始まりへなめらかにつなぐため）
		const prevSnap = animate && current !== i && frames[current]?.style.display !== 'none' ? snapshotSide(frames[current]) : undefined;
		// 前の手（判定役がサインを出していたら、この手で構えへ戻す。signDown）
		const fromFrame = animate && current !== i ? frames[current] : undefined;
		const prevTop = animate && current !== i && frames[current]?.style.display !== 'none' ? snapshotTop(frames[current]) : undefined;
		// 前の手の終わりのボールの位置（トラップは、球が届いた所から始める。線の先はパドルの少し手前で終わるため）
		const prevBall = (() => {
			if (!animate || current === i) return undefined;
			const cur = frames[current]?.querySelector('.ball');
			const m = (cur ? getAttr(cur, 'transform') : undefined)?.match(/translate\(([-\d.e]+)[ ,]+([-\d.e]+)\)/);
			return m ? { x: Number(m[1]), y: Number(m[2]) } : undefined;
		})();
		// 前の混ぜ途中で止めた残り（data-blend-ty）を消す
		root.querySelectorAll<HTMLElement>('[data-blend-ty], [data-move-ty]').forEach((g) => {
			delete g.dataset.blendTy;
			delete g.dataset.moveTy;
		});
		// 線の形（球の通り道の点・打ち出す向き・人の動き）は、手を切り替える前に読む（切り替えてから読むと、ブラウザが図を並べ直してから読むため）。
		// 次の手で打つ人の道具も、次の手の球の線を読む。ただし最初に見せるときは読まない: 用意した直後は、まだ全部の手が見えていて
		// （court.css で隠していたのを外したところ）、先に読むと全部の手を並べてから読むことになり、かえって遅い（2026-12-03 に測った）
		if (switched) {
			for (const f of [frames[i], frames[i + 1]]) f?.querySelectorAll<SVGPathElement>('path[data-kind="ball"]').forEach(ballGeo);
			frames[i].querySelectorAll<SVGPathElement>('path[data-kind="move"]').forEach((m) => m.dataset.shift === undefined && moveDelta(m));
		}
		switched = true;
		current = i;
		frames.forEach((f, k) => (f.style.display = k === i ? '' : 'none'));
		// 表示の文字の飾り（文字の箱を測る）は、手ごとに1回だけ、見せた直後に行う。手が空いたときに先に済ませる案は、隠れた手を見せて測るたびに
		// ページ全体を並べ直し、かえって長い処理が増えたのでやめた（2026-12-03 に測った）
		decorateLabels(frames[i]);
		dots.forEach((d, k) => {
			d.classList.toggle('active', k === i);
			if (k === i) d.setAttribute('aria-current', 'step');
			else d.removeAttribute('aria-current');
		});
		// 動かす手は空から満たしていく。止まった図（視差効果を減らす設定）は、その手まで満ちた形で見せる
		fillTo(i, animate ? 0 : 1);
		const frame = frames[i];
		// 点の目盛り: 動かす手は前の点から、止まった図は後の点を見せる
		setScore(scoreOf(frames[i], animate ? 'scoreBefore' : 'scoreAfter'), true);
		// 「得点」「残りNつ」「×」と「〇 の勝ち」は、動かす手では手が終わってから出す
		frames[i].querySelectorAll('[data-end], [data-win]').forEach((t) => t.classList.toggle('on', !animate));
		frames[i].classList.toggle('won', !animate && !!frames[i].querySelector('[data-win]'));
		// ループで消したボールを、次に見せるときは元に戻す
		frame.querySelectorAll<SVGElement>('.ball, .side-ball').forEach((b) => (b.style.opacity = ''));
		const ball = frame.querySelector<SVGGElement>('.ball')!;
		const balls = [...frame.querySelectorAll<SVGPathElement>('path[data-kind="ball"]')];
		const sideBall = frame.querySelector<SVGCircleElement>('.side-ball');
		// 前の手の球の続き（データの startAt。Court.astro の tails）: 前の手の球の線を写したもの。この手の始まりから、前の手の終わりの所から続けて飛ぶ
		const tails = [...frame.querySelectorAll<SVGPathElement>('path[data-kind="tail"]')];
		// 球を2つ以上同時に使う手: 2つ目からのボールは、1つ目のボールの絵を写して足す（どの球も同時に飛ぶ）。前の手の球の続きのボールも、続けて足す
		const ballEls = [...balls, ...tails].map((_, k) => {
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
		const traceOf = (b: SVGPathElement, k: number) => {
			let el = sideTrace;
			if (k > 0 && sideTrace) {
				el = frame.querySelector<SVGPathElement>(`.side-trace[data-k="${k}"]`);
				if (!el) {
					el = sideTrace.cloneNode(true) as SVGPathElement;
					el.dataset.k = String(k);
					sideTrace.after(el);
				}
			}
			// 覚えた線の形の点（測れなかった線は、見えた今測る）
			return { el, pts: ballGeo(b).pts };
		};
		const traces = balls.map(traceOf);
		/** 通り道 t を、線の長さの割合 ratio の所まで描く（from: 描き始める割合。前の手の球の続きは、前の手が終わった所から描く） */
		const traceTo = (t: ReturnType<typeof traceOf>, ratio: number, from = 0) => {
			const pts = t.pts.slice(Math.round(from * 40), Math.round(ratio * 40) + 1);
			if (t.el) setAttr(t.el, 'd', pts.length > 1 ? 'M' + pts.map((p) => `${sideX(p.h)} ${p.y}`).join(' L') : '');
		};
		const drawTrace = (ratio: number) => {
			for (const t of traces) traceTo(t, ratio);
		};
		const moves = [...frame.querySelectorAll<SVGPathElement>('path[data-kind="move"]')];
		const movers = moves.map((m) => {
			const g = frame.querySelector<SVGGElement>(`[data-player-id="${m.dataset.player}"]`);
			// 横から見た図の人も、奥行き（縦）だけ一緒に動かす
			const sg = frame.querySelector<SVGGElement>(`[data-side-player="${m.dataset.player}"]`);
			// 動く量は、線の長さではなく体の中心の差（data-shift）。線は丸と重ならないよう両端を縮めてあり、
			// 線の端まで動かすと、次の手で動いた先に描かれた人と位置がずれて、一瞬跳んで見えるため
			const shift = m.dataset.shift?.split(',').map(Number);
			// 経由点のある動き（Court.astro の via）: data-shift に、経由点と行き先の差が順に並ぶ（2つずつ）。最後が行き先
			const legs = shift && shift.length >= 4 && shift.length % 2 === 0 ? Array.from({ length: shift.length / 2 }, (_, k) => [shift[2 * k], shift[2 * k + 1]] as [number, number]) : undefined;
			const [dx, dy] = legs ? legs[legs.length - 1] : (shift ?? moveDelta(m));
			const delay = Number(m.dataset.delay) || 0;
			// すばやい1歩（quickMoves）は、反応の遅れのあと自分の速さ（data-ms）で動き、着いたら待つ。ほかは球が届くまでいっぱいに使って動く
			const quick = quickMoves.has(`${i}:${m.dataset.i}`) ? Number(m.dataset.ms) || SHOT_MS : undefined;
			// 回り続ける人（data-flow。Court.astro）: 経由点でも止まらず、同じ速さで動く（flowPath。時刻は下の flowMs）
			const flow = m.dataset.flow !== undefined;
			// 回り道（data-detour）の道: 曲線（data-curve）か経由点を結ぶ折れ線。つなぐ動き（data-glide・data-glide-in）も、この道を時刻で進む（drawGlide）
			const curve = m.dataset.curve?.split(',').map(Number);
			const path = m.dataset.detour !== undefined || m.dataset.glide !== undefined || m.dataset.glideIn !== undefined ? movePath(legs ?? [[dx, dy]], curve) : undefined;
			return {
				g,
				sg,
				dx,
				dy,
				delay,
				quick,
				flow,
				id: m.dataset.player ?? '',
				ms: Number(m.dataset.ms) || SHOT_MS,
				path,
				glide: m.dataset.glide !== undefined,
				glideIn: m.dataset.glideIn !== undefined,
				run: m.dataset.run !== undefined && sg ? runnerRig(sg) : undefined,
				// 回り道（data-detour）は経由点で止まらない（detourPath）。ほかの経由点のある動きは、経由点で一度止まる（viaPath）
				along: flow ? flowPath(legs ?? [[dx, dy]]) : legs ? (m.dataset.detour !== undefined ? detourPath(path!, delay === 0) : viaPath(legs, delay === 0)) : undefined,
			};
		});
		/** 人を動いた量（mx, my）の所に描く。横から見た人は奥行き（縦）だけ動かす */
		const placeMover = (g: SVGGElement | null, sg: SVGGElement | null, mx: number, my: number) => {
			if (g) setAttr(g, 'transform', `translate(${mx} ${my})`);
			// 手の切り替わりで形を混ぜている間は、前の手で動いた分の残り（data-blend-ty。lib/side-blend.ts）も足す。
			// 混ぜる側も同じ式で書けるように、動いた量を data-move-ty に残す
			if (sg) {
				if (sg.dataset.moveTy !== String(my)) sg.dataset.moveTy = String(my);
				setAttr(sg, 'transform', `translate(0 ${my + Number(sg.dataset.blendTy ?? 0)})`);
			}
		};
		const flowMovers = movers.filter((mv) => mv.flow);
		// つなぐ動き（data-glide）と、つないだ先の動き（data-glide-in）。時刻（手の始まりからの real）で道の上を進む（drawGlide）
		const glideOuts = movers.filter((mv) => mv.glide);
		const glideIns = movers.filter((mv) => mv.glideIn);
		/*
		 * つないだ先の動き: 手の始まりから、前の手の終わりの速さ（glideSpeeds。前の手から自然に進んだときだけ）のまま動き、
		 * 行き先の手前 GLIDE_RAMP.down でなめらかに止まる。速さが分からないとき（タップやコマのバーで移ったとき・最初に見せるとき）は、
		 * 止まった所から人のふつうの速さ（data-ms）まで上げて動く。dur: 着く時刻（手の長さは、これより短くしない）。
		 * 道が短くて、上げる時間と下げる時間が重なるとき（同じ速さで進む時間 len / cruise が (up + down) / 2 より短いとき）は、
		 * up と down を同じ割合で縮め、同じ速さで進む区間をなくす（コードレビューの指摘 2026-12-05。重なると人が後ろへ跳んだ）。
		 * 縮めても速さは cruise まで上がってから 0 まで下がるので、どんな長さでも人は跳ばず、速さも途切れない
		 */
		const glideInPlans = glideIns.map((mv) => {
			const len = mv.path!.len;
			const v0 = cont ? glideSpeeds.get(mv.id) : undefined;
			const cruise = v0 !== undefined && v0 > 0 ? v0 : len / Math.max(1, mv.ms);
			const ramp = { up: v0 !== undefined && v0 > 0 ? 0 : GLIDE_RAMP.up, down: GLIDE_RAMP.down };
			const flat = cruise > 0 ? len / cruise : 0;
			const k = Math.min(1, (2 * flat) / (ramp.up + ramp.down));
			const [up, down] = [ramp.up * k, ramp.down * k];
			return { mv, cruise, up, down, dur: flat + up / 2 + down / 2 };
		});
		glideSpeeds.clear();
		const glideInEnd = Math.max(0, ...glideInPlans.map((p) => p.dur));
		const lens = balls.map((b) => lengthOf(b));
		// 球の線の上の位置は、図を描き換える前に読む（描き換えたあとに読むと、ブラウザが読むたびに図を並べ直す）。
		// 線の始まり（打つ所）と終わり（手の終わりの位置）は変わらないので、ここで1回だけ読む。毎こま変わる位置はこまの初めに読む（tick）
		const ballStarts = balls.map((b) => ballGeo(b).pts[0]);
		const ballEnds = balls.map((b) => ballGeo(b).pts[40]);
		// 線はマスク側の線（.reveal）を伸ばして見せる。本体の線は点線・破線のまま描ける
		const reveals = balls.map((b) => frame.querySelector<SVGPathElement>(`path.reveal[data-i="${b.dataset.i}"]`));
		// 伸びている途中は、線の先端をボールの位置にぴったり合わせる（端は丸めない）。
		// 伸び切ったら全体を見せ、矢印の先も表示する（端を丸めて矢印の先まで覆う）
		const revealTo = (r: SVGPathElement | null, len: number, ratio: number, from = 0) => {
			if (!r) return;
			// 前の手の球の続き（tails）は、前の手が終わった所（線の長さの割合 from。ネットを越えた所）から見せる（前の手までの線は、前の手で見せた。
			// コードレビューの指摘 2026-12-06。続きの線が手前の半面にもかかり、この手の線の名前に重なっていた）。破線の始まりを from の所へずらす
			if (from > 0) {
				r.style.strokeDasharray = `${len * Math.max(0, Math.min(1, ratio) - from)} ${len * 10}`;
				r.style.strokeDashoffset = `${-len * from}`;
				r.style.strokeLinecap = ratio >= 1 ? 'round' : 'butt';
				return;
			}
			if (ratio >= 1) {
				r.style.strokeDasharray = 'none';
				r.style.strokeLinecap = 'round';
			} else {
				r.style.strokeDasharray = `${len * ratio} ${len + 10}`;
				r.style.strokeLinecap = 'butt';
			}
			r.style.strokeDashoffset = '0';
		};
		const setReveal = (k: number, ratio: number) => revealTo(reveals[k], lens[k], ratio);
		// バウンドの印: ボールがその位置を通ったときに出す（data-at = 線の長さに対する割合）。
		// 球が当たるコーン（data-cone-hit）も同じ時刻に光らせる（書き手と決めた 2026-11-30）
		// 前の手の球の続き（data-tail）のバウンドの印は、その球の進みで出す（tailPlans）
		const marks = [...frame.querySelectorAll<SVGGElement>('.bounce:not([data-pre-ring]):not([data-tail]), .cone[data-cone-hit]')];
		// 当たったあとに移すコーン（data-take。移す量）と、繰り返しの前に現れ直すコーン（data-loop。rewind が動かす）。
		// 当たっていないのに data-take があるコーンは、均等に並べる列で並び直すコーン（hit: false。当たったコーンと同じ時刻にすべる）
		const takes = [...frame.querySelectorAll<SVGGElement>('.cone[data-take]')].flatMap((g) => {
			const el = g.querySelector<SVGGElement>('.cone-move');
			const [dx, dy] = (getAttr(g, 'data-take') ?? '').split(',').map(Number);
			const hit = getAttr(g, 'data-cone-hit') !== null;
			return el && Number.isFinite(dx) && Number.isFinite(dy) ? [{ el, dx, dy, hit, at: Math.min(1, Number(getAttr(g, 'data-at')) || 1) }] : [];
		});
		const loopCones = [...frame.querySelectorAll<SVGGElement>('.cone[data-loop]')];
		// 手から弾ませる球の輪（弾んだ瞬間に出す）
		const preRings = [...frame.querySelectorAll<SVGGElement>('[data-pre-ring]')];
		// トラップの間だけ出す「トラップ」の文字
		const trapLabels = [...frame.querySelectorAll<SVGTextElement>('[data-trap-label]')];
		const setTrapLabels = (on: boolean) => trapLabels.forEach((t) => t.classList.toggle('on', on));
		// 手で投げる球を受けた人の「受ける」の文字（受けた勢いを吸収している間だけ）
		const carryLabels = [...frame.querySelectorAll<SVGTextElement>('[data-carry-label]')];
		const setCarryLabels = (on: boolean) => carryLabels.forEach((t) => t.classList.toggle('on', on));
		// 印を外すのは、付いているときだけ（付いていない印を外しても class を書き直すことになり、毎こま図の描き直しが増えるため。2026-12-03）
		const markOff = (m: Element) => {
			if (m.classList.contains('on') || m.classList.contains('pop')) m.classList.remove('on', 'pop');
		};
		const setPreRings = (on: boolean) =>
			preRings.forEach((m) => {
				if (on && !m.classList.contains('on')) m.classList.add('on', ...(animate ? ['pop'] : []));
				if (!on) markOff(m);
			});
		const showMarks = (ratio: number, list: SVGGElement[] = marks) =>
			list.forEach((m) => {
				const on = ratio >= Number(m.dataset.at) - 0.001;
				if (on && !m.classList.contains('on')) m.classList.add('on', ...(animate ? ['pop'] : []));
				if (!on) markOff(m);
			});
		// ボールを描く: コートの図ではボールを線の上（打つ人・受ける人のパドルの位置）に置き、高いほど少し大きく描く。
		// 高さは右の帯（横から見た図）で見せる。pos がなければ隠す
		const drawBall = (pos?: BallPos, k = 0) => {
			const el = ballEls[k] ?? { b: ball, s: sideBall };
			if (!pos) {
				setAttr(el.b, 'transform', 'translate(-10 -10) scale(0.55)');
				if (el.s) setAttr(el.s, 'cx', '-10');
				return;
			}
			const r = Math.min(BALL_R_MAX, BALL_R_GROUND + pos.h * BALL_R_PER_FT);
			setAttr(el.b, 'transform', `translate(${pos.x} ${pos.y}) scale(${r})`);
			if (el.s) {
				setAttr(el.s, 'cx', `${sideX(pos.h)}`);
				setAttr(el.s, 'cy', `${pos.y}`);
			}
		};
		/*
		 * 前の手の球の続き（tails）: 前の手の終わり（球が線の長さの割合 cut の所。前の手の球が飛ぶ時間の割合 tf）から、前の手と同じ時間の進み方で
		 * （前の手の球が飛ぶ時間 dur。前の手の duration と同じ数え方 flightOf）、この手の始まりから続けて飛ぶ。線・横から見た通り道・バウンドの印も、
		 * この球の進みで伸ばす・出す。打つ人はいない（上から見た人は、この球を指さない）。end: 着くまでの時間（この手の長さは、これより短くしない）
		 */
		const prevFlight = tails.length && frames[i - 1] ? flightOf(frames[i - 1]) : 0;
		const tailPlans = tails.map((p, j) => {
			const tf = cutTime(Number(p.dataset.cut));
			return {
				p,
				k: balls.length + j,
				tf,
				from: Number(p.dataset.cut),
				dur: Math.max(1, prevFlight),
				end: (1 - tf) * prevFlight,
				len: lengthOf(p),
				reveal: frame.querySelector<SVGPathElement>(`path.reveal[data-i="${p.dataset.i}"]`),
				marks: [...frame.querySelectorAll<SVGGElement>(`.bounce[data-tail="${p.dataset.i}"]`)],
				trace: traceOf(p, balls.length + j),
			};
		});
		const tailEnd = Math.max(0, ...tailPlans.map((tp) => tp.end));
		/** 前の手の球の続きを、この手の始まりから real（ミリ秒）たった所に描く */
		const drawTails = (real: number) =>
			tailPlans.forEach((tp) => {
				const e = Math.sin((Math.min(1, tp.tf + Math.max(0, real) / tp.dur) * Math.PI) / 2);
				drawBall(ballAt(tp.p, e), tp.k);
				revealTo(tp.reveal, tp.len, e, tp.from);
				showMarks(e, tp.marks);
				traceTo(tp.trace, e, tp.from);
			});
		/**
		 * 止まった図（視差効果を減らす設定。animate が false）では、前の手の球の続きを出さない（球・線・バウンドの印・横から見た通り道。
		 * コードレビューの指摘 2026-12-06）。止まった図は手を重ねないので、startAt のない図と同じ見た目にする
		 */
		const hideTails = () =>
			tailPlans.forEach((tp) => {
				drawBall(undefined, tp.k);
				revealTo(tp.reveal, tp.len, 0);
				tp.marks.forEach(markOff);
				traceTo(tp.trace, 0);
			});
		/** 球 k の打つ前（手から落とす・トラップ）の位置と、地面までの落ち方（時間 dropMs・pop は preTimeOf。handTiming と同じ数え方） */
		const preOf = (k: number) => {
			const time = balls[k] ? preTimeOf(balls[k]) : undefined;
			if (!time) return undefined;
			const { dropMs, pop } = time;
			// 手で投げる球（data-carry）: 打つ瞬間まで、球は投げる人の手に乗って動く（ボールの位置は毎こま手のひらから決める。carryAt）
			if (balls[k].dataset.carry !== undefined) {
				const st = ballStarts[k];
				return { carry: true, fx: st.x, fy: st.y, x: st.x, y: st.y, h0: st.h, dropMs, pop, fall: () => st.h };
			}
			const p = balls[k].dataset.pre!.split(',').map(Number);
			const th = balls[k].dataset.preFromH !== undefined ? Number(balls[k].dataset.preFromH) : undefined;
			// ボレーのトラップ（data-pre-pop）: 弾ませずに、打つ高さまで落ちてきたところで打つ（弾んで上がる時間はない。pop）
			// 受けた球の位置（前の手の終わり）。パドルの近く（2ft 以内）のときだけ使い、トラップの間にパドルの位置へ寄せる
			const near = th !== undefined && prevBall && Math.hypot(prevBall.x - p[0], prevBall.y - p[1]) < 2 ? prevBall : undefined;
			return {
				fx: near?.x ?? p[0],
				fy: near?.y ?? p[1],
				x: p[0],
				y: p[1],
				h0: th ?? HAND_FT,
				dropMs,
				pop,
				fall: pop ? popTo(th!, TRAP_POP_FT, ballStarts[k].h) : th !== undefined ? popArc(th, TRAP_POP_FT) : (u: number) => HAND_FT * (1 - u * u),
				carry: false,
			};
		};
		const reset = () => {
			setTrapLabels(false);
			setCarryLabels(false);
			showMarks(animate ? -1 : 1);
			// 移したコーンは当たる前の位置に戻す（止まった図でも、当たった位置に描く）。繰り返しの前に薄くしたコーンも戻す
			takes.forEach((tk) => removeAttr(tk.el, 'transform'));
			loopCones.forEach((g) => {
				removeAttr(g, 'transform');
				removeAttr(g, 'opacity');
			});
			balls.forEach((_, k) => setReveal(k, animate ? 0 : 1));
			// 動く人だけでなく、ループで最初の立ち位置へ戻した人（rewind）の移動も消す
			frame.querySelectorAll('[data-player-id], [data-side-player]').forEach((g) => setAttr(g, 'transform', ''));
			// 打つ動きの途中で止めたパドルと腕も元に戻す
			frame.querySelectorAll<SVGElement>('.paddle, .side-paddle, .side-grip, .side-hand, .arm-set').forEach((p) => removeAttr(p, 'transform'));
			frame.querySelectorAll<SVGElement>('.side-paddle, .side-grip, .arm, .paddle').forEach(restoreLine);
			// 両手でパドルを持つ人の左腕の見え方（topBlender が混ぜる）も元に戻す（混ぜている途中で手を切り替えたとき）
			frame.querySelectorAll<SVGElement>('.arm2[data-op]').forEach((a) => setAttr(a, 'opacity', a.dataset.op!));
			// グリップを見せるために手より前に動かしたパドル（data-grip-front）を、元の順（手が上）に戻す（コードレビューの指摘）
			frame.querySelectorAll('[data-side-player]').forEach((g) => {
				const hand = g.querySelector('.side-hand');
				const face = g.querySelector('.side-paddle');
				if (hand && face && hand.compareDocumentPosition(face) & Node.DOCUMENT_POSITION_FOLLOWING) face.after(hand);
			});
			frame.querySelectorAll<SVGLineElement>('.arm, .side-arm, .side-upperarm').forEach((a) => {
				for (const k of ['x1', 'y1', 'x2', 'y2']) if (a.dataset[k]) setAttr(a, k, a.dataset[k]!);
			});
			frame.querySelectorAll('[data-side-player]').forEach((g) => syncArm(g));
			// 決めのポーズで動かしたが、止まった形が決めのポーズでない人は、もとの止まった形に描き直す
			frame.querySelectorAll<SVGGElement>('[data-posed]:not([data-pose-static])').forEach((g) => {
				renderSide(g, stillFigureOf(g));
				delete g.dataset.posed;
			});
			// 決めのポーズで描いた人は、止まった形（構え）に描き直す
			frame.querySelectorAll<SVGGElement>('[data-pose-static]').forEach((g) => renderSide(g, staticFigureOf(g)));
			// ホームポジションを重ねた形も、止まった形に戻す
			frame.querySelectorAll('[data-side-player]').forEach(restoreBase);
			// 打つ手なら打つ人のパドルから、人が動くだけの手なら前の手の終わりの位置にボールを置く
			setPreRings(!animate && !!preOf(0));
			if (!balls.length) drawBall(startBall(i));
			balls.forEach((_, k) => {
				const pr = preOf(k);
				drawBall(animate && pr ? { x: pr.fx, y: pr.fy, h: pr.h0 } : (animate ? ballStarts : ballEnds)[k], k);
			});
			drawTrace(animate ? 0 : 1);
			if (animate) drawTails(0);
			else hideTails();
			syncHeld(frame);
		};
		reset();
		if (!animate) {
			movers.forEach(({ g, sg, dx, dy }) => {
				if (g) setAttr(g, 'transform', `translate(${dx} ${dy})`);
				if (sg) setAttr(sg, 'transform', `translate(0 ${dy})`);
			});
			signUp(frame, true);
			return;
		}
		// 打つ前に一度弾ませる球: 手前で弾んだボールが打点まで上がってから、打球が始まる
		// トラップなら、受けた高さから少し上がって落ちる。手から落とす球出しなら、手の高さから落ちる
		// （待つ時間は handTiming が数える）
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
		// 手で投げる球（data-carry）を投げる人: 手の初めは受ける形で、球を手に乗せたまま引き切りへ下がってから投げる（受ける形がある決めのポーズだけ）
		const carried = (b: SVGPathElement) => b.dataset.carry !== undefined;
		const rigs = balls.flatMap((b) => {
			const r = hitterRig(frame, b, loopBase(b.dataset.hitter), 'home');
			return r ? [Object.assign(r, { trap: trapped(b), carry: carried(b) && !!r.prepTo, hitter: b.dataset.hitter })] : [];
		});
		// 最後の手から間を入れずに最初の手へ続く図（glideLoops）では、最初の手で打つ人が、最後の手の後半で振りかぶる（戻す動き rewind がないため）
		const next = frames[i + 1] ?? (glideLoops() ? frames[0] : undefined);
		// 走って下がる人（data-run）は、走る形のまま次の手へつなぐので、この手の後半で振りかぶらない
		const runners = new Set(moves.filter((m) => m.dataset.run !== undefined).map((m) => m.dataset.player));
		const preps = next
			? [...next.querySelectorAll<SVGPathElement>('path[data-kind="ball"]')].flatMap((nb) => {
					if (runners.has(nb.dataset.hitter)) return [];
					// 次の手でトラップする人は、振りかぶらずに、打つ所の形で球を待つ。
					// 決めのポーズで動かす人（キッチンの外でトラップする人。drv003 のストロークのトラップ）は、球が飛んでくる後半に、
					// 構えから打つ瞬間の形（contact）へ移り、パドルを球の来る所に置いて受ける（2026-12-02。前は構えのまま球を迎え、
					// 球が届いてから打つ所の形へ移っていた）。キッチンの中で構えたままの人は、構えと打つ瞬間の形が同じなので変わらない
					if (trapped(nb)) {
						if (!nb.dataset.keyposes) return [];
						const r = hitterRig(frame, nb, next.querySelector<SVGGElement>(`[data-side-player="${nb.dataset.hitter}"]`));
						return r ? [Object.assign(r, { prepTo: [0, 0, 0] as Vec3 })] : [];
					}
					const r = hitterRig(frame, nb, next.querySelector<SVGGElement>(`[data-side-player="${nb.dataset.hitter}"]`));
					return r ? [r] : [];
				})
			: [];
		// この手で打つ人と、次の手（最後の手なら最初の手）で打つ人。上から見た図の向きと、横から見た図のホームポジションで同じものを使う
		const hitterIds = new Set(balls.map((b) => b.dataset.hitter));
		const prepIds = new Set([...(next ?? frames[0]).querySelectorAll<SVGPathElement>('path[data-kind="ball"]')].map((b) => b.dataset.hitter));
		// キッチンの中で打つ人（lib/side-figure.ts の holdsShotStance。書き手の指示 2026-12-01）は、打っていない間も打つ球の構えのまま待つ。
		// 横から見た図でホームポジションへ移らず、上から見た図でもパドルでボールを指さない（2つの図で同じ構えを見せる）
		const stanceIds = new Set(
			[...frame.querySelectorAll<SVGGElement>('[data-side-player]')].filter((g) => g.dataset.poseInput && holdsShotStance(poseInputOf(g)!)).map((g) => g.dataset.sidePlayer ?? ''),
		);
		// 判定役（data-judge）は、ホームポジションへ移らない（打たないので、構えとサインの形だけで描く）
		const judgeIds = new Set([...frame.querySelectorAll<HTMLElement>('[data-judge]')].map((g) => g.dataset.sidePlayer ?? ''));
		const weightOf = (id: string, s: number, t: number) => (stanceIds.has(id) || judgeIds.has(id) ? 0 : trackWeight(hitterIds.has(id), prepIds.has(id), s, t));
		// 上から見た人をボールへ向ける（全部の図に共通。書き手と決めた 2026-11-29）: 打っていない人は、上体を体の中心を軸にボールへ向け
		// （前から左右 TRACK_TORSO_MAX_DEG まで）、残りは腕とパドルを肩を軸に回して、パドルの先でボールを指す。
		// この手で打つ人は振り終わってから向け始め、次の手で打つ人は、この手の後半で元の構えへ戻す（次の手の始まりとつながる）。
		// 向ける角度（trackRot）は回す速さに上限を付けて追い、打つ前後に弱める割合（w）は時刻で決めて、あとから掛ける
		// （打つ人は、打つ瞬間に必ず元の構えにいる。速さの上限のせいで戻りきらないことがない）
		const track = (() => {
			if (!animate) return undefined;
			const groups = [...frame.querySelectorAll<SVGGElement>('[data-player-id]')];
			// 指せる球（選び方は下の target）。人が動くだけの手は、前の手の終わりに置いたボール（.ball）
			// from: 球を打つ所（打った人のパドル）。ペアの人が受ける球を追わない人は、ここを指して待つ（決まり1）
			// to: 球が着く所（線の終わり）。ペアの人が打つ球を追わない人は、ネットを越えるまで、ここを指して待つ（決まり2）
			const targets = balls.length
				? balls.map((b, k) => {
						const p = ballStarts[k];
						const q = ballEnds[k];
						return { el: ballEls[k].b, hitter: b.dataset.hitter, receiver: b.dataset.receiver, letGo: b.dataset.letGo, from: [p.x, p.y] as Vec, to: [q.x, q.y] as Vec };
					})
				: [{ el: ball as SVGGElement, hitter: undefined, receiver: undefined, letGo: undefined, from: undefined, to: undefined }];
			// ペア = 同じ側（同じコートの半分。上から見た向き data-facing が同じ）にいる人
			const facingOf = new Map(groups.map((g) => [g.dataset.playerId ?? '', g.dataset.facing]));
			const involved = new Set(targets.flatMap((tg) => [tg.hitter, tg.receiver]));
			const wrap = (d: number) => ((((d + 540) % 360) + 360) % 360) - 180;
			const deg = (y: number, x: number) => (Math.atan2(y, x) * 180) / Math.PI;
			const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));
			return (s: number, t: number) => {
				const now = clock();
				const maxStep = TRACK_DEG_PER_MS * Math.min(20 * rate, now - trackT);
				const trackT0 = trackT;
				trackT = now;
				// 見えているボールだけ（ループで消している間、まだ出していない球は数えない）
				const shownAll = targets.flatMap((tg) => {
					if (tg.el.style.opacity === '0' || /translate\(-10 -10\)/.test(getAttr(tg.el, 'transform') ?? '')) return [];
					const [x, y] = translateOf(tg.el);
					return [{ ...tg, x, y }];
				});
				for (const g of groups) {
					const id = g.dataset.playerId ?? '';
					// 球を見送る人（data-let-go。content.config.ts の letGo）は、その球をパドルで指さない（パドルを体の前に構えたまま通す。
					// 指すと、取りに行くように見える）。ほかに指す球がなければ、元の構えのまま
					const shown = shownAll.filter((b) => b.letGo !== id);
					const set = part(g, '.arm-set');
					const arm = part(g, '.arm');
					const paddle = part(g, '.paddle');
					const body = part(g, 'circle.body');
					if (!set || !arm || !paddle || !body) continue;
					// この手で打ち、次の手でも打つ人（ループの最後の手で打ち、最初の手で球出しする人など）は、小さいほうに合わせる（trackWeight）
					const w = weightOf(id, s, t);
					const [gx, gy] = translateOf(g);
					const [px, py] = translateOf(paddle);
					const cx = Number(getAttr(body, 'cx'));
					const cy = Number(getAttr(body, 'cy'));
					const sx = Number(getAttr(arm, 'x1'));
					const sy = Number(getAttr(arm, 'y1'));
					const tx = Number(getAttr(paddle, 'x2')) + px;
					const ty = Number(getAttr(paddle, 'y2')) + py;
					const dist = (b: { x: number; y: number }) => Math.hypot(b.x - gx - cx, b.y - gy - cy);
					const nearest = (bs: typeof shown) => bs.reduce<(typeof shown)[number] | undefined>((a, b) => (!a || dist(b) < dist(a) ? b : a), undefined);
					// ペアの人の球は追わない決まり（1・2）は、この手で打ちも受けもしない人（bystander）で、ペアがいる人だけが使う。
					// 打つ人と受ける人は、今までどおり自分の球を指す。1人で守る側の人にはペアがいないので、どちらの決まりも使わない
					const bystander = !involved.has(id);
					const isPartner = (pid?: string) => !!pid && pid !== id && facingOf.get(pid) === facingOf.get(id);
					// 決まり1. ペアの人が受ける球は追わない（書き手の指摘 2026-11-29: 取らない人のパドルも球へ寄り、取りに行くように見えた）。
					// ペアの人が受ける球（mate）を指す球から外し、ほかに見える球がなければ、その球を打つ所（打った相手のパドル）を指して待つ。
					// 打つ瞬間までは球がそこにあるので、指す先は跳ばない
					const mate = (b: (typeof shown)[number]) => bystander && isPartner(b.receiver);
					const watch = (b: (typeof shown)[number] | undefined) => (b?.from ? { ...b, x: b.from[0], y: b.from[1] } : b);
					// 決まり2. ペアの人が打つ球は、ネットを越えるまで追わない（書き手と決めた 2026-11-29: 手の初めに、ペアの人のパドルの上にある球の
					// ほうへいったん回ってから、相手へ飛ぶ球を追っていた）。球が自分の側にある間（打つ前と、打ってからネットを越えるまで）は、
					// その球が着く所（受ける相手のパドル。失敗した球は止まる所）を指して待ち、越えてから球を追う。
					// 「打つまで」待つだけでは足りない。球はすぐ横にいるペアの人のパドルから出るので、打った直後の球はまだ真横にあり、
					// そこから追うと、結局ペアの人のほうへ回ってから戻る（測った: gam002 の7手目の C で 65°、spd004 もしもの場面の2手目の D で 37° 行き過ぎた）。
					// ネットを越えた球は自分と受ける相手の間を相手へ向かうので、着く所を指していた向きから少し回るだけで追える（行き過ぎ 2〜20°）。
					// 前の向きのまま待つ案は前の手で見ていた人（もしもの場面の2手目なら、1手目に打った C）を指したままになるので取らない。
					// 球を2つ以上同時に使う手（dnk005 など）は、どの球を待つかが1つに決まらないので、この決まりは使わない（下の順で選ぶ）
					const one = balls.length === 1 ? targets[0] : undefined;
					const ownSide = (b: { y: number }) => (g.dataset.facing === 'down' ? b.y < COURT.net : b.y > COURT.net);
					const waitAt = bystander && one?.to && isPartner(one.hitter) && shown.length === 1 && ownSide(shown[0]) ? { x: one.to[0], y: one.to[1] } : undefined;
					// 指す先は、次の順で最初に当てはまるものにする。
					// 決まり2の待つ所 → 自分へ来る球 → 自分が打った球 → いちばん近い球（決まり1でペアの人が受ける球は除く）→ 決まり1の打つ所
					const target =
						waitAt ??
						nearest(shown.filter((b) => b.receiver === id)) ??
						nearest(shown.filter((b) => b.hitter === id)) ??
						nearest(shown.filter((b) => !mate(b))) ??
						watch(nearest(shown.filter(mate)));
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
					// 素手の人（.bare。両手を体の前で合わせる）は、腕だけを肩で回さない（両腕が離れるため）。上体の向きだけでボールへ向ける。
					// 両手でパドルを持つコマの人（.two-hand）も同じ（右肩を軸に回すと、左肩が体から離れる）。片手のコマとの切り替わりで跳ばないよう、
					// 腕を回す割合（twoK: 両手のコマは 0、片手のコマは 1）は BLEND_MS かけて移す
					const twoTo = g.classList.contains('two-hand') ? 0 : 1;
					const twoPrev = twoK.get(id) ?? twoTo;
					const twoStep = Math.min(20 * rate, now - trackT0) / BLEND_MS;
					const two = twoPrev + Math.max(-twoStep, Math.min(twoStep, twoTo - twoPrev));
					twoK.set(id, two);
					const armD = g.classList.contains('bare') ? 0 : aim[1] * w * two;
					// 変換は右から: 肩を軸に腕を回してから、体の中心を軸に上体ごと回す
					if (Math.abs(torso) < 0.01 && Math.abs(armD) < 0.01) removeAttr(set, 'transform');
					else setAttr(set, 'transform', `rotate(${torso} ${cx} ${cy}) rotate(${armD} ${sx} ${sy})`);
				}
			};
		})();
		/**
		 * 横から見た人のホームポジション（書き手の指示 2026-11-29）: 上から見た人がボールを指している間（trackWeight の重み w）、
		 * 横から見た人はホームポジションで構える。毎コマ、止まった形に戻して打つ動きを描き（restoreBase → 打つ動きの道具）、
		 * その上にホームポジションを w だけ重ねる（towardHome）。打つ瞬間（w = 0）は今までどおりの形。決まり:
		 * - 振り終わりで止める打ち方（フリック）を打った人は、この手の間は重ねない（振り終わりの形のまま止める決まりのほうを取る）
		 * - キッチンの中で打つ人（lib/side-figure.ts の holdsShotStance）は重ねない（打つ球の構えのまま待つ。weightOf が 0）
		 * - ロブに下がって走る人は、走り出したら重ねない（走る形を取る）。走り出す瞬間の形（ホームポジションを重ねた形）から、
		 *   向きを変える間（RUN_TURN）に走る形へ移る（runnerRig が、走り出す瞬間に描いてある形を覚えて混ぜる）
		 * - ホームポジションは、今いる奥行き（動いている人は動いた先までの途中）で決める（lib/side-figure.ts の homePoseAt）。
		 *   体の前後の位置は止まった形と同じにし、足が前後に滑らないようにする
		 */
		const holdIds = new Set(balls.filter((b) => b.dataset.hold !== undefined).map((b) => b.dataset.hitter));
		const running = new Set<string>();
		const homes = animate
			? [...frame.querySelectorAll<SVGGElement>('[data-side-player]')].map((g) => {
					const input = poseInputOf(g)!;
					const bodyBack = g.dataset.poseBodyBack !== undefined ? Number(g.dataset.poseBodyBack) : stillFigureOf(g).bodyBack;
					const figAt = (y: number) => {
						const angles = homePoseAt(y);
						const key = Object.values(angles).map((v) => v.toFixed(2)).join(',');
						let cache = homeFigs.get(g);
						if (cache?.key !== key) homeFigs.set(g, (cache = { key, fig: sideFigure({ ...input, angles, bodyBack }) }));
						return cache.fig;
					};
					// 今いる奥行き: 立つ位置に、この手で動いた量（data-move-ty）を足す。手の切り替わりの混ぜ残り（data-blend-ty）は、
					// 形の数のずれを打ち消すための移動なので足さない
					const depth = () => input.y + Number(g.dataset.moveTy ?? 0);
					return { g, id: g.dataset.sidePlayer ?? '', depth, figAt };
				})
			: [];
		// 止まった形に戻す・打つ動き・ホームポジション・切り替わりの混ぜは、どれも属性の控え（lib/attr-store.ts）の上で描く。
		// DOM に書くのはコマの終わりに1回、前のコマと違う値だけ（requestFrame）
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
		if (animate) rigs.forEach((r) => r.apply(r.trap ? AT_BALL : r.carry ? r.prepTo! : r.back));
		/** 運ぶ球 k の位置: 投げる人の手のひらに乗った所（横から見た図の手のひらから、高さと奥行きを決める。左右は打球の線の始まり） */
		const carryAt = (k: number, start: BallPos): BallPos => {
			const r = rigs.find((q) => q.carry && q.hitter === balls[k].dataset.hitter);
			if (!r?.palm) return start;
			const [px, py] = r.palm();
			const sg = frame.querySelector(`[data-side-player="${balls[k].dataset.hitter}"]`);
			return { x: start.x, y: py + translateOf(sg)[1], h: (px - sideX0) / sideK };
		};
		// パドルが打つ所を通る時刻（easeInOut で振るので、ease の逆で求める）
		const hitDelay = rigs.length ? SWING_MS * easeInv(rigs[0].contact) : 0;
		// 手の中の時刻と手の長さ（handTiming。flowPeriod の見積もりと同じ数え方）。
		// 回り続ける人の動き（data-flow）は入れない（手の長さ全体にならして動くので、球の時間を決めない）
		// つないだ先の動き（data-glide-in）も入れない（球を見て動くのではなく、手の始まりから動くので、着く時刻 glideInEnd を手の長さに足す）
		const timing = handTiming(
			balls,
			moves.filter((m) => m.dataset.flow === undefined && m.dataset.glideIn === undefined),
			hitDelay,
			rigs.length > 0,
			takes,
		);
		const { duration, dropMs, preMs, swingStart, hitAt, takeStarts, takeEnd } = timing;
		/*
		 * 次の手が、この手の球の途中から始まる（startAt）なら、この手は球がネットを越えた所（cut）で終える: 球が飛ぶ時間のうち span まで。
		 * 人の動き・次の手で打つ人の振りかぶり・上から見た人の向きも、span までに終える（球の進み方は今までどおり duration で決める）。
		 * 振り抜いて構えに戻るまでは手を終えない（戻り終えるまで、球はネットを越えた所で待つ）
		 */
		const cut = cutOf(i);
		const span = cut === undefined ? duration : cutTime(cut) * duration;
		const stepMs0 = Math.max(
			cut === undefined ? timing.stepMs0 : Math.max(hitAt + span, rigs.length > 0 ? swingStart + SWING_MS + HOLD_MS + RETURN_MS : 0, takeEnd),
			glideInEnd,
			tailEnd,
		);
		// 打った人が構えに戻り終える（またはコーンを移し終える）のが、球がネットを越える時刻より1こま以上遅いと、その間、球がネットの所で止まって見える。
		// 手に印（data-cut-late。遅れのミリ秒）を付け、anim-check が外れとして出す（コードレビューの指摘 2026-12-06）
		if (cut !== undefined) {
			const late = Math.max(rigs.length > 0 ? swingStart + SWING_MS + HOLD_MS + RETURN_MS : 0, takeEnd) - (hitAt + span);
			if (late > frameMs) frame.dataset.cutLate = String(Math.round(late));
			else delete frame.dataset.cutLate;
		}
		const drawTakes = (elapsed: number) =>
			takes.forEach((tk, k) => {
				const u = Math.min(1, Math.max(0, (elapsed - takeStarts[k]) / TAKE_MS));
				const e = easeInOut(u);
				setAttr(tk.el, 'transform', e > 0 ? `translate(${fxNum(tk.dx * e)} ${fxNum(tk.dy * e)})` : null);
			});
		// 回り続ける人（data-flow）がいる手: 人は手の始まりから、次の手が始まるまで（手と手の間 tail も含む）flowMs かけて同じ速さで動く。
		// flowMs は図の中でそろえる（flowPeriod）。この手がそれより短ければ、手を長くする（回り続ける人が受ける球は遅らせて出し（下の lead）、ほかの球は届いた所で待つ。人は動き続ける）。
		// 手と手の間は、回り続ける人が続けて動くなら 0（pauseBefore）なので、tail はふつう 0。最後の手のあとだけ、1周のあとの間が入る
		const tail = flowMovers.length ? flowTail(i) : 0;
		const flowMs = flowMovers.length ? Math.max(flowPeriod(), stepMs0 + tail) : 0;
		const stepMs = Math.max(stepMs0, flowMs - tail);
		const drawFlow = (elapsed: number) =>
			flowMovers.forEach(({ g, sg, along }) => {
				// 手の終わりのこまは、終わりの時刻を半こままで過ぎることがある（tick の tol）。そのこまも同じ速さで進め、次の手の始まりへ続ける
				// （終わりの位置で止めると、そのこまだけ遅く、次のこまで追いついて見えた）
				const [mx, my] = along!(Math.min(1 + frameMs / 2 / flowMs, Math.max(0, elapsed / flowMs)));
				placeMover(g, sg, mx, my);
			});
		// 回り続ける人が受ける球（受ける人が data-flow の動きをする）: 手を長くした分（stepMs − stepMs0）だけ、球を出すのを遅らせる。
		// 回り続ける人は手の終わり（flowMs − tail = stepMs）に打つ所に着くので、球もそこで着く（コードレビューの指摘 2026-12-05。
		// 遅らせないと、球が先に着いて浮いたまま待ち、人があとから寄ってきた）。遅らせる間は手の始まりの形のまま待つ（投げる人は球を持ったまま）
		const flowIds = new Set(moves.filter((m) => m.dataset.flow !== undefined).map((m) => m.dataset.player));
		const lead = balls.some((b) => flowIds.has(b.dataset.receiver)) ? stepMs - stepMs0 : 0;
		/*
		 * つなぐ動き（data-glide）: 動き出す時刻（打った瞬間 hitAt と反応の遅れのあと）から、手の終わり（と手のあとの間 glideTail。ふつうは 0）まで動く。
		 * 初めの GLIDE_RAMP.up で速さを上げ、あとは同じ速さ（cruise）で、手の終わりにちょうど行き先に着く。手の終わりの速さを覚えて、
		 * 次の手のつないだ先の動きに渡す（glideSpeeds）。手と手の間は入れない（pauseBefore）。最後の手から最初の手へつなぐ図は、
		 * 全員が最初の手の始まりの位置で終わるとき、1周のあとの間も入れない（playFrom の glideLoops）
		 */
		const glideTail = glideOuts.length && i < frames.length - 1 ? pauseBefore(i + 1) : 0;
		const glideEnd = stepMs + glideTail;
		const glideOutPlans = glideOuts.map((mv) => {
			const startAt = hitAt + mv.delay;
			const dur = Math.max(1, glideEnd - startAt);
			const up = Math.min(GLIDE_RAMP.up, dur / 2);
			return { mv, startAt, dur, up, cruise: mv.path!.len / (dur - up / 2) };
		});
		const drawGlide = (real: number) => {
			for (const p of glideInPlans) {
				const [mx, my] = p.mv.path!.at(rampDist(real, p.dur, p.cruise, p.up, p.down));
				placeMover(p.mv.g, p.mv.sg, mx, my);
			}
			for (const p of glideOutPlans) {
				const [mx, my] = p.mv.path!.at(rampDist(real - p.startAt, p.dur, p.cruise, p.up, 0));
				placeMover(p.mv.g, p.mv.sg, mx, my);
			}
		};
		const gliding = glideOuts.length > 0 || glideIns.length > 0;
		const fill = fills[i];
		// 前の手の球の続き（tails）がある手も、前の手が終わった時刻から始める（手の切れ目で球が止まらないように）
		let t0 = (flowMovers.length || glideIns.length || tails.length) && flowFrom !== undefined ? flowFrom : clock();
		if (flowMovers.length) flowEndAt = t0 + flowMs;
		if (glideOuts.length) flowEndAt = t0 + glideEnd;
		// 球の続きを次の手へ渡す手（cut）は、この手が終わる時刻を次の手へ渡す
		if (cut !== undefined) flowEndAt = t0 + stepMs;
		const tick = (now: number) => {
			// real: 手の始まりからの時間（コマのバー・回り続ける人・手の終わり）。elapsed: 球と打つ動きの時間（lead だけ遅れて始まる）
			const real = now - t0;
			const elapsed = Math.max(0, real - lead);
			// 球が飛ぶ間（打ったあと）の、この手の進みと球の位置（下の振り・球・人の動きで使う）
			const inPre = preMs > 0 && elapsed < preMs;
			const flight = Math.max(0, elapsed - hitAt);
			// 球の続きを次の手へ渡す手（cut）の球は、手の終わりのこま（終わりの時刻から半こままで）より先へは進めない（振り抜いて戻るのを待つ間も、
			// ネットを越えた所で待つ。次の手の続きは、そこから飛ぶ）
			const t = Math.min(1, (cut === undefined ? flight : Math.min(flight, span + frameMs / 2)) / duration);
			const eb = Math.sin((t * Math.PI) / 2); // ボール: 打った瞬間が速く、少しずつ減速する
			// 人の動き・振りかぶり・人の向きの進み（球の続きを次の手へ渡す手は span までに終える。ふつうの手は t と同じ）
			const tp = cut === undefined ? t : Math.min(1, flight / span);
			// 失敗した球（data-span）: ほかの球と同じ速さで進むので、線が短いぶん早く端に着き、そこで止まる
			const ballEs = inPre ? [] : balls.map((b) => Math.min(1, eb / (Number(b.dataset.span) || 1)));
			const ballPos = ballEs.map((e, k) => ballAt(balls[k], e));
			const fp = Math.min(1, Math.max(0, real) / Math.max(1, stepMs));
			fill?.style.setProperty('--p', String(fp));
			// 横から見た人を止まった形に戻してから、打つ動きを描く（ホームポジションは最後に重ねる）
			restoreSide();
			if (inPre) {
				rigs.forEach((r) => {
					// トラップする人: 球を受けた形から、振り始めまでに振りかぶる
					if (r.trap && elapsed < swingStart) r.apply(AT_BALL, r.back, easeInOut(Math.min(1, elapsed / Math.max(1, swingStart))));
					// 手で投げる人: 受ける形から、球を手に乗せたまま引き切りへ下がり（受けた勢いを下半身で吸収する）、振り始めまで止まる
					else if (r.carry && elapsed < swingStart) r.apply(r.prepTo!, r.back, easeInOut(Math.min(1, elapsed / Math.max(1, swingStart * CARRY_ABSORB))));
					else swingAt(r, elapsed - swingStart);
				});
				setTrapLabels(true);
				setCarryLabels(elapsed < swingStart * CARRY_ABSORB + 150);
				setPreRings(elapsed >= dropMs && pres.some((pr) => pr && !pr.pop));
				// 打つ前に弾ませる球（手から落とす・トラップ）は、球ごとに地面まで落ちて弾み、打点まで上がる
				pres.forEach((pr, k) => {
					const start = ballStarts[k];
					if (!pr) return drawBall(start, k);
					// 手で投げる球: 手のひらに乗せて運ぶ
					if (pr.carry) return drawBall(carryAt(k, start), k);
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
				drawFlow(real);
				drawGlide(real);
				drawTails(real);
				track?.(elapsed - swingStart, 0);
				homeMix(elapsed - swingStart, 0);
				raf = nextFrame(tick);
				return;
			}
			setPreRings(preMs > 0 && pres.some((pr) => pr && !pr.pop));
			// 「トラップ」の文字は、打つまで残す
			setTrapLabels(elapsed < hitAt + 150);
			setCarryLabels(false);
			// 振り: swingStart から振り、パドルが打つ所を通る瞬間（hitAt）にボールが飛び出す
			const s = elapsed - swingStart;
			rigs.forEach((r) => swingAt(r, s));
			// 次の手で打つ人は、この手の後半で振りかぶる
			// ほかの球と同じ構えから打つ打ち方（setup）は、手の初めのうちに構えへ移る
			preps.forEach((r) => {
				const from = r.setup ? 0 : PREP_FROM;
				const to = r.setup ? 0.35 : 1;
				// 手で投げる球を受ける人（prepTo）は、振りかぶらずに、受ける形へ移る
				if (tp > from) r.apply(r.prepFrom, r.prepTo ?? r.back, easeInOut(Math.min(1, (tp - from) / (to - from))));
			});
			showMarks(eb);
			drawTakes(elapsed);
			drawTrace(eb);
			balls.forEach((_, k) => {
				setReveal(k, ballEs[k]);
				drawBall(ballPos[k], k);
			});
			drawTails(real);
			track?.(s, tp);
			drawFlow(real);
			drawGlide(real);
			movers.forEach(({ g, sg, dx, dy, delay, quick, run, along, flow, glide, glideIn }) => {
				if (flow || glide || glideIn) return;
				// 動き出しが遅れる人は、遅れたぶん短い時間で同じ終わりの時刻に着く。すばやい1歩（quick）は、自分の速さで着いて待つ
				const tm = Math.min(1, Math.max(0, (flight - delay) / (quick ?? Math.max(1, span - delay))));
				const em = tm < 0.5 ? 2 * tm * tm : 1 - (-2 * tm + 2) ** 2 / 2;
				// 経由点のある動き（along）は、経由点を通って動く。ほかは行き先へまっすぐ
				const [mx, my] = along ? along(tm) : [dx * em, dy * em];
				placeMover(g, sg, mx, my);
				// 走る人: 走り出すこまでは、ホームポジションを重ねた形を先に描いてから走る形へ移す（runnerRig がその形を覚えて、そこから混ぜる）
				const id = sg?.dataset.sidePlayer ?? '';
				if (run && sg && tm > 0 && !running.has(id)) {
					const h = homeOf(id);
					const w = weightOf(id, s, tp);
					if (h && w > 0.001) towardHome(sg, h.figAt(h.depth()), w);
					running.add(id);
				}
				run?.(tm, flight - delay);
			});
			homeMix(s, tp);
			// 振り抜いて元の構えに戻るまでは、手を終えない（途中で次の手に切り替わると、パドルが跳ぶため）
			// 当たったコーンを移し終えるまでも、手を終えない
			// 回り続ける人のために長くした手（stepMs）も、終わるまで続ける。
			// 回り続ける人がいる手は、終わりの時刻にいちばん近いこま（半こま前から）で終える。終わりを過ぎたこまで終えると、そのこまは人が
			// 終わりの位置で止まって描かれ（次の手は次のこまから）、手の切れ目ごとに1こま止まって見えた。球と打つ動きは、終えるときに終わりの形にそろえる
			const tol = flowMovers.length || gliding || cut !== undefined ? frameMs / 2 : 0;
			const tEnd = Math.min(1, Math.max(0, elapsed + tol - hitAt) / span);
			if (tEnd < 1 || (rigs.length > 0 && s + tol < SWING_MS + HOLD_MS + RETURN_MS) || elapsed + tol < takeEnd || real + tol < stepMs) raf = nextFrame(tick);
			else {
				fill?.style.setProperty('--p', '1');
				// 球の続きを次の手へ渡す手（cut）は、このこまで描いた所（ネットを越えた所。時刻どおりの位置）のまま終える。
				// 次の手は、この手の終わりの時刻（flowEndAt）から、続きを時刻どおりに飛ばす（こまの間の動きがそろう）
				const whole = cut === undefined;
				if (whole) balls.forEach((_, k) => setReveal(k, 1));
				if (whole) showMarks(1);
				drawTakes(Infinity);
				if (whole) drawTrace(1);
				drawTails(Infinity);
				// ボールは消さずに、届いた位置に残す（次の手はそこから始まる）
				if (whole) balls.forEach((_, k) => drawBall(ballEnds[k], k));
				preps.forEach((r) => r.apply(r.prepTo ?? r.back));
				setScore(scoreOf(frame, 'scoreAfter'), false);
				frame.querySelectorAll('[data-end], [data-win]').forEach((t) => t.classList.add('on'));
				// 「〇 の勝ち」を出すときは、線の名前を薄くして重ならないようにする
				frame.classList.toggle('won', !!frame.querySelector('[data-win]'));
				// 判定役は、文字と同時にサインを出す
				signUp(frame, false);
				done?.();
				// つなぐ動きの、手の終わりの速さを次の手へ渡す（glideSpeeds）。手のあとの間（glideTail）があれば、その間も動き続ける
				for (const p of glideOutPlans) glideSpeeds.set(p.mv.id, p.cruise);
				if (glideOutPlans.length && real + tol < glideEnd) {
					const glideTick = (now2: number) => {
						const e = now2 - t0;
						drawGlide(e);
						if (e + frameMs / 2 < glideEnd) flowRaf = nextFrame(glideTick);
					};
					flowRaf = nextFrame(glideTick);
				}
				// 回り続ける人は、手と手の間（tail）も、次の手が始まるまで同じ速さで動き続ける（次の手の始まりの位置に着く）
				if (flowMovers.length && real + tol < flowMs) {
					const flowTick = (now2: number) => {
						const e = now2 - t0;
						drawFlow(e);
						if (e + frameMs / 2 < flowMs) flowRaf = nextFrame(flowTick);
					};
					flowRaf = nextFrame(flowTick);
				}
			}
		};
		if (!hold) raf = nextFrame(tick);
		else
			prepared = (d) => batch(() => {
				// 準備したときと同じに、今から動かし始める（上から見た人の向きを追う速さの上限も、今から数える）
				prepared = undefined;
				done = d;
				// 上から見た人の向きは準備したときから今までの時間の分だけ、ボールへ向け直す（前は、動かし始めるときにこの手を見せ直していて、
				// そのときに向け直していた。前の手から戻したときは、準備したときに向けきれていないことがある）
				track?.(-Infinity, 0);
				syncHeld(frame);
				t0 = clock();
				if (flowMovers.length) flowEndAt = t0 + flowMs;
				if (glideOuts.length) flowEndAt = t0 + glideEnd;
				if (cut !== undefined) flowEndAt = t0 + stepMs;
				trackT = t0;
				raf = nextFrame(tick);
			});
		// 横から見た人: 切り替えた瞬間から、ホームポジションを重ねた形で見せる（前の手の終わりの形とつなぐ前に重ねる）
		homeMix(-Infinity, 0);
		// 横から見た人: 前の手の終わりの形から、この手の形へ BLEND_MS でつなぐ（打つ動きのあとに混ぜるので、tick より後に呼ぶ）
		// 判定役: 前の手のサインの形から、構えへ戻す（tick より後に予約するので、止まった形に戻したあとに描ける）
		if (fromFrame) signDown(fromFrame, frame);
		if (prevSnap) {
			// この手で打つ人は、打つ瞬間（hitAt）の 8 割までに混ぜ終える
			const quick = new Map(balls.flatMap((b) => (b.dataset.hitter ? [[b.dataset.hitter, hitAt * 0.8] as [string, number]] : [])));
			const step = sideBlender(frame, prevSnap, new Set(moves.map((m) => m.dataset.player ?? '')), quick);
			// 切り替えた瞬間から前の形で見せる（次の描画を待つと、一瞬だけ次の手の形が見えるため）
			step(0);
			const b0 = clock();
			const blend = (now: number) => {
				if (!step(now - b0)) blendRaf = nextFrame(blend);
			};
			blendRaf = nextFrame(blend);
		}
		// 上から見た人: 構えが変わった人の腕とパドルを、前の手の終わりからつなぐ
		if (prevTop) {
			// この手で打つ人は、打つ瞬間（hitAt）の 8 割までに混ぜ終える（横から見た図と同じ）
			const step = topBlender(frame, prevTop, new Map(balls.flatMap((b) => (b.dataset.hitter ? [[b.dataset.hitter, hitAt * 0.8] as [string, number]] : []))));
			step(0);
			const t0 = clock();
			const blend = (now: number) => {
				if (!step(now - t0)) topRaf = nextFrame(blend);
			};
			topRaf = nextFrame(blend);
		}
		// 上から見た人を、切り替えた瞬間から前の手の終わりの向きで見せる（次の描画を待つと、一瞬だけ元の構えが見えるため）。
		// 構えをつなぐ（topBlender の step(0)）より後に呼ぶ: 腕を回す軸の肩は、つないだ形の肩にする
		track?.(-Infinity, 0);
		syncHeld(frame);
	}

	/** 要素の translate(x y) を読む */
	const translateOf = (el: Element | null): [number, number] => {
		const m = (el ? getAttr(el, 'transform') : undefined)?.match(/translate\(([-\d.e]+)[ ,]+([-\d.e]+)\)/);
		return m ? [Number(m[1]), Number(m[2])] : [0, 0];
	};
	/** 最初の手で、最初のボールが出る位置（手から弾ませる球なら弾む位置）。ループのつながりを見るのに使う */
	const firstBallStart = (): BallPos | undefined => {
		const p = frames[0].querySelector<SVGPathElement>('path[data-kind="ball"]');
		if (!p) return undefined;
		const pre = p.dataset.pre?.split(',').map(Number);
		if (pre) return { x: pre[0], y: pre[1], h: p.dataset.preFromH !== undefined ? Number(p.dataset.preFromH) : HAND_FT };
		return ballGeoShown(p).pts[0];
	};
	/**
	 * 最後の手 i から最初の手へ戻る: 人を最初の立ち位置まで動かし、ボールが最初の手の始まりとつながらなければ消す
	 */
	function rewind(i: number, done: () => void) {
		batch(() => rewindNow(i, done));
	}
	function rewindNow(i: number, done: () => void) {
		const frame = frames[i];
		const first = frames[0];
		const moves: { g: Element; from: [number, number]; to: [number, number]; top?: true }[] = [];
		// 回り続ける人（data-flow）が最初の手の始まりの位置に着く図では、その人は1周のあとの間も動き続けている（showNow の flowTail）ので、ここでは動かさない
		const flowing = new Set(flowLoops() ? [...frame.querySelectorAll<SVGPathElement>('path[data-kind="move"][data-flow]')].map((m) => m.dataset.player) : []);
		frame.querySelectorAll('[data-player-id]').forEach((g) => {
			const id = (g as HTMLElement).dataset.playerId;
			if (flowing.has(id)) return;
			const body = g.querySelector('circle.body');
			const body0 = first.querySelector(`[data-player-id="${id}"] circle.body`);
			if (!body || !body0) return;
			const to: [number, number] = [
				Number(getAttr(body0, 'cx')) - Number(getAttr(body, 'cx')),
				Number(getAttr(body0, 'cy')) - Number(getAttr(body, 'cy')),
			];
			moves.push({ g, from: translateOf(g), to, top: true });
			const sg = frame.querySelector(`[data-side-player="${id}"]`);
			// 横から見た人の前後の位置は、data-pose-input の y（立つ奥行き）で比べる（頭は形の path なので座標を持たない）
			const sg0 = first.querySelector<HTMLElement>(`[data-side-player="${id}"]`);
			const yOf = (el: Element | null | undefined) => Number((el ? poseInputOf(el) : undefined)?.y);
			if (sg && sg0 && Number.isFinite(yOf(sg)) && Number.isFinite(yOf(sg0))) moves.push({ g: sg, from: translateOf(sg), to: [0, yOf(sg0) - yOf(sg)] });
		});
		// ボール: 最初の手の始まりが、最後の手の終わりと同じ所でなければ（新しい球を出す、別の人から始まる）、消してから出し直す
		const lastP = [...frame.querySelectorAll<SVGPathElement>('path[data-kind="ball"]')][0];
		const end = lastP ? ballGeoShown(lastP).pts[40] : startBall(i);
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
		// 最初の手の始まりと位置が違うコーン（移したコーン。data-loop: 描いた位置から最初の位置までの量）は、すべって戻さない
		// （戻すと、相手が取り返したように見えるため）。戻る時間の前半で今の所で薄くして消し、後半で最初の位置に現れる
		const loopCones = [...frame.querySelectorAll<SVGGElement>('.cone[data-loop]')].map((g) => {
			const [dx, dy] = (getAttr(g, 'data-loop') ?? '').split(',').map(Number);
			return { g, dx: dx || 0, dy: dy || 0, move: g.querySelector<SVGGElement>('.cone-move') };
		});
		// 戻る時間: いちばん長く戻る人（上から見た図の道のり ft）に合わせる（rewindMs）
		const dur = rewindMs(Math.max(0, ...moves.filter((m) => m.top).map((m) => Math.hypot(m.to[0] - m.from[0], m.to[1] - m.from[1]))));
		const t0 = clock();
		const tick = (now: number) => {
			const t = Math.min(1, (now - t0) / dur);
			const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
			for (const c of loopCones) {
				if (t >= 0.5) {
					// 消えている間に最初の位置へ置き直し、当たった光も消す（最初の手のコーンは光っていない）
					setAttr(c.g, 'transform', `translate(${fxNum(c.dx)} ${fxNum(c.dy)})`);
					if (c.move) removeAttr(c.move, 'transform');
					if (c.g.classList.contains('on') || c.g.classList.contains('pop')) c.g.classList.remove('on', 'pop');
				}
				setAttr(c.g, 'opacity', t >= 1 ? null : fxNum(Math.abs(1 - 2 * t)));
			}
			// 人は道のりに合わせた速さの形（rewindAt）で動かす。腕・パドルの形（下）は今までどおり e で動かす
			const w = rewindAt(now - t0, dur);
			for (const m of moves) setAttr(m.g, 'transform', `translate(${m.from[0] + (m.to[0] - m.from[0]) * w} ${m.from[1] + (m.to[1] - m.from[1]) * w})`);
			if (fade) balls.forEach((b) => (b.style.opacity = String(Math.max(0, 1 - (now - t0) / BALL_FADE_MS))));
			holds0.forEach((r) => r.apply(r.follow, REST, e));
			// 最後の手で打った人は、もう最初の手の止まった形にいる（hitterRig の mode 'home'）ので、そこから振りかぶる（REST は次の形の止まった形）
			preps0.forEach((r, k) => r.apply(r.prepFrom === HERE && lastHitters.has(firstHitters[k]) ? REST : r.prepFrom, r.prepTo ?? r.back, e));
			if (t < 1) raf = nextFrame(tick);
			else done();
		};
		raf = nextFrame(tick);
	}

	/** 手 i が、次の手へ移る前に「得点」を消す手か（「得点」があり、勝ちが決まった手ではない） */
	// 判定役のサイン（.call-label）も、「得点」と同じく読める間見せてから消す
	const pointFades = (i: number) => !!frames[i]?.querySelector('.point-label, .call-label') && !frames[i].querySelector('[data-win]');

	/**
	 * 手 i の前の間。ふつうは PAUSE_MS（1手ずつ区切ると、誰が何を打ったかを読み取りやすい）。
	 * 手 i がトラップ（受けた球を面でポンと上げてから打つ）で始まるときは、受けた球の続きの動きなので、間を入れずに続ける。
	 * 回り続ける人（data-flow）が前の手から続けて動く手の前も、間を入れない（人は止まらずに回り続けるので、区切りの間で手を分けない。
	 * 間を入れると、人は間の分も動き続けるので、受ける人が打つ所に着くのが、球が着くより間の分だけ遅れた。コードレビューの指摘 2026-12-05。drv005）。
	 * 1周のあとの間（LOOP_PAUSE_MS）は今までどおり入れる（flowTail）
	 */
	const pauseBefore = (i: number) => {
		// 前の手の球が飛んでいる途中から始める手（startAt。tails）は、前の手の球の続きなので、間を入れない
		if (frames[i]?.querySelector('path[data-kind="tail"]')) return 0;
		// 勝ちが決まった手（「〇 の勝ち」）・失敗の手（「失敗」）と、球がコーンに当たった手のあとは、はじける印と勝ちの表示を見せるため、長めに止める（書き手の指摘 2026-12-01。gam004）
		// コーンを移す手（data-take）は、はじける印を手の中で見せ終えている（移し終えるまで手を終えない）ので、長めに止めない
		const hit = frames[i - 1]?.querySelector('[data-win], .cone[data-cone-hit]:not([data-take])') ? PAUSE_MS + HIT_HOLD_MS : 0;
		// 「得点」が出た手のあとは、「得点」が読めて消え終わるまで待つ（コーンに当たった手でもあれば、長いほう）
		if (pointFades(i - 1)) return Math.max(hit, POINT_HOLD_MS);
		if (hit) return hit;
		const b = frames[i]?.querySelector<SVGPathElement>('path[data-kind="ball"]');
		// 手で投げる球を受けて投げ返す手（data-carry="catch"）も、受けた球の続きの動きなので間を入れない
		if (b?.dataset.preFromH !== undefined || b?.dataset.carry === 'catch') return 0;
		const flowing = (f?: SVGSVGElement) => !!f?.querySelector('path[data-kind="move"][data-flow]');
		// つなぐ動き（data-glide）のある手のあとも、間を入れない（人が次の手の動きへ同じ速さで続くので、間で止めない。書き手の指摘 2026-12-05。drv004）
		if (frames[i - 1]?.querySelector('path[data-kind="move"][data-glide]')) return 0;
		return flowing(frames[i - 1]) && flowing(frames[i]) ? 0 : PAUSE_MS;
	};

	/**
	 * 回り続ける人（data-flow。書き手が決めた 2026-12-05。drv005）の、手 i のあとの間（次の手が始まるまで。この間も動き続ける）。
	 * 手と手の間は、回り続ける人が続けて動く手なら 0（pauseBefore）。勝ちの表示などで止める間があれば、その間も動き続ける。
	 * 最後の手のあとは、1周のあとの間（LOOP_PAUSE_MS）と最初の手の前の間（PAUSE_MS）。回り続ける人が最初の手の始まりの位置に着かない図では、
	 * 1周のあとは今までどおり止まって、最初の立ち位置へ戻す（rewind）
	 */
	const flowTail = (i: number) => (i < frames.length - 1 ? pauseBefore(i + 1) : flowLoops() ? LOOP_PAUSE_MS + PAUSE_MS : 0);
	/**
	 * 最後の手に、最初の手へつなぐ動き（data-glide）があり、全員が最初の手の始まりの位置で終わるか。そうなら、1周のあとの間を入れず、
	 * 最初の立ち位置へ戻す動き（rewind）もせずに、すぐ最初の手へ続ける（つないだ人が止まらないように。書き手の指摘 2026-12-05。drv004）
	 */
	let glideLoopsMemo: boolean | undefined;
	const glideLoops = () =>
		(glideLoopsMemo ??= (() => {
			const last = frames[frames.length - 1];
			if (frames.length < 2 || !last.querySelector('path[data-kind="move"][data-glide]')) return false;
			return [...last.querySelectorAll<SVGGElement>('[data-player-id]')].every((g) => {
				const id = g.dataset.playerId;
				const b1 = g.querySelector('circle.body');
				const b0 = frames[0].querySelector(`[data-player-id="${id}"] circle.body`);
				if (!b0 || !b1) return false;
				const m = last.querySelector<SVGPathElement>(`path[data-kind="move"][data-player="${id}"]`);
				const [dx, dy] = m ? (m.dataset.shift?.split(',').map(Number) ?? moveDelta(m)).slice(-2) : [0, 0];
				return Math.hypot(Number(getAttr(b1, 'cx')) + dx - Number(getAttr(b0, 'cx')), Number(getAttr(b1, 'cy')) + dy - Number(getAttr(b0, 'cy'))) < 0.05;
			});
		})());
	/** 最後の手で回り続ける人が、みな最初の手の始まりの位置に着くか（着くなら、1周のあとも止まらずに動き続ける） */
	let flowLoopsMemo: boolean | undefined;
	const flowLoops = () =>
		(flowLoopsMemo ??= (() => {
			const last = frames[frames.length - 1];
			const ms = [...last.querySelectorAll<SVGPathElement>('path[data-kind="move"][data-flow]')];
			return (
				ms.length > 0 &&
				ms.every((m) => {
					const id = m.dataset.player;
					const b1 = last.querySelector(`[data-player-id="${id}"] circle.body`);
					const b0 = frames[0].querySelector(`[data-player-id="${id}"] circle.body`);
					const sh = m.dataset.shift?.split(',').map(Number) ?? moveDelta(m);
					const [dx, dy] = sh.slice(-2);
					if (!b0 || !b1) return false;
					return Math.hypot(Number(getAttr(b1, 'cx')) + dx - Number(getAttr(b0, 'cx')), Number(getAttr(b1, 'cy')) + dy - Number(getAttr(b0, 'cy'))) < 0.05;
				})
			);
		})());
	/**
	 * 回り続ける人が1手で動く時間（手の始まりから次の手が始まるまで）。図の中の、回り続ける人がいる手でそろえる（手の切れ目でも速さが変わらないように）。
	 * 手ごとに、手の長さ（showNow の stepMs0。数え方は showNow と同じ handTiming。打つ振りが打つ所を通る時刻は、振りの形を組み立てる前なので、
	 * どの振りでも超えない長さで見積もる）と、あとの間（flowTail）を足し、いちばん長い手に合わせる。短い手は、その分だけ長くなる
	 * （回り続ける人が受ける球は、そのぶん遅く出して、人が打つ所に着くのと同時に着かせる。ほかの球は届いた所で待ち、人は動き続ける。showNow の lead）
	 */
	let flowPeriodMemo: number | undefined;
	const flowPeriod = () =>
		(flowPeriodMemo ??= Math.max(
			0,
			...frames.flatMap((f, i) => {
				if (!f.querySelector('path[data-kind="move"][data-flow]')) return [];
				const balls = [...f.querySelectorAll<SVGPathElement>('path[data-kind="ball"]')];
				const others = [...f.querySelectorAll<SVGPathElement>('path[data-kind="move"]:not([data-flow])')];
				// 移すコーン（showNow の takes と同じ選び方）
				const takes = [...f.querySelectorAll<SVGGElement>('.cone[data-take]')].flatMap((g) => {
					const [dx, dy] = (getAttr(g, 'data-take') ?? '').split(',').map(Number);
					return g.querySelector('.cone-move') && Number.isFinite(dx) && Number.isFinite(dy) ? [{ hit: getAttr(g, 'data-cone-hit') !== null, at: Math.min(1, Number(getAttr(g, 'data-at')) || 1) }] : [];
				});
				return [handTiming(balls, others, undefined, balls.some((b) => b.dataset.hitter !== undefined), takes).stepMs0 + flowTail(i)];
			}),
		));

	/** 手 i から動かし続ける。cont: 前の手から自然に進んだ（タップやコマのバーで移ったのではない。showNow の flowFrom） */
	function playFrom(i: number, cont = false) {
		// 準備だけ済ませて待っている手なら、そこから動かし始める（同じ準備をし直さない）
		const start = prepared && i === current ? prepared : (cb: () => void) => show(i, true, cb, false, cont);
		start(() => {
			if (!playing) return;
			// 範囲だけを再生する図（rangeOf）: 終わりの手の印を見せきったら知らせて、そのまま止める
			if (range && i >= range.to) {
				timer = later(() => {
					if (!playing) return;
					playing = false;
					root.dispatchEvent(new Event('court-anim:rangeend'));
				}, Math.max(RANGE_END_MS, pauseBefore(i + 1)));
				return;
			}
			const last = i === frames.length - 1;
			if (!last) {
				const pause = pauseBefore(i + 1);
				const next = () => playFrom(i + 1, true);
				if (!pointFades(i)) {
					timer = later(next, pause);
					return;
				}
				// 「得点」（同じ手の「×」も一緒に）を、次の手へ移る POINT_HOLD.out 前から消し始める
				timer = later(() => {
					if (!playing) return;
					frames[i].querySelectorAll('[data-end]').forEach((t) => t.classList.remove('on'));
					timer = later(next, POINT_HOLD.out);
				}, pause - POINT_HOLD.out);
				return;
			}
			// 最後の手から最初の手へつなぐ動きがある図（glideLoops）: 間を入れず、つないだ動きが終わる時刻（flowEndAt）に最初の手を始める
			if (glideLoops()) {
				root.dispatchEvent(new Event('court-anim:loopend'));
				const wait = flowEndAt !== undefined ? Math.max(0, flowEndAt - clock()) : 0;
				timer = later(() => playing && playFrom(0, true), wait);
				return;
			}
			// 最後の手: 少し止めて見せてから、最初の立ち位置へ戻し、最初の手へ
			timer = later(() => {
				if (!playing) return;
				// 1周し終えたことを知らせる（トップページのカルーセルが、次の図へ送るのに使う。図はこのまま最初の手へ戻る）
				root.dispatchEvent(new Event('court-anim:loopend'));
				// 戻す道に入ったら、最後の手のつなぐ動き（data-glide）の速さと終わりの時刻を捨てる（コードレビューの指摘 2026-12-05）。
				// 残すと、戻したあとの最初の手で、つないだ先の人が覚えていた速さで急に動き出し、手の始まりも flowEndAt に引き戻される。
				// 速さは手の終わり（done のあと）に覚えるので、ここ（そのあとの時刻）で捨てる。
				// 回り続ける人が1周のあとも動き続ける図（flowLoops）の flowEndAt は、戻したあとに使うので残す（flow と glide は一緒に書けない）
				glideSpeeds.clear();
				if (!flowLoops()) flowEndAt = undefined;
				rewind(i, () => {
					// 回り続ける人が1周のあとの間も動き続ける図（flowLoops）は、その動きが終わる時刻（flowEndAt）に、最初の手を始める
					// （最初の手の前の間 PAUSE_MS は、もう回り続ける人の動きの時間 flowTail に入っている。遅れて始めると、人が止まって見える）
					const wait = flowLoops() && flowEndAt !== undefined ? Math.max(0, flowEndAt - clock()) : PAUSE_MS;
					if (playing) timer = later(() => playFrom(0, true), wait);
				});
			// 最後の手のあと LOOP_PAUSE_MS - REWIND_MS（0.4秒）止まってから戻り始める。戻る時間は道のりで 0.7秒から延びる（rewindMs）ので、
			// 1周のあとの間は「0.4秒＋戻る時間＋PAUSE_MS」になり、長く戻る図では 1.1秒より長い
			}, LOOP_PAUSE_MS - REWIND_MS);
		});
	}

	/**
	 * コマのバーの区間を押したら、その手へ移り、そこから動き続ける（止めない。書き手と決めた 2026-11-30）。
	 * 「視差効果を減らす」設定では、その手の止まった図を見せる
	 */
	const go = (k: number) => {
		if (reduce) return show(k, false);
		playing = true;
		playFrom(k);
	};
	dots.forEach((d, k) => d.addEventListener('click', () => go(k)));
	/*
	 * バーを指やマウスでなぞると、なぞった区間の手へ移る。押してすぐ離したとき（タップ・クリック）は、上の click で移る
	 * （読み上げやキーボードで押したときも click だけが来るので、移すのは click に任せる）。
	 * 横に 6px 以上動かしたら、なぞる操作とみなして指を捕まえ、区間が変わるたびに移る。離したあとに来る click は捨てる（同じ手から始め直さないように）
	 */
	const stepAt = (x: number) => {
		let k = dots.findIndex((d) => x < d.getBoundingClientRect().right);
		if (k < 0) k = dots.length - 1;
		return k;
	};
	let drag: { id: number; x: number; on: boolean; k: number } | undefined;
	let swallowUntil = 0;
	steps?.addEventListener('pointerdown', (e) => {
		if (!e.isPrimary || e.button !== 0) return;
		// 新しく押したら、前になぞった操作の click を捨てる決まりは終わり（なぞってすぐ押した区間へも移れるように）
		swallowUntil = 0;
		drag ={ id: e.pointerId, x: e.clientX, on: false, k: -1 };
	});
	steps?.addEventListener('pointermove', (e) => {
		if (!drag || e.pointerId !== drag.id) return;
		if (!drag.on) {
			if (Math.abs(e.clientX - drag.x) < 6) return;
			drag.on = true;
			steps.setPointerCapture(e.pointerId);
		}
		const k = stepAt(e.clientX);
		if (k === drag.k) return;
		drag.k = k;
		go(k);
	});
	const endDrag = (e: PointerEvent) => {
		if (!drag || e.pointerId !== drag.id) return;
		if (drag.on) swallowUntil = performance.now() + 400;
		drag = undefined;
	};
	steps?.addEventListener('pointerup', endDrag);
	steps?.addEventListener('pointercancel', endDrag);
	steps?.addEventListener(
		'click',
		(e) => {
			if (performance.now() > swallowUntil) return;
			swallowUntil = 0;
			e.stopPropagation();
			e.preventDefault();
		},
		true,
	);
	/*
	 * 図をタップして手を送る・戻す（書き手と決めた 2026-12-01。短い動画のアプリと同じ操作）。
	 * 図（今の手の svg）の右半分をタップ・クリックすると次の手へ、左半分だと前の手へ移り、コマのバーと同じく、そこから動き続ける。
	 * 最初の手で左は最後の手へ、最後の手で右は最初の手へ回る。図にフォーカスがあるときは ← → でも同じに動く。
	 * ただし、トップのカルーセルでは、最後の手で右は次のカードへ、最初の手で左は前のカードへめくる（stepBy の court-anim:edge）。
	 * スクロールやカルーセルの横めくり（指を動かした操作）では移らない。押してから離すまでに TAP_MOVE_PX 以上動いたか、
	 * TAP_MS より長く押していたら、タップではないとみなす（指で動かすと、ふつうは click 自体が来ないが、念のため）。
	 * トップのカルーセルで端だけ見えているカードは、カルーセルが先に click を受けて、そのカードを全部見えるまでめくるだけにする（HeroCarousel.astro）
	 */
	const stage = root.querySelector<HTMLElement>('.anim-stage');
	const TAP_MOVE_PX = 10;
	const TAP_MS = 600;
	// タップした側に一瞬出す「‹」「›」の印（court.css の .anim-tap）
	const tapMark = document.createElement('span');
	tapMark.className = 'anim-tap';
	tapMark.setAttribute('aria-hidden', 'true');
	stage?.append(tapMark);
	let tapMarkTimer = 0;
	const flashTap = (d: 1 | -1) => {
		if (!stage) return;
		// 図（svg）は .anim-stage より狭いことがある（縦長の図）ので、印は図の端の内側に置く
		const s = stage.getBoundingClientRect();
		const f = frames[current]?.getBoundingClientRect() ?? s;
		tapMark.textContent = d > 0 ? '›' : '‹';
		tapMark.classList.toggle('next', d > 0);
		tapMark.style.setProperty('--x', `${(d > 0 ? f.right : f.left) - s.left}px`);
		tapMark.style.setProperty('--y', `${(f.top + f.bottom) / 2 - s.top}px`);
		tapMark.classList.remove('on');
		void tapMark.offsetWidth;
		tapMark.classList.add('on');
		clearTimeout(tapMarkTimer);
		tapMarkTimer = window.setTimeout(() => tapMark.classList.remove('on'), 500);
	};
	const stepBy = (d: 1 | -1) => {
		const n = frames.length;
		// 最後の手で次へ・最初の手で前へ送るときは、図の外（トップページのカルーセル）に「端を越えた」と知らせる（court-anim:edge。detail は向き）。
		// カルーセルが隣のカードへめくると決めたら（preventDefault）、この図の中では回らない（書き手と決めた 2026-12-01。HeroCarousel.astro）。
		// 知らせを受ける所がないとき（ドリルのページ）と、隣のカードがないとき・もう全部見えているときは、今までどおり図の中で回る
		const edge = (d > 0 && current === n - 1) || (d < 0 && current === 0);
		if (edge && !root.dispatchEvent(new CustomEvent('court-anim:edge', { detail: d, cancelable: true }))) return;
		go((current + d + n) % n);
		flashTap(d);
	};
	let press: { id: number; x: number; y: number; t: number; moved: boolean } | undefined;
	stage?.addEventListener('pointerdown', (e) => {
		if (!e.isPrimary) return;
		press = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), moved: false };
	});
	stage?.addEventListener(
		'pointermove',
		(e) => {
			if (press && e.pointerId === press.id && Math.hypot(e.clientX - press.x, e.clientY - press.y) >= TAP_MOVE_PX) press.moved = true;
		},
		{ passive: true },
	);
	stage?.addEventListener('pointercancel', () => (press = undefined));
	stage?.addEventListener('click', (e) => {
		const p = press;
		press = undefined;
		if (e.button !== 0) return;
		if (p && (p.moved || performance.now() - p.t > TAP_MS || Math.hypot(e.clientX - p.x, e.clientY - p.y) >= TAP_MOVE_PX)) return;
		const f = (frames[current] ?? stage).getBoundingClientRect();
		stepBy(e.clientX >= (f.left + f.right) / 2 ? 1 : -1);
	});
	root.addEventListener('keydown', (e) => {
		if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
		if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
		e.preventDefault();
		stepBy(e.key === 'ArrowRight' ? 1 : -1);
	});
	/*
	 * ほかのスクリプトから止める・動かす（トップページのカルーセルが、端だけ見えているカードを止めるのに使う）。
	 * 動かすときは、止めた手の始まりから動かす。動いている図に court-anim:play を送っても、何もしない（手の途中で跳ばないように）
	 */
	root.addEventListener('court-anim:pause', () => {
		if (!playing) return;
		playing = false;
		stop();
	});
	// 最初の手から動かし直す（カルーセルが自動で送った先の図に使う。途中まで動いて止めてあった図も、最初の手から見せる）
	root.addEventListener('court-anim:restart', () => {
		if (reduce) return;
		playing = true;
		// 範囲だけを再生する図（rangeOf）: 開始の手へ、前の手からつながずに移る（その手の始まりの形を見せる）。
		// 開始の手を準備したまま待っているなら、そのまま使う。見えていないときは準備して待つ（見える所に入ったら io が動かす）
		if (range) {
			if (!(prepared && current === home)) {
				stop();
				current = home;
				show(home, true, undefined, true);
			}
			if (visible) playFrom(home);
			return;
		}
		if (visible) playFrom(0);
		// 見えていないときは、最初の手を準備して待つ（見える所に入ったら playFrom がそこから動かす）。
		// 最初の手を準備したまま待っているなら、そのままでよい（図を用意した直後に、選んだ派生形の図へ送られる合図など）。
		// ほかの手から戻るときは、前と同じく一度最初の手を見せて止めてから（前の手からのつなぎを捨てる）、つながない最初の手を準備する
		// （つなぎ（横から見た人・上から見た人・判定役のサイン）は描画のたびに進むので、準備したまま待つと裏で進み、動き出したときに手とずれる）
		else if (!(prepared && current === 0)) {
			if (current !== 0) {
				show(0, true);
				stop();
			}
			show(0, true, undefined, true);
		}
	});
	root.addEventListener('court-anim:play', () => {
		if (reduce || playing) return;
		playing = true;
		if (visible) playFrom(current);
	});

	// 画面に見えている間だけ動かす
	const io = new IntersectionObserver((entries) => {
		for (const e of entries) {
			visible = e.isIntersecting;
			if (e.isIntersecting && playing) playFrom(current);
			else if (!e.isIntersecting) stop();
		}
	});
	io.observe(root);
	if (reduce) {
		// 範囲だけを再生する図は、終わりの手（見どころ）の止まった図を見せる
		show(range ? range.to : 0, false);
	} else {
		// 動かす前は、最初の手（範囲だけを再生する図は開始の手）の始まりの形で見せる（終わりの形から始めると、再生が始まる瞬間に人やボールが跳ぶため）。
		// 見える所に入ったら、この準備のまま動かし始める（playFrom）
		show(home, true, undefined, true);
	}
}

/**
 * 準備を後に回した図（data-court-defer の中の図）を、いま準備する。準備を待つあいだに受けた合図は、準備のあとで送り直す。
 * 止める合図（court-anim:pause）だけを受けていたら、準備のあとも止めておく。
 * ほかのスクリプトからは図に court-anim:wake を送ると、合図を待たずに準備させられる（開発用の関節のチェックが、全部の図を測る前に使う。
 * 測る側は別の枠（iframe）にいて、このファイルの関数を直に呼べないため。src/components/dev/JointCheck.astro）
 */
const waking = new WeakMap<HTMLElement, (type?: string) => void>();
/** 画面の近くに来た図を準備する（data-court-defer="view"）。画面に入る少し前に準備し、入ったときに最初の手から動き出せるようにする */
let nearView: IntersectionObserver | undefined;

/**
 * 準備を後に回す図かどうか。図を含む要素の data-court-defer で決める（DrillDetail.astro）。
 * - "shown": 派生形ごとの図。見えていない派生形の図（visibility: hidden）は、選ばれて動かす合図（court-anim:play・restart）を受けるまで準備しない。
 *   練習メニューの開く中身では、選んだ派生形の図しか見せないので、ほかの派生形の図は準備しない
 * - "view": もしもの場面の図。画面の近くに来るか、動かす合図を受けるまで準備しない
 */
function deferMode(el: HTMLElement): 'shown' | 'view' | undefined {
	const mode = el.closest<HTMLElement>('[data-court-defer]')?.dataset.courtDefer;
	if (mode === 'view') return 'view';
	if (mode === 'shown' && getComputedStyle(el).visibility === 'hidden') return 'shown';
	return undefined;
}

function deferSetup(el: HTMLElement, mode: 'shown' | 'view') {
	el.dataset.courtWait = '';
	let paused = false;
	// 見えていない派生形の図は最初の手も並べない（見えないのに、ブラウザが図を並べる時間がかかるため）。準備するとき（setup の show）に、見せる手を決め直す
	if (mode === 'shown') el.querySelectorAll<SVGSVGElement>('svg.frame').forEach((f) => (f.style.display = 'none'));
	const types = ['court-anim:play', 'court-anim:restart', 'court-anim:pause', 'court-anim:wake'];
	const wake = (type?: string) => {
		types.forEach((t) => el.removeEventListener(t, onSignal));
		waking.delete(el);
		nearView?.unobserve(el);
		delete el.dataset.courtWait;
		el.dataset.courtReady = '';
		setup(el);
		if (type) el.dispatchEvent(new Event(type));
		else if (paused) el.dispatchEvent(new Event('court-anim:pause'));
	};
	function onSignal(e: Event) {
		if (e.type === 'court-anim:pause') {
			paused = true;
			return;
		}
		// 準備だけさせる合図（court-anim:wake）は、準備のあとで送り直さない
		wake(e.type === 'court-anim:wake' ? undefined : e.type);
	}
	types.forEach((t) => el.addEventListener(t, onSignal));
	waking.set(el, wake);
	if (mode === 'view') {
		nearView ??= new IntersectionObserver(
			(entries) => {
				for (const e of entries) if (e.isIntersecting) waking.get(e.target as HTMLElement)?.();
			},
			{ rootMargin: '50% 0px' },
		);
		nearView.observe(el);
	}
}

/**
 * まだ動かしていないコート図のアニメーションを動かす。
 * ページを開いたときのほか、メニュー表示のように、あとからドリルの中身を差し込んだときにも呼ぶ。
 * 見えていない派生形の図ともしもの場面の図は、準備を後に回す（deferMode。書き手の指摘 2026-12-03: 練習メニューで開くのが遅い。
 * 図の準備はタップした直後に走るので、見せない図の準備を省くと、その分だけ早く開く）
 */
export function setupCourtAnimations(root: ParentNode = document) {
	const els = [...root.querySelectorAll<HTMLElement>('[data-court-anim]:not([data-court-ready]):not([data-court-wait])')];
	// 見えているかは、図を準備する（描き換える）前にまとめて読む
	const modes = els.map(deferMode);
	els.forEach((el, k) => {
		const mode = modes[k];
		if (mode) return deferSetup(el, mode);
		el.dataset.courtReady = '';
		setup(el);
	});
}
