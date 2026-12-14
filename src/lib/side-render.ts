/**
 * 横から見た人を、組み立て直した形（sideFigure の結果）で描き直す。決めのポーズのあいだを動かすときに、毎コマ呼ぶ。
 * 腕の見える形（台形）は、位置のデータを持つ線に合わせて syncArm で描く
 */
import { sideFigure, type PoseAngles, type SideFigure, type SideFigureInput } from './side-figure';
import { syncArm, taper } from './arm-shape';
import { part, removeAttr, setAttr } from './attr-store';
import { JOINT_RANGES } from './joint-range';
import { JUDGE_FINGER, KITCHEN_SWING, keyPoseFor, type JudgePose } from '../config/court';

/**
 * 判定役（config/court.ts の JUDGE_POSES。書き手 2026-12-02。rtn002）の横から見た形: 手前の腕は sideFigure の腕、奥の腕（arm2）は同じ体で
 * 奥の腕の角度で組み立てた腕、人差し指（finger）は手前の手の丸の中心から前腕の向きへ伸ばした短い線。input は素手（bare）で、体の前後の位置（bodyBack）を決めて渡す
 */
export function judgeFigure(input: SideFigureInput, pose: JudgePose) {
	const fig = sideFigure({ ...input, angles: { ...pose.arm }, bare: true });
	const fig2 = sideFigure({ ...input, angles: { ...pose.arm2 }, bare: true });
	const [ex, ey, hx, hy] = fig.forearm;
	const l = Math.hypot(hx - ex, hy - ey) || 1;
	const len = JUDGE_FINGER.len * input.k;
	const finger: [number, number, number, number] = [hx, hy, hx + ((hx - ex) / l) * len, hy + ((hy - ey) / l) * len];
	return { fig, arm2: { upperArm: fig2.upperArm, forearm: fig2.forearm, hand: fig2.hand }, finger, fingerOn: pose.finger };
}
/**
 * 判定役の2つの形を混ぜる。腕は関節の角度（肩・ひじ）をそのまま混ぜる（人差し指は終わりのほうで出し、始めのほうで消す）。
 * 向きを近い回り方で混ぜる mixPose は使わない: 構え（前腕の向き 26°）から丸（230°）へは、前腕の向きの差が半回りを越えるので、前腕だけ後ろへ回り、
 * ひじの角度が途中で範囲の外（負）へ出て、1こまで手が約2ft 跳んだ（2026-12-02。anim-check の rtn002・rtn003）。角度のまま混ぜると、
 * 腕は体の前を通って上がり、ひじも範囲の中で曲がっていく
 */
export function mixJudge(a: JudgePose, b: JudgePose, t: number): JudgePose {
	const f = b.finger >= a.finger ? t * t : 1 - (1 - t) * (1 - t);
	return { arm: mixAngles(a.arm, b.arm, t), arm2: mixAngles(a.arm2, b.arm2, t), finger: a.finger + (b.finger - a.finger) * f };
}
/** 判定役を、形 pose で描き直す（手前の腕は renderSide、奥の腕と人差し指はここで） */
export function renderJudge(g: Element, input: SideFigureInput, pose: JudgePose) {
	const j = judgeFigure(input, pose);
	renderSide(g, j.fig);
	const shape = (sel: string, [x1, y1, x2, y2]: number[]) => {
		const el = part<SVGPathElement>(g, sel);
		if (el) setAttr(el, 'd', taper(x1, y1, x2, y2, Number(el.dataset.w1), Number(el.dataset.w2)));
	};
	shape('.side-judge-arm2 .side-upperarm2-shape', j.arm2.upperArm);
	shape('.side-judge-arm2 .side-forearm2-shape', j.arm2.forearm);
	const circle = (sel: string, cx: number, cy: number) => {
		const el = part(g, sel);
		if (!el) return;
		setAttr(el, 'cx', String(cx));
		setAttr(el, 'cy', String(cy));
	};
	circle('.side-judge-arm2 .side-elbow2', j.arm2.upperArm[2], j.arm2.upperArm[3]);
	circle('.side-judge-arm2 .side-hand2', j.arm2.hand.cx, j.arm2.hand.cy);
	const f = part(g, '.side-finger');
	if (f) {
		const [x1, y1, x2, y2] = j.finger;
		for (const [k, v] of Object.entries({ x1, y1, x2, y2, opacity: +j.fingerOn.toFixed(3) })) setAttr(f, k, String(v));
	}
}

