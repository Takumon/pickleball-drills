/**
 * 横から見た図の人の関節の角度を測り、人の動く範囲（可動域）から外れていないかを確かめる（書き手と決めた 2026-11-29）。
 * 今は「外れた場面を見つける」ためだけに使う（開発用の画面 /dev/joints/。src/components/dev/JointCheck.astro）。
 * 範囲に寄せる直しは、外れた場面の一覧を見て書き手が決めてから。
 *
 * 測る元: 描いてある形（SVG の属性）。打つ動き・ホームポジション・手の切り替わりの混ぜ（lib/side-blend.ts）で、
 * 形は毎コマ書き換わるので、見えている形そのものから関節の位置を取り出す（sideFigure の結果にも同じ関数が使える）。
 * - 肩・ひじ・手: 腕の見える形（台形。lib/arm-shape.ts の taper）。上腕の台形の元の辺の真ん中が肩の関節、先の辺の真ん中がひじ、
 *   前腕の台形の先の辺の真ん中が手（パドルを握る所）
 * - パドル: グリップの線（端 → 面の始まり）と面の線（面の始まり → 先）。線ごとの transform（打つ動きで回した分）を当てる
 * - 股関節と上体: 胴の形（10 点の折れ線。lib/side-figure.ts の profile）。同じ高さの背中側と胸側の点の差が胸の向き、
 *   背中側と胸側の点を、決まった厚みの割合で戻すと、胴の真ん中の線（股関節 → 肩）が出る
 * - ひざ・足首: 腰から下の形（18 点をなめらかにつないだ形）。足首の前と後ろの点の真ん中が足首、ひざのお皿と裏の点の真ん中が
 *   「ひざから足首へ 5% 進んだ所」なので、そこからひざを戻す。手前の足（.side-lower）と奥の足（.side-lower2）を別に測る
 * - 足の向き: 靴の形（.side-shoe）の、かかとの下からつま先の下へ（今の描き方では靴はいつも地面と平行）
 *
 * 角度の取り方（度）。前は「その人の胸の向き」（ネットの向きではない。後ろを向いて走る人は、走る向きが前）、上は頭の側。
 * 図の座標では高さが x（右ほど高い）、前後が y なので、上の向きは x の正負、前の向きは胸の向きの y の正負で決める。
 * 右を向く人も左を向く人も、前の向きを + にそろえてから測るので、符号は同じ意味になる。
 * - 肩: 上腕（肩 → ひじ）の向き。真下が 0、前へ回すと +（前へ水平 90、真上 180）、後ろへ回すと −。体に対する角度ではなく、
 *   真下（床への垂直線）からの角度（lib/side-figure.ts の PoseAngles の shoulder と同じ。日本整形外科学会の測り方も、
 *   肩の屈曲・伸展は「肩峰を通る床への垂直線」が基本軸）。−180〜180 で表し、範囲の外は、近いほうの端からの差で数える
 * - ひじ: 上腕の向きに対する前腕（ひじ → 手）の向き。まっすぐ 0、肩を前へ回すのと同じ回り方に曲げると +（人のひじの曲がる向き）。
 *   − は逆に反った形（過伸展）
 * - 手首: 前腕の向きに対するパドルの軸（グリップの端 → 面の先）の向き。前腕の延長が 0。ひじを曲げるのと同じ回り方
 *   （PoseAngles の paddle の +。パドルを前・上へ起こす）を掌屈（+）、逆（手首を後ろへ折る。− ）を背屈とした。
 *   ただし、パドルが横から見て短く見えるとき（体の前を横切るパドル across、3次元で振るフリックの途中など、パドルが
 *   見ている向きへ傾いているとき）は、横から見た線の向きが手首の角度を表さないので測らない（skip）
 * - 股関節: もも（股関節 → ひざ）の向き。真下が 0、前へ +（上体に対する角度ではない。参考に上体に対する角度 rel も返す）
 * - ひざ: ももの向きに対するすね（ひざ → 足首）の向き。まっすぐ 0、ひざが曲がる向き（すねが後ろへ回る）が +。− は過伸展
 * - 足首: すね（足首 → ひざ）と足（かかと → つま先）のなす角から 90° を引いた値。+ が背屈（すねが前へ倒れる、つま先が上がる）、
 *   − が底屈
 * - 上体: 胴の真ん中の線（股関節 → 肩）の向き。真上が 0、前へ倒すと +、後ろへ反らすと −
 */