/**
 * 横から見た人の data-pose-input を読み解いた結果（人ごとに覚える。中身は書き換えずに使う）。
 * 手が切り替わるたびに、人ごとに何度も読み解いていた（書き手の指示 2026-12-03: 無駄に重い処理を直す）
 */
const inputs = new WeakMap<Element, SideFigureInput | undefined>();
export function poseInputOf(g: Element): SideFigureInput | undefined {
	if (inputs.has(g)) return inputs.get(g);
	const s = (g as HTMLElement).dataset.poseInput;
	const v = s ? (JSON.parse(s) as SideFigureInput) : undefined;
	inputs.set(g, v);
	return v;
}
/** 止まった形（data-pose-input のまま組み立てた形。人ごとに覚える） */
const stills = new WeakMap<Element, SideFigure>();
export function stillFigureOf(g: Element): SideFigure {
	let f = stills.get(g);
	if (!f) stills.set(g, (f = sideFigure(poseInputOf(g)!)));
	return f;
}

export function renderSide(g: Element, fig: SideFigure) {
	const set = (sel: string, attrs: Record<string, string | number>) => {
		const el = part(g, sel);
		if (!el) return;
		for (const [k, v] of Object.entries(attrs)) setAttr(el, k, String(v));
		removeAttr(el, 'transform');
	};
	const line = ([x1, y1, x2, y2]: number[]) => ({ x1, y1, x2, y2 });
	set('.side-shoe2', { points: fig.shoe2 });
	set('.side-lower2', { d: fig.lowerBody2 });
	set('.side-shoe', { points: fig.shoe });
	set('.side-lower', { d: fig.lowerBody });
	set('.side-torso', { d: fig.torso });
	set('.side-neck-shape', { d: fig.neckShape });
	set('.side-head', { d: fig.headShape });
	set('.side-hair', { d: fig.hair });
	set('.side-upperarm', line(fig.upperArm));
	set('.side-arm', line(fig.forearm));
	set('.side-grip', line(fig.grip));
	set('.side-paddle', line(fig.face));
	set('.side-hand', { cx: fig.hand.cx, cy: fig.hand.cy });
	syncArm(g);
}

/** 決めのポーズの角度を混ぜる（t: 0 → a、1 → b） */
export const mixAngles = <T extends Record<string, number>>(a: T, b: T, t: number): T =>
	Object.fromEntries(Object.keys(a).map((k) => [k, a[k] + (b[k] - a[k]) * t])) as T;

/**
 * 決めのポーズを混ぜる: 上腕・前腕・パドルの「向き」（真下から前へ回る角度）を、近い回り方で混ぜる（t: 0 → a、1 → b）。
 * 関節ごとの角度をそのまま混ぜると、たとえば構え（パドルが上）から引き切り（パドルが後ろ）へ動く途中で、
 * パドルが下を通って前へ倒れる。向きを近い回り方で混ぜると、上 → 後ろへ自然に回る
 */