export type Pt = [number, number];
export type JointKey = 'shoulder' | 'elbow' | 'wrist' | 'hip' | 'knee' | 'ankle' | 'trunk';

/**
 * 人の動く範囲（書き手と決めた 2026-11-29）。min〜max の外を「外れ」とする。
 * 参考にした値は日本整形外科学会・日本リハビリテーション医学会「関節可動域表示ならびに測定法」（2022年4月改訂）の参考可動域:
 * 肩 屈曲 180・伸展 50、ひじ 屈曲 145・伸展 5、手首 掌屈 90・背屈 70、股関節 屈曲 125・伸展 15、ひざ 屈曲 130・伸展 0、
 * 足首 背屈 20・底屈 45、胸腰部 屈曲 45・伸展 30。範囲は書き手と決めた値（参考値より少し狭いものがある）
 */
export const JOINT_RANGES: Record<JointKey, { label: string; min: number; max: number; pos?: string; neg?: string; what: string }> = {
	shoulder: { label: '肩', min: -45, max: 170, what: '上腕の向き（真下 0°、前へ +）' },
	elbow: { label: 'ひじ', min: 0, max: 140, what: 'ひじの曲げ（まっすぐ 0°、− は逆に反る）' },
	wrist: { label: '手首', min: -60, max: 70, pos: '掌屈', neg: '背屈', what: '前腕に対するパドルの向き（掌屈 +、背屈 −）' },
	hip: { label: '股関節', min: -20, max: 115, what: 'ももの向き（真下 0°、前へ +）' },
	knee: { label: 'ひざ', min: 0, max: 130, what: 'ひざの曲げ（まっすぐ 0°、− は逆に反る）' },
	ankle: { label: '足首', min: -40, max: 20, pos: '背屈', neg: '底屈', what: '足首（背屈 +、底屈 −）' },
	trunk: { label: '上体', min: -25, max: 40, pos: '前へ', neg: '後ろへ', what: '上体の傾き（前へ +、後ろへ −）' },
};
/** 足首を測るか（いったん測らない。書き手と決めた 2026-11-29） */
export const CHECK_ANKLE = false;
export const JOINT_ORDER: JointKey[] = ['shoulder', 'elbow', 'wrist', 'trunk', 'hip', 'knee', ...(CHECK_ANKLE ? (['ankle'] as const) : [])];

/** 体の寸法（lib/side-figure.ts と同じ値。身長 5.58ft に対する割合） */
const H = 5.58;
const TRUNK_LEN = (0.818 - 0.53) * H;
const CHEST = 0.13 * H;
const WAIST = 0.115 * H;
/** パドルの全長（グリップの端から先まで。ft） */
const PADDLE_LEN = 16 / 12;

/** 1人分の描いてある形（SVG の属性の値）。座標は人のグループ（.side-person）の中の座標 */
export interface SideShape {
	/** .side-torso の d */
	torso: string;
	/** .side-lower・.side-lower2 の d（手前の足・奥の足） */
	lower: string;
	lower2?: string;
	/** .side-shoe・.side-shoe2 の points */
	shoe: string;
	shoe2?: string;
	/** .side-upperarm-shape・.side-forearm-shape の d（腕の台形） */
	upperArm: string;
	forearm: string;
	/** パドル: グリップの端・面の始まり・面の先（線の transform を当てた座標） */
	paddle?: { butt: Pt; faceStart: Pt; tip: Pt };
}

export interface JointReading {
	joint: JointKey;
	/** 足の関節は、手前の足（near）か奥の足（far）か。2本の足が重なっているときは near だけ */
	leg?: 'near' | 'far';
	/** 角度（度。上の「角度の取り方」） */
	value: number;
	/** 参考: 上体に対する角度（肩・股関節だけ。上体の前傾を足した値） */
	rel?: number;
	/** 印を付ける所: 関節の位置と、角度を作る線（折れ線） */
	center: Pt;
	seg: Pt[];
	/** 真下・真上を基準にした角度（肩・股関節・上体）は、基準の向き（図の座標の単位ベクトル） */
	ref?: Pt;
	/** 測らなかった理由（パドルが見ている向きへ傾いているなど） */
	skip?: string;
}

export interface SideMeasure {
	readings: JointReading[];
	/** 関節の位置（図の座標） */
	joints: Record<string, Pt>;
	/** 上と前の向き（図の座標の単位ベクトル）と、図の縮尺（1ft の長さ） */
	up: Pt;
	fwd: Pt;
	k: number;
}

const NUM = /-?\d*\.?\d+(?:e[-+]?\d+)?/gi;
const nums = (s: string) => (s.match(NUM) ?? []).map(Number);
const pts = (s: string): Pt[] => {
	const n = nums(s);
	const out: Pt[] = [];
	for (let i = 0; i + 1 < n.length; i += 2) out.push([n[i], n[i + 1]]);
	return out;
};
const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const add = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]];
const mul = (a: Pt, s: number): Pt => [a[0] * s, a[1] * s];
const len = (a: Pt) => Math.hypot(a[0], a[1]);
const unit = (a: Pt): Pt => mul(a, 1 / (len(a) || 1));
const DEG = 180 / Math.PI;
/** -180〜180 に直す */
export const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;

/** なめらかな閉じた形（lib/side-figure.ts の smoothClosed: M と 3次ベジェの C の並び）の、通る点（つなぐ前の点） */
function anchors(d: string): Pt[] {
	const n = nums(d);
	const out: Pt[] = [[n[0], n[1]]];
	// C は 6 つずつ（制御点 2 つと通る点）。最後の C は最初の点へ戻る
	for (let i = 2; i + 5 < n.length; i += 6) out.push([n[i + 4], n[i + 5]]);
	if (out.length > 1 && Math.hypot(out[out.length - 1][0] - out[0][0], out[out.length - 1][1] - out[0][1]) < 1e-6) out.pop();
	return out;
}

/** 台形（taper: 元の辺の2点 → 先の辺の2点）の、元の真ん中と先の真ん中 */
function taperAxis(d: string): [Pt, Pt] | undefined {
	const p = pts(d);
	if (p.length < 4) return undefined;
	return [mid(p[0], p[3]), mid(p[1], p[2])];
}

/**
 * 描いてある形から、7つの関節の角度を測る。形が足りないとき（読めない）は undefined
 */