export function mixPose<T extends { knee: number; lean: number; shoulder: number; elbow: number; paddle: number; across?: number; tilt?: number }>(a: T, b: T, t: number): T {
	const turn = (x: number, y: number) => {
		let d = (y - x) % 360;
		if (d > 180) d -= 360;
		if (d < -180) d += 360;
		return x + d * t;
	};
	const fa = a.shoulder + a.elbow;
	const fb = b.shoulder + b.elbow;
	const shoulder = turn(a.shoulder, b.shoulder);
	const fore = turn(fa, fb);
	// 手首（パドルの前腕に対する角度）は ±80° の範囲なので、そのまま混ぜる（向きで混ぜると、途中で範囲を越えて跳ぶ）
	const padRel = a.paddle + (b.paddle - a.paddle) * t;
	// 関節の角度に戻すときは、-180〜180° に直す（向きを回した分が 360° ずれていることがあるため）
	const wrap = (x: number) => ((((x + 180) % 360) + 360) % 360) - 180;
	const across = a.across !== undefined && b.across !== undefined ? turn(a.across, b.across) : undefined;
	const tilt = a.tilt !== undefined && b.tilt !== undefined ? a.tilt + (b.tilt - a.tilt) * t : undefined;
	return { ...a, knee: a.knee + (b.knee - a.knee) * t, lean: a.lean + (b.lean - a.lean) * t, shoulder, elbow: wrap(fore - shoulder), paddle: padRel, ...(across !== undefined ? { across } : {}), ...(tilt !== undefined ? { tilt } : {}) };
}

/**
 * キッチンの中で打つ人の打つ動き（lib/side-figure.ts の holdsShotStance。config/court.ts の KITCHEN_SWING）: 腕を大きく振らず、下半身で打つ。
 * 打つ瞬間のポーズはそのまま。引き切りと振り抜きの腕の形は打つ瞬間から元のポーズへ arm の割合だけ動かし、ひざと上体の前傾は
 * 打つ瞬間の値から、引き切りで沈み（dip）、振り抜きで伸び上がる（rise）。構え（ready）は渡したまま（打つ球の構え）
 */
export function kitchenSwingPoses<T extends Record<'ready' | 'back' | 'contact' | 'finish', PoseAngles>>(poses: T): T {
	const c = poses.contact;
	const { arm, dip, rise, lean } = KITCHEN_SWING;
	const at = (p: PoseAngles, dKnee: number): PoseAngles => ({ ...mixPose(c, p, arm), knee: c.knee + dKnee, lean: c.lean + dKnee * lean });
	return { ...poses, back: at(poses.back, dip), finish: at(poses.finish, -rise) };
}

/**
 * 決めのポーズを、その手の打つ高さに合わせる: 打つ瞬間のポーズで、パドルの面の真ん中が打つ高さ（input.hitH）に来るように、
 * 4つのポーズの上腕の向きを同じだけ回す（±50° まで）。体の前後の位置（bodyBack）も、打つ瞬間の面の真ん中が球の奥行きに来る値にする。
 * パドルの面の真ん中はボールと同じ高さ・奥行きに置く（docs/diagrams.md）ため。
 * 体の前後の位置を決めて渡したとき（input.bodyBack）は、パドルの向き（面の向き）を決めのポーズのまま、面の真ん中が球にいちばん近づく所まで上腕を回す
 */