export function measureSide(s: SideShape): SideMeasure | undefined {
	const T = pts(s.torso);
	if (T.length < 10) return undefined;
	// 胴: 0〜4 が背中側（股関節からの割合 0.3, 0.35, 0.7, 0.88, 1.0）、5〜9 が胸側（1.0, 0.88, 0.7, 0.35, 0.3）
	const chestVec = sub(T[7], T[2]); // 割合 0.7 の背中側（−0.45 胸の厚み）→ 胸側（+0.55）。長さは胸の厚み 1.0 ぶん
	const k = len(chestVec) / CHEST;
	if (!(k > 0)) return undefined;
	const n = unit(chestVec);
	const c07 = add(T[2], mul(n, 0.45 * CHEST * k));
	const c03 = add(T[0], mul(n, 0.4 * WAIST * k));
	const axis = unit(sub(c07, c03));
	const hip = sub(c03, mul(axis, 0.3 * TRUNK_LEN * k));
	const top = add(hip, mul(axis, TRUNK_LEN * k));
	// 上と前: 高さは図の x なので、上は x の向き（胴の線の x の正負）。前は胸の向きの y の正負
	const up: Pt = [Math.sign(axis[0]) || 1, 0];
	const fwd: Pt = [0, Math.sign(n[1]) || 1];
	/** 図の向き v を、真下から前へ回る角度にする */
	const fromDown = (v: Pt) => {
		const h = v[0] * up[0] + v[1] * up[1];
		const d = v[0] * fwd[0] + v[1] * fwd[1];
		return Math.atan2(d, -h) * DEG;
	};
	const down: Pt = [-up[0], -up[1]];
	const readings: JointReading[] = [];
	const joints: Record<string, Pt> = { hip, neck: top };

	// 上体: 胴の線（股関節 → 肩）の、真上からの傾き（前へ +）
	const lean = wrap(180 - fromDown(axis));
	readings.push({ joint: 'trunk', value: lean, center: hip, seg: [top, hip], ref: up });

	// 腕
	const ua = taperAxis(s.upperArm);
	const fa = taperAxis(s.forearm);
	if (ua && fa) {
		const [shoulder, elbow] = ua;
		const hand = fa[1];
		joints.shoulder = shoulder;
		joints.elbow = elbow;
		joints.hand = hand;
		const sh = wrap(fromDown(sub(elbow, shoulder)));
		const fore = fromDown(sub(hand, fa[0]));
		readings.push({ joint: 'shoulder', value: sh, rel: wrap(sh + lean), center: shoulder, seg: [elbow, shoulder], ref: down });
		readings.push({ joint: 'elbow', value: wrap(fore - sh), center: elbow, seg: [shoulder, elbow, hand] });
		if (s.paddle) {
			const { butt, faceStart, tip } = s.paddle;
			joints.tip = tip;
			const total = len(sub(tip, butt));
			const grip = len(sub(faceStart, butt));
			const pad = fromDown(sub(tip, butt));
			const r: JointReading = { joint: 'wrist', value: wrap(pad - fore), center: hand, seg: [fa[0], hand, tip] };
			// 横から見たパドルが短いとき（見ている向きへ傾いている）は、線の向きが手首の角度を表さない
			if (grip < 0.02 * k) r.skip = 'パドルが体の前を横切る形（横から見ると面の幅だけ）';
			else if (total < 0.8 * PADDLE_LEN * k) r.skip = `パドルが見ている向きへ傾いている（横から見た長さが ${Math.round((total / (PADDLE_LEN * k)) * 100)}%）`;
			readings.push(r);
		}
	}

	// 足: 腰から下の形の 18 点（0〜8 が前の線、9〜17 が後ろの線）
	const leg = (d: string | undefined, shoe: string | undefined, which: 'near' | 'far') => {
		if (!d) return undefined;
		const A = anchors(d);
		if (A.length < 18) return undefined;
		const ankle = mid(A[8], A[9]);
		const k05 = mid(A[5], A[12]); // ひざから足首へ 5% 進んだ所
		const knee = mul(sub(k05, mul(ankle, 0.05)), 1 / 0.95);
		const S = shoe ? pts(shoe) : [];
		const foot = S.length >= 2 ? sub(S[1], S[0]) : undefined;
		return { which, ankle, knee, foot, toe: S.length >= 2 ? S[1] : undefined };
	};
	const near = leg(s.lower, s.shoe, 'near');
	const far = leg(s.lower2, s.shoe2, 'far');
	const same = !!near && !!far && len(sub(near.knee, far.knee)) < 0.01 * k && len(sub(near.ankle, far.ankle)) < 0.01 * k;
	for (const L of same ? [near] : [near, far]) {
		if (!L) continue;
		joints[`knee-${L.which}`] = L.knee;
		joints[`ankle-${L.which}`] = L.ankle;
		const thigh = wrap(fromDown(sub(L.knee, hip)));
		const shank = fromDown(sub(L.ankle, L.knee));
		const legOf = same ? undefined : L.which;
		readings.push({ joint: 'hip', leg: legOf, value: thigh, rel: wrap(thigh + lean), center: hip, seg: [L.knee, hip], ref: down });
		readings.push({ joint: 'knee', leg: legOf, value: wrap(thigh - shank), center: L.knee, seg: [hip, L.knee, L.ankle] });
		// 足首は測らない（書き手と決めた 2026-11-29: この図の見せ方では足首は大事でないので、いったん無視する。靴は地面と平行のまま）
		if (CHECK_ANKLE && L.foot && L.toe) {
			const up2 = sub(L.knee, L.ankle);
			const cos = (up2[0] * L.foot[0] + up2[1] * L.foot[1]) / ((len(up2) || 1) * (len(L.foot) || 1));
			const between = Math.acos(Math.max(-1, Math.min(1, cos))) * DEG;
			const toe = add(L.ankle, mul(unit(L.foot), 0.6 * 0.152 * H * k));
			readings.push({ joint: 'ankle', leg: legOf, value: 90 - between, center: L.ankle, seg: [L.knee, L.ankle, toe] });
		}
	}
	return { readings, joints, up, fwd, k };
}