// poses: 受ける形（catch）のように、打ち方によってはないポーズもあるので Partial にする（ないポーズは Object.entries に出ない）
export function fitPoses<K extends string>(input: SideFigureInput, poses: Partial<Record<K, PoseAngles>> & { contact: PoseAngles }) {
	// 体の前後の位置を決めて渡したとき（打つ側を切り替えるだけの人。Court.astro の sideBack）は、体を球へ寄せられない。
	// 高さだけを合わせると、面は体の位置で決まる奥行きのままで、奥行きの違う手（フォアの面は体の横、バックの面は体の前）で球から離れる
	// （2026-11-30。drv001 の自由の B のバックのドライブは 0.75ft 離れた）。そこで、高さと奥行きの両方で面の真ん中が球にいちばん近づく所まで
	// 上腕を回す。上腕を回すと面の向きも同じだけ回り、球の飛ぶ向きからずれる（同じ図で 26°）ので、手首を逆に回してパドルの向きは決めのポーズのままにする
	// （面の向きを across で決めたポーズは、上腕を回しても面の向きは変わらないので、手首は回さない）
	// e: ひじの曲げを足す量（度）。上腕を回すだけでは届かないときだけ使う（下の reach）
	const fixed = input.bodyBack !== undefined;
	const turn = (a: PoseAngles, d: number, e = 0): PoseAngles => {
		const elbow = e === 0 ? a.elbow : Math.max(0, Math.min(150, a.elbow + e));
		return { ...a, shoulder: a.shoulder + d, elbow, ...(fixed && a.across === undefined ? { paddle: a.paddle - d - (elbow - a.elbow) } : {}) };
	};
	const figAt = (d: number, e = 0) => sideFigure({ ...input, angles: turn(poses.contact, d, e) });
	const faceAt = (d: number) => figAt(d).faceH;
	let d: number;
	let e = 0;
	if (fixed) {
		const ball: [number, number] = [input.x0 + input.hitH * input.k, input.faceY];
		const missAt = (a: number, b = 0) => {
			const [x1, y1, x2, y2] = figAt(a, b).face;
			return Math.hypot((x1 + x2) / 2 - ball[0], (y1 + y2) / 2 - ball[1]);
		};
		// 1° 刻みで近い所を探し、そのまわりを細かく探す
		d = 0;
		for (let a = -50; a <= 50; a += 1) if (missAt(a) < missAt(d)) d = a;
		for (let step = 0.5; step >= 0.01; step /= 2) for (const a of [d - step, d + step]) if (Math.abs(a) <= 50 && missAt(a) < missAt(d)) d = a;
		// 面の向きを across で決めたポーズ（腰の高さのリセットなど）で、上腕を回しても面の真ん中が絵のボールの外（SIDE_BALL_R より遠く）に
		// 残るときは、ひじの曲げも変えて届かせる（面の向きは across で決まるので、ひじを曲げても変わらない）。
		// 2026-12-01: rst004 でフォア側・バック側・体の正面の3球を同じ所で取ると、体を3つの手の平均の位置に置くので、面が体の横に来る
		// フォアでは、上腕を 32° 回しても面が球から 0.55ft 離れた（ビルドの「図の確かめ」）。ひじを曲げて手を体へ寄せると届く。
		// 届いている人（絵のボールの中）は、今までどおり上腕だけを回す（形を変えない）
		if (poses.contact.across !== undefined && missAt(d) > SIDE_BALL_R) {
			let best = missAt(d);
			for (let step = 8; step >= 0.05; step /= 2) {
				for (let moved = true, n = 0; moved && n < 40; n++) {
					moved = false;
					for (const [x, y] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
						if (Math.abs(d + x) > 50 || Math.abs(e + y) > 60) continue;
						const m = missAt(d + x, e + y);
						if (m < best - 1e-6) [d, e, best, moved] = [d + x, e + y, m, true];
					}
				}
			}
		}
	} else {
		// 上腕を前へ回すほど面は上がる（構えの範囲では）。二分探索
		let lo = -50;
		let hi = 50;
		for (let i = 0; i < 24; i++) {
			const mid = (lo + hi) / 2;
			if (faceAt(mid) < input.hitH) lo = mid;
			else hi = mid;
		}
		// 届かないとき（±50° 回しても打つ高さに来ない）は、近いほうの端まで回し、作る人に知らせる（面が球から離れるため）
		d = lo;
		// 腕を真下近くへ下げたポーズ（ショベル: 前腕は真下より後ろ）では、上腕を前へ回すと面が下がり、二分探索が端へ行く。
		// そのときは 0.25° 刻みで、面が打つ高さにいちばん近い所（同じなら回す量の小さい所）を探す（2026-12-14。ショベル）
		if (Math.abs(faceAt(d) - input.hitH) >= 0.05) {
			let best = 0;
			let mb = Math.abs(faceAt(0) - input.hitH);
			for (let a = -50; a <= 50; a += 0.25) {
				const m = Math.abs(faceAt(a) - input.hitH);
				if (m < mb - 1e-4 || (Math.abs(m - mb) <= 1e-4 && Math.abs(a) < Math.abs(best))) {
					best = a;
					mb = m;
				}
			}
			d = best;
		}
		if (Math.abs(faceAt(d) - input.hitH) >= 0.05)
			console.warn(`決めのポーズ: 上腕を ${d.toFixed(0)}° 回しても、面が打つ高さ ${input.hitH}ft に届かない（${input.shot ?? ''}）。ポーズか hit を見直す`);
	}
	// 上腕を前上へ回したポーズが、肩の動く範囲の上の端（lib/joint-range.ts の JOINT_RANGES。170°）を越えるときは、上の端で止める
	// （2026-12-02。rst012 の頭の高さから投げ下ろす手投げで、振りかぶり（back）の上腕が 175° になり、真上より後ろへ回った）。
	// 下の端（後ろへ引く側）は止めない（ドライブの振りかぶりは、今の形のまま -50° 前後まで引く）。
	// 打つ瞬間の形が止まって球に届かないときは、ビルドの「図の確かめ」で分かる
	const sMax = JOINT_RANGES.shoulder.max;
	const keepShoulder = (a: PoseAngles): PoseAngles => (a.shoulder > sMax ? { ...a, shoulder: sMax } : a);
	const fitted = Object.fromEntries(Object.entries(poses).map(([k, a]) => [k, keepShoulder(turn(a as PoseAngles, d, e))])) as Record<K, PoseAngles>;
	const bodyBack = fixed ? input.bodyBack! : sideFigure({ ...input, angles: (fitted as Record<string, PoseAngles>).contact }).bodyBack;
	// 受ける形（catch。手で投げる球の keyPoses）は、手のひらに乗った球の真ん中が、打つ瞬間と同じ所（球を受ける所）に来るようにする
	// （受けた球を手に乗せたまま、打つ手の初めに引き切りへ下がるので、受けた所で球と手が離れていると、球が跳ぶ）
	const f = fitted as Record<string, PoseAngles>;
	if (f.catch) f.catch = pinPose(input, f.catch, bodyBack);
	return { poses: fitted, bodyBack };
}

/**
 * 決めのポーズの肩とひじの角度を回して、面の真ん中（素手なら手のひらに乗った球の真ん中）を球の位置（打つ高さ・奥行き）に合わせる。
 * 手首（手のひらの向き）は逆に回して、パドル（手のひら）の向きは元のポーズのままにする。体の前後の位置（bodyBack）は決めて渡す。
 * 肩とひじを交互に少しずつ動かし、近づく向きへ進める（刻みを半分ずつにして細かく合わせる）
 */
function pinPose(input: SideFigureInput, a: PoseAngles, bodyBack: number): PoseAngles {
	const ball: [number, number] = [input.x0 + input.hitH * input.k, input.faceY];
	const at = (ds: number, de: number): PoseAngles => {
		const elbow = Math.max(0, Math.min(150, a.elbow + de));
		return { ...a, shoulder: a.shoulder + ds, elbow, paddle: a.paddle - ds - (elbow - a.elbow) };
	};
	const missAt = (ds: number, de: number) => {
		const [x1, y1, x2, y2] = sideFigure({ ...input, angles: at(ds, de), bodyBack }).face;
		return Math.hypot((x1 + x2) / 2 - ball[0], (y1 + y2) / 2 - ball[1]);
	};
	let [ds, de] = [0, 0];
	let best = missAt(ds, de);
	for (let step = 8; step >= 0.05; step /= 2) {
		for (let moved = true, n = 0; moved && n < 40; n++) {
			moved = false;
			for (const [x, y] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
				if (Math.abs(ds + x) > 60 || Math.abs(de + y) > 60) continue;
				const m = missAt(ds + x, de + y);
				if (m < best - 1e-6) [ds, de, best, moved] = [ds + x, de + y, m, true];
			}
		}
	}
	if (best > 0.05) console.warn(`決めのポーズ: 受ける形の手が球に ${best.toFixed(2)}ft 届かない（${input.shot ?? ''}）。ポーズを見直す`);
	return at(ds, de);
}

/**
 * 打球の線から、球の飛び出す向き（横から見た図の上下の角度。度、上が +）を出す: 高さの列（heights）の最初の2つと、線の奥行きの長さから。
 * 横から見た人の面の向きをこれに合わせる（SideFigureInput の launch）。CourtFrame.astro と Court.astro で同じものを使う
 */