/**
 * 範囲から外れた量（度）。外れていなければ 0。肩とひじは向きを −180〜180 で表しているので、範囲の外は近いほうの端からの差で数え、
 * 角度も、その端に近い表し方（たとえば −160° は 200°）にする
 */
export function excessOf(joint: JointKey, value: number): { excess: number; value: number } {
	const { min, max } = JOINT_RANGES[joint];
	if (value >= min && value <= max) return { excess: 0, value };
	const circular = joint === 'shoulder' || joint === 'elbow' || joint === 'wrist';
	const cands = circular ? [value - 360, value, value + 360] : [value];
	let best = { excess: Infinity, value };
	for (const v of cands) {
		const e = v < min ? min - v : v > max ? v - max : 0;
		if (e < best.excess) best = { excess: e, value: v };
	}
	return best;
}

/** 角度を言葉で（手首・足首・上体は向きの名前を付ける） */
export function formatAngle(joint: JointKey, value: number): string {
	const r = JOINT_RANGES[joint];
	const v = Math.round(value);
	if (r.pos && r.neg) return v >= 0 ? `${r.pos} ${v}°` : `${r.neg} ${-v}°`;
	return `${v < 0 ? '−' : ''}${Math.abs(v)}°`;
}

/** 範囲を言葉で */
export function formatRange(joint: JointKey): string {
	const r = JOINT_RANGES[joint];
	if (r.pos && r.neg) return `${r.neg} ${-r.min}°〜${r.pos} ${r.max}°`;
	return `${r.min < 0 ? '−' : ''}${Math.abs(r.min)}°〜${r.max}°`;
}

/** 関節の名前（足は手前・奥を付ける） */
export const jointName = (r: Pick<JointReading, 'joint' | 'leg'>) => `${JOINT_RANGES[r.joint].label}${r.leg === 'near' ? '（手前の足）' : r.leg === 'far' ? '（奥の足）' : ''}`;

/**
 * sideFigure の結果（lib/side-figure.ts）から、同じ形を作って測る（ビルドのときや、決めのポーズを確かめるときに使える）。
 * 腕の台形は lib/arm-shape.ts の taper と同じ形
 */
export function shapeOfFigure(fig: {
	torso: string;
	lowerBody: string;
	lowerBody2: string;
	shoe: string;
	shoe2: string;
	upperArm: [number, number, number, number];
	forearm: [number, number, number, number];
	grip: [number, number, number, number];
	face: [number, number, number, number];
}): SideShape {
	const line = ([x1, y1, x2, y2]: number[]) => `M${x1} ${y1} L${x2} ${y2} L${x2} ${y2} L${x1} ${y1} Z`;
	return {
		torso: fig.torso,
		lower: fig.lowerBody,
		lower2: fig.lowerBody2,
		shoe: fig.shoe,
		shoe2: fig.shoe2,
		upperArm: line(fig.upperArm),
		forearm: line(fig.forearm),
		paddle: { butt: [fig.grip[0], fig.grip[1]], faceStart: [fig.grip[2], fig.grip[3]], tip: [fig.face[2], fig.face[3]] },
	};
}