export function launchOf(l?: { heights?: string; d: string }) {
	if (!l?.heights) return undefined;
	const hs = l.heights.split(',').map(Number);
	const ns = l.d.match(/-?\d*\.?\d+/g)?.map(Number) ?? [];
	if (hs.length < 2 || ns.length < 4) return undefined;
	const dy = Math.abs(ns[ns.length - 1] - ns[1]) / (hs.length - 1);
	return (Math.atan2(hs[1] - hs[0], dy || 1e-6) * 180) / Math.PI;
}

/**
 * 横から見た人を決めのポーズで描くか: 決めのポーズがある打ち方で、バックハンドは腰より上の球と、ドライブなど体の横で振るストロークだけ（config/court.ts の keyPoseFor。CourtFrame.astro と Court.astro で同じ決まりを使う）
 */
export const sideKeyPose = (p: { sideType?: string; sideH?: number; paddle?: string }) => (p.sideType ? keyPoseFor(p.sideType, p.paddle, p.sideH) : undefined);
/** 体の前後の位置を決めずに描いたときの、体を後ろに置く量（ft）。決めのポーズで描く人は打つ瞬間のポーズで決まる値 */
export function naturalBodyBack(input: SideFigureInput, p: { sideType?: string; sideH?: number; paddle?: string }) {
	const free = { ...input, bodyBack: undefined };
	const kp = sideKeyPose(p);
	return kp ? fitPoses(free, kp.poses).bodyBack : sideFigure(free).bodyBack;
}

/**
 * ボールの絵（書き手と決めた 2026-11-30: コーン・柵と同じ、左上からの光のつや）。半径 1 のボールの上の穴（x, y, 半径）と、
 * 左上の穴と穴の間に置く白い光の点（楕円）。上から見た図のボール（CourtFrame.astro の .ball）と、横から見た図の小さなボール
 * （CourtFrame.astro の .side-ball と、図の見方の打ち方のカードの .stroke-ball。丸の中に模様（pattern）で描く）で同じものを使う
 */
export const BALL_HOLES = [
	[0, 0, 0.16],
	[0.502, 0.29, 0.14],
	[0, 0.58, 0.14],
	[-0.502, 0.29, 0.14],
	[-0.502, -0.29, 0.14],
	[0, -0.58, 0.14],
	[0.502, -0.29, 0.14],
] as const;
/**
 * 横から見た図のボールの半径（ft。横から見た図は 1ft＝1）。0.4 ではつやと穴の点が見えにくかったので 0.5 にしたが、
 * 人より目立って大きく見えた（書き手の指摘 2026-11-30）。0.36 にして、ボールの直径（0.72ft）を、横から見た人の頭の縦の長さ
 * （あご〜頭のてっぺん、約0.73ft。lib/side-figure.ts の LEN.head × 身長）より大きくしない。打つ瞬間の判定（面の真ん中と球の中心の距離）と
 * 弾んだ位置の輪は球の中心で測る・描くので、半径を変えても変わらない
 */
export const SIDE_BALL_R = 0.36;
/** 横から見た図のボールの濃い縁の太さ（半径に対する割合。半径 0.5 で 0.12 だったときと同じ割合） */
export const SIDE_BALL_EDGE = 0.24;
export const BALL_SHINE = { cx: -0.36, cy: -0.6, rx: 0.19, ry: 0.11, rot: -32 } as const;
/** 模様（patternContentUnits="objectBoundingBox"）の中の座標: 半径 1 のボールを、丸の外接する箱（0〜1）へ移す */
const toBox = (v: number) => Math.round((0.5 + v / 2) * 1000) / 1000;
export const BALL_PATTERN = {
	holes: BALL_HOLES.map(([x, y, r]) => ({ cx: toBox(x), cy: toBox(y), r: r / 2 })),
	shine: { cx: toBox(BALL_SHINE.cx), cy: toBox(BALL_SHINE.cy), rx: BALL_SHINE.rx / 2, ry: BALL_SHINE.ry / 2, rot: BALL_SHINE.rot },
} as const;
