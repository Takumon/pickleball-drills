/**
 * コート図の定義。座標はフィート。コートは縦向きで、x: 0〜20（左→右）、y: 0〜44（上のベースライン→下のベースライン）。
 * ネットは y=22、キッチンラインは y=15 と y=29。図では下側を「自分たちの側」として描く。
 */
export const COURT = { width: 20, length: 44, net: 22, kitchen: 7 } as const;

/** トランの位置 = キッチンラインとベースラインの中間（上側 y=7.5、下側 y=36.5） */
export const TRAN = { top: 7.5, bottom: 36.5 } as const;

/**
 * 名前の付いた立ち位置。ドリルのデータでは `at: near-right-baseline` のように「手前/奥・左/右・深さ」で書く。
 * - 手前（near）= 下側の自分たち、奥（far）= 上側の相手。
 * - 左（left）・右（right）は図で見た左右のレーンの真ん中。leftSide / rightSide はサイドライン寄り（ほぼ端）、leftOuter / rightOuter はレーンの真ん中とサイドラインの間（やや端）、
 *   leftCenter / rightCenter はセンターライン寄り（半面の練習で斜めに打ち合うときなど）。
 * - 深さ: kitchen = キッチンライン付近、tran = トラン（キッチンラインとベースラインの中間）、
 *   baseline = ベースラインの後ろ（サーブ・リターン・3rdショットを打つ位置）。
 *   inKitchen = キッチンの中（キッチンラインから 2.5ft 手前に落ちる。ボレーディンクやディンクの落とし先）、
 *   netSide = キッチンの中のネット際（ネットから 3ft。短いディンクやショートホップの落とし先）、
 *   kitchenTran = キッチンラインとトランの間（スマッシュの落とし先など）、
 *   kitchenBack = キッチンラインから少し下がった位置（サイドステップで後ろに下がって取るときなど）、
 *   kitchenStep = キッチンラインに立つ位置（kitchen）から1歩（約65cm、2.1ft）下がった位置。ノーバウンドで取れない低い球を見て、
 *   すばやく1歩引いてワンバウンドさせるときの下がった先（書き手と決めた 2026-12-01。4th008。kitchenBack の約46cm では下がる幅が狭く見えた）。
 * - leftInner / rightInner は、レーンの真ん中から少しセンターライン寄り（ボレーを待つ基本の位置など）。
 * - center はセンターラインの延長の上（コートの左右の真ん中。キッチンの真ん中に置くコーンなど）。
 */
export const LANES = { leftSide: 1.5, leftOuter: 3, left: 5, leftInner: 7, leftCenter: 8.5, center: 10, rightCenter: 11.5, rightInner: 13, right: 15, rightOuter: 17, rightSide: 18.5 } as const;
export const DEPTHS = {
	far: { kitchen: 14, inKitchen: 16.5, netSide: 19, kitchenBack: 12.5, kitchenStep: 11.9, kitchenTran: 11.25, tran: TRAN.top, baseline: -2.5 },
	near: { kitchen: 30, inKitchen: 27.5, netSide: 25, kitchenBack: 31.5, kitchenStep: 32.1, kitchenTran: 32.75, tran: TRAN.bottom, baseline: 46.5 },
} as const;
/**
 * 物をラインにくっつけて置くときの、ラインからコーンの中心までの距離（ft。約20cm）。CONE.size（1.1）の半分より少し大きくし、
 * ラインをはさんだ2つのコーンが、ほぼ接して並ぶようにする（中心の間 1.2ft、三角のすき間 約3cm）
 */
const PLACE_GAP = 0.6;
/** 奥をねらう的のコーンを、サイドライン・センターラインから内側に置く距離（ft。約60cm）。ベースラインからの deep（約90cm）より少し狭い */
const PLACE_NEAR = 2;
/**
 * 物（コーンなど）を置くための深さ。名前の書き方は立ち位置と同じ（例: near-leftSide-kitchenEdge）で、spotPoint が DEPTHS と一緒に読む。
 * 人が立つ深さ（DEPTHS）とは分けておく（人が立つ深さには、横から見た図のホームポジションの場所が決まっている。lib/side-figure.ts）。
 * - kitchenEdge: キッチンの中、キッチンラインから約30cm（1ft）ネット側（書き手と決めた 2026-11-30。ボレーディンクの練習で、
 *   キッチンラインの少し手前に置くコーン。dnk013）
 * - kitchenLineIn / kitchenLineOut: キッチンラインのすぐ内（ネット側）とすぐ外（トランの側）。ラインから PLACE_GAP ずつ離す。
 *   ラインをはさんで2つのコーンをくっつけて置くときに使う（書き手 2026-11-30。gam004）
 * - deep: ベースラインから DEEP_INSET（約90cm）コートの内側。奥をねらう的を、ラインぎりぎりではなく少し内側に置くとき
 *   （ぎりぎりをねらうとアウトしやすいため。2026-12-01。4th007）。レーンの sideLineNearLeft・centerLineNearLeft（サイドライン・センターラインから
 *   約60cm）と組み合わせると、半面の奥の左右の角から少し内側になる（例: far-sideLineNearLeft-deep・far-centerLineNearLeft-deep）
 * 物を置く所には、人の立ち位置の深さ（DEPTHS の tran・kitchen など）とレーン（LANES）も使える（PLACE_SPOT）。
 * 例: トランの深さで半面の両端に置くコーンは near-leftSideLine-tran・near-centerLineLeft-tran（2026-12-01。rst003 の派生形 side）
 */
const DEEP_INSET = 3;
export const PLACE_DEPTHS = {
	far: { kitchenEdge: COURT.net - COURT.kitchen + 1, kitchenLineIn: COURT.net - COURT.kitchen + PLACE_GAP, kitchenLineOut: COURT.net - COURT.kitchen - PLACE_GAP, deep: DEEP_INSET },
	near: { kitchenEdge: COURT.net + COURT.kitchen - 1, kitchenLineIn: COURT.net + COURT.kitchen - PLACE_GAP, kitchenLineOut: COURT.net + COURT.kitchen + PLACE_GAP, deep: COURT.length - DEEP_INSET },
} as const;
/**
 * 半面の練習で、手前の人が守る範囲がセンターラインを少し越えるとき（dnk012）の、越える幅（ft。約60cm）。
 * 守る範囲は、サイドラインからセンターラインをこの幅だけ越えた所まで（コートの外は含めない。書き手 2026-11-30）。
 * 範囲の両端にはコーンを置いて示す（塗らない。書き手の指摘 2026-11-30）。越えた側の端が PLACE_LANES の centerOverLeft・centerOverRight。
 * 越えた所で受ける人の立ち位置は、LANES の leftCenter・rightCenter（センターラインから 1.5ft。端のコーンの少し内側）
 */
export const HALF_OVER_FT = 2;
/**
 * 物（コーンなど）を置くためのレーン。人の立ち位置のレーン（LANES）とは分けておく（LANES は人の寄りの幅などの目安で、
 * ラインにくっつける置き場所とは意味が違うため）。名前の書き方は LANES と同じで、spotPoint が LANES と一緒に読む。
 * - leftSideLine / rightSideLine: 左右のサイドラインのすぐ内（キッチンラインと合わせて、コートの四隅に置くコーン）
 * - centerLineLeft / centerLineRight: センターライン（の延長）のすぐ左とすぐ右（2つを並べて、センターラインをはさんで置くコーン）
 * どれもラインから PLACE_GAP 離す（書き手 2026-11-30。gam004）
 * - sideLineNearLeft / sideLineNearRight: 左右のサイドラインから PLACE_NEAR（約60cm）内側。centerLineNearLeft / centerLineNearRight: センターラインから
 *   PLACE_NEAR（約60cm）内側（左側・右側）。deep と組み合わせて、奥をねらう的のコーン2つを置く（far-sideLineNearLeft-deep・far-centerLineNearLeft-deep。
 *   書き手の指摘 2026-12-01。4th007）
 * - centerOverLeft / centerOverRight: センターラインを左・右へ HALF_OVER_FT（約60cm）越えた所。半面より少し広い範囲を守る練習で、
 *   守る範囲の、センターラインを越えた側の端に置くコーン（書き手の指摘 2026-11-30。dnk012）
 */
export const PLACE_LANES = {
	leftSideLine: PLACE_GAP,
	sideLineNearLeft: PLACE_NEAR,
	centerLineNearLeft: COURT.width / 2 - PLACE_NEAR,
	centerOverLeft: COURT.width / 2 - HALF_OVER_FT,
	centerLineLeft: COURT.width / 2 - PLACE_GAP,
	centerLineRight: COURT.width / 2 + PLACE_GAP,
	centerLineNearRight: COURT.width / 2 + PLACE_NEAR,
	sideLineNearRight: COURT.width - PLACE_NEAR,
	centerOverRight: COURT.width / 2 + HALF_OVER_FT,
	rightSideLine: COURT.width - PLACE_GAP,
} as const;
/**
 * 均等に並べるコーンの列（書き手の指摘 2026-12-04。dnk014 のコーン取り合い: 「コーンが奪われたり移動された時に、常にそのコーンを半面に
 * 均等に配置するような感じにしてほしい」）: 半面に1列に並べるコーンを、その手の時点で列にある数で、半面の幅（サイドラインから
 * センターラインまで）に均等に並べる。半面の幅をコーンの数で等しく分け、分けた幅の真ん中に置く（両端のラインからは、間隔の半分だけ内側）。
 * 名前は「手前/奥-leftRow/rightRow-深さ」（例: far-leftRow-kitchenEdge）で、同じ名前のコーンが1つの列になる。cones に書いた順に、
 * サイドラインの側から並べる。打球の takeCone に列の名前を書くと、当たったコーンはその列のセンターラインの側の端に加わる。
 * コーンが抜けた列と加わった列は、どちらも均等に並び直す（Court.astro・court-anim.ts）。
 * 間隔がコーンの三角（CONE.size 約34cm）より狭くなる数（9つより多い）は、重なるのでビルドが止まる（content.config.ts）
 */
const CONE_ROW = /^(near|far)-(left|right)Row-(\w+)$/;
export type ConeRow = { key: string; half: 'left' | 'right'; y: number };
/** 均等に並べる列の名前（例: far-leftRow-kitchenEdge）なら、列の見分け（名前）・半面・深さの y。列の名前でなければ undefined */
export function coneRowOf(name: string): ConeRow | undefined {
	const m = name.match(CONE_ROW);
	if (!m) return undefined;
	const side = m[1] as Side;
	const y = m[3] in DEPTHS[side] ? DEPTHS[side][m[3] as Depth] : m[3] in PLACE_DEPTHS[side] ? PLACE_DEPTHS[side][m[3] as PlaceDepth] : undefined;
	return y === undefined ? undefined : { key: name, half: m[2] as 'left' | 'right', y };
}
/** 列に count 個のコーンを均等に並べたときの x（サイドラインの側から順に） */
export function coneRowXs(half: 'left' | 'right', count: number): number[] {
	const w = COURT.width / 2;
	return Array.from({ length: count }, (_, i) => {
		const fromSide = ((i + 0.5) * w) / count;
		return Math.round((half === 'left' ? fromSide : COURT.width - fromSide) * 1000) / 1000;
	});
}
export type Side = keyof typeof DEPTHS;
export type Lane = keyof typeof LANES;
export type Depth = keyof (typeof DEPTHS)['far'];
type PlaceDepth = keyof (typeof PLACE_DEPTHS)['far'];
type PlaceLane = keyof typeof PLACE_LANES;
const spotRegExp = (lanes: string[], depths: string[]) => new RegExp(`^(near|far)-(${lanes.join('|')})-(${depths.join('|')})$`);
/** 人の立ち位置（at・sidestep・動きや打球の行き先）に使える名前: LANES と DEPTHS だけ */
const SPOT = spotRegExp(Object.keys(LANES), Object.keys(DEPTHS.far));
/** 物（コーンなど）を置く所に使える名前: 人の立ち位置の名前に、物を置くレーンと深さ（PLACE_LANES・PLACE_DEPTHS）を足したもの。均等に並べる列（coneRowOf）は別に読む */
const PLACE_SPOT = spotRegExp(
	[...Object.keys(LANES), ...Object.keys(PLACE_LANES)],
	[...Object.keys(DEPTHS.far), ...Object.keys(PLACE_DEPTHS.far)],
);

/**
 * 名前の付いた立ち位置（例: near-right-baseline）の座標。名前でなければ undefined。
 * 物を置くレーンと深さ（PLACE_LANES・PLACE_DEPTHS）は、物を置く所を読むとき（place: true。コーンの置き場所）だけ読む。
 * 人の立ち位置には使わない決まり（add-drill スキル）を、ここで守る（人の at や打球の to に書くと、人の立ち位置の名前ではないとしてビルドが止まる）
 */
export function spotPoint(name: string, { place = false }: { place?: boolean } = {}): [number, number] | undefined {
	const m = name.match(place ? PLACE_SPOT : SPOT);
	if (!m) return undefined;
	const side = m[1] as Side;
	const depth = m[3] in DEPTHS[side] ? DEPTHS[side][m[3] as Depth] : PLACE_DEPTHS[side][m[3] as PlaceDepth];
	const lane = m[2] in LANES ? LANES[m[2] as Lane] : PLACE_LANES[m[2] as PlaceLane];
	return [lane, depth];
}

/**
 * コーン（書き手と決めた 2026-11-30）: 図のデータの `cones: [位置の名前, …]` に置く的。上から見た図に小さなオレンジの三角で描き、
 * 横から見た図には描かない。打球の行き先に `to: cone.1`（1から数えて何番目のコーンか）と書くと、球はコーンの上で止まり
 * （弾む印もコーンの所）、球が着いた瞬間にコーンが一瞬光る。当たった球の勝ち負けは打球の point で書く（当てた人の得点）。
 * - size: 三角の底辺と高さ（ft）。人（半径 1.3）やボールより小さく、キッチンの中で見つけられる大きさ
 * - stopBefore: 当たる球を、コーンの中心からどれだけ手前（打った人の側）で止めるか（ft）。中心で止めると、ボール（地面で半径約 0.6）が
 *   コーンをほとんど隠し、当たった瞬間にコーンが見えなかったため、コーンの手前の縁に触れる所で止める
 * - tipRound: 頂点の角を丸める大きさ（頂点から辺の長さのこの割合の所までを曲線にする。書き手の指摘 2026-11-30: プラスチックのコーンの先は丸い）
 */
export const CONE = { size: 1.1, stopBefore: 0.7, tipRound: 0.22 } as const;
/**
 * コーンを描く大きさの倍率（CONE.size に掛ける）。人の大きさ（playerR。ページの図で 1.3）に合わせて、共有のプレビュー画像では大きく描く。
 * ただし、固めて置いたコーン（gam004 の、ラインをはさんでくっつけた組）が大きくして重ならないよう、いちばん近いコーンどうしの距離の
 * 0.92 倍（ページの図で、くっつけた2つのコーンの幅と中心の間の比。1.1 / 1.2）までにとどめる。離して置いたコーン（dnk013）は今までどおり大きくする。
 * 描く所（CourtFrame.astro）と、線の名前をコーンからよける所（Court.astro）の両方で使う
 */
export function coneScale(cones: readonly (readonly [number, number])[], playerR: number): number {
	const gap = Math.min(Infinity, ...cones.flatMap((a, i) => cones.slice(i + 1).map((b) => Math.hypot(a[0] - b[0], a[1] - b[1]))));
	return Math.min(playerR / 1.3, Math.max(1, (gap * 0.92) / CONE.size));
}
/**
 * コーンの三角（上が頂点）の3つの角と、幅・高さ。三角の重心を置き場所に合わせる（上へ高さの 2/3、下へ 1/3。当たる球は、その手前の縁で止まる）。
 * 描く形（CourtFrame.astro の coneGeom）と、線の名前との重なりを見る箱（Court.astro の coneBoxes）の両方で使う
 */
export function coneTriangle([x, y]: readonly [number, number], scale: number) {
	const w = CONE.size * scale;
	const h = CONE.size * scale;
	return {
		w,
		h,
		top: [x, y - (h * 2) / 3] as [number, number],
		right: [x + w / 2, y + h / 3] as [number, number],
		left: [x - w / 2, y + h / 3] as [number, number],
	};
}

/**
 * ディンクの打ち合いの立ち位置（書き手と決めた 2026-11-29。The Dink・pickleball.com の記事の目安）。
 * 同じ側の2人がキッチン付近にいるとき、球を受けない人は、球がどこへ飛んでいるか（次に打つ人）で立ち位置を変える。
 * 打った人は、自分の打った球を受ける相手で決め、打ちながら寄る。
 * - line: 次に打つ相手が正面（同じ側の半面。ストレート）なら、基本の位置から外（自分の側のサイドライン寄り）へ寄る幅（ft。約60cm）。
 *   記事の目安は約45cm だが、gam002 で C を約60cm 寄せた形を見て、書き手が「ちょうどいい」と決めた（2026-11-29）
 * - middle: 次に打つ相手が斜め（クロス）のときと、球が味方へ飛ぶ（味方が受けて次に打つ）ときに、基本の位置から真ん中へ寄る幅（ft。約30cm）
 * 柔らかい球が飛ぶ手（SHOT_PACE が soft）で使う。速い球が飛ぶ手では FAST_COVER を使う。
 * 動きは content.config.ts の図の読み込みでコードが足す（データには書かない）
 */
export const DINK_COVER = { line: 2, middle: 1 } as const;
/**
 * 速い球が飛ぶ手（SHOT_PACE が fast。スピードアップ・パンチの打ち合いなど）で、1手のあいだに寄れる幅（ft）。
 * 速い球が続けて来るときは動く時間がないので、移動はディンクの打ち合いより少なくする（書き手の指摘 2026-11-29）。
 * 寄る向き（正面なら外、斜めや味方なら真ん中。打った人も寄る）はディンクのときと同じにする。DINK_COVER で決まる寄る先へ向かって、
 * その手が始まったときの位置からこの幅までだけ動き、寄る先は越えない。ディンクで外へ寄った所から速い球の手に入っても、
 * 1手で寄る先まで戻らず、少しずつ寄る。
 * - line: 約15cm、middle: 約8cm（DINK_COVER の4分の1）。速い球（60〜70km/h）はディンク（25km/h）の2〜3倍の速さで届き、
 *   そのあいだにできるのは構え直しの小さな足の踏みかえぐらいなので、ディンクの4分の1にした
 */
export const FAST_COVER = { line: 0.5, middle: 0.25 } as const;
/**
 * 打球の種類ごとの球の速さの分け方。立ち位置の寄りの幅を決めるのに使う（soft: DINK_COVER、fast: FAST_COVER）。
 * soft は球が飛ぶあいだに動く時間がある球（ディンクの仲間・リセット・ドロップ・ロブ）、fast は動く時間がない球。
 * shotSpeedKmh とそろえてある（soft は 31km/h 以下、fast は 40km/h 以上）。迷ったもの:
 * - shortHop: 速い球を足元で弾んだ直後に取る打ち方だが、打った球はキッチンへ落とす柔らかい球（20km/h）なので soft
 * - rollDink: ディンクの仲間でいちばん速い（31km/h）が、山なりにキッチンへ落とす球なので soft
 * - lob: 球は速くないうえに高く上がって時間がかかる（30km/h）ので soft（下がる人の動きはデータの move で書く）
 * - block: 速い球の勢いを面で止めて返す球で、速い打ち合いの中で打つ（40km/h）ので fast
 * - flick: 手首で速く払うスピードアップの仲間（65km/h）なので fast
 * - serve・return: ベースラインから打つ速い球（50km/h）なので fast（キッチン付近に2人いる側は、ふつうはない）
 * - volley: 練習で続けるためのボレー（30km/h）。少し弧を描いて相手の打ちやすい高さへ返す球で、球が飛ぶあいだに構え直す時間があるので soft
 */
export const SHOT_PACE: Record<Exclude<ShotType, 'move'>, 'soft' | 'fast'> = {
	dink: 'soft',
	rollDink: 'soft',
	sliceDink: 'soft',
	dinkTrap: 'soft',
	sliceDinkTrap: 'soft',
	shortHop: 'soft',
	shovelDink: 'soft',
	volleyDink: 'soft',
	volleyTrap: 'soft',
	volley: 'soft',
	reset: 'soft',
	resetTrap: 'soft',
	// ストローク（トラップ）: フォームを確かめる練習の、相手が手で取れるゆっくりした球（25km/h）なので soft
	driveTrap: 'soft',
	drop: 'soft',
	lob: 'soft',
	speedup: 'fast',
	flick: 'fast',
	punch: 'fast',
	block: 'fast',
	// ダブルバックハンド: 腰より上の球を、両手で力強く打ち返す攻めのボレー（60km/h）
	doubleBackhand: 'fast',
	roll: 'fast',
	drive: 'fast',
	smash: 'fast',
	serve: 'fast',
	return: 'fast',
	// 手で投げる球（toss）: 山なりにゆっくり飛ぶ柔らかい球
	toss: 'soft',
	// 片手で投げ下ろす球（tossOver）: 手で投げる球より速いが、ロールディンクと同じ 31km/h の、キッチンへ落とす球なので soft
	tossOver: 'soft',
};
/**
 * バックハンドで打つのを基本にする打ち方（打ち方で決まるバック）。この打ち方を打つ人は受ける手も含めてバックの構えで描く
 * （Court.astro の paddleOf。データには書かない）。ただし、データでその人に `paddle: fh` とはっきり書いた図はフォアのまま
 * （spd004 のもしもの場面「真ん中の球はフォア側の人が取る」の B など）。
 * - reset・resetTrap: リセットはバックハンドで取ることが多い（書き手と決めた 2026-11-28）
 * - punch: パンチボレーはほとんどバックハンドで打つ（書き手の指摘 2026-11-30:「パンチボレーって大体バックハンドでやる」）。
 *   このサイトではスピードアップを打ち返すカウンターもパンチボレーで描く（spd002）ので、カウンターもバックになる
 * - block: ブロックボレーも基本はバックで打つ（書き手 2026-11-30:「ブロックとかカウンターも基本バックで打ちますね」）
 * 受ける人（次の手でこの打ち方を打つ人）もバックで待つ。速い打ち合いでは来てから構えを替える時間がないため（リセットと同じ考え方）。
 * - doubleBackhand: 両手で持つバックハンドのボレー（書き手 2026-12-01）。バックでしか打たない打ち方
 * ロールボレー（roll）は入れない: カウンターには使っておらず（今の図にない）、腰より低い球をフォアでもバックでも打つ打ち方のため
 */
export const BACKHAND_SHOTS: ReadonlySet<string> = new Set(['reset', 'resetTrap', 'punch', 'block', 'doubleBackhand']);
/**
 * 上から見た図のバックの構えの2つの形（書き手の指摘 2026-11-30）:
 * - front（体の前のバック）: 体の正面で受ける。パドルは体の真ん中かほんの少しバック側に置き、腕は右肩から体の前へ出す。
 *   左の側へ手を伸ばさない。バックハンドのリセット・パンチボレー・ブロックボレーは、ほとんどこの形で取る
 * - reach（伸ばすバック）: 右肩から体の前を横切って、左斜め前へ手を伸ばす。クロスディンクのバックハンドのディンクなど
 * 打ち方ごとの形。迷ったもの:
 * - speedup・flick・roll: ディンクの打ち合いの中で、ディンクと同じ構えから打つ（相手に見分けさせない）ので、ディンクと同じ reach
 * - volleyDink・volleyTrap: キッチンの近くで、柔らかい球に手を伸ばしてノーバウンドで取るので reach
 * - drop・lob・drive・serve・return・smash: 体の横で振る打ち方なので reach（今の図にバックで打つものはない）
 * - volley: 練習で続けるボレーのバックは、ブロックボレー・パンチボレーと同じく体の正面で当てるので front
 * - double（両手のバック。書き手 2026-12-01）: ダブルバックハンドは両手でパドルを持つので、どちらの形とも違う。右肩と左肩から腕を出し、
 *   両手を体の前の少し左（前足の前）に重ね、パドルを左斜め前へ出す。左手は右手のすぐ上（パドルの側）を握る。
 *   打点は片手のバックより体に近い（Zane Navratil「out in front near our front leg」「closer to the body」、pickleball.com）ので、
 *   伸ばすバックほど左へ手を伸ばさず、体の前のバックより左に出す
 */
export type BackhandForm = 'front' | 'reach' | 'double';
export const BACKHAND_FORM: Record<Exclude<ShotType, 'move'>, BackhandForm> = {
	reset: 'front',
	resetTrap: 'front',
	punch: 'front',
	block: 'front',
	volley: 'front',
	doubleBackhand: 'double',
	dink: 'reach',
	rollDink: 'reach',
	sliceDink: 'reach',
	dinkTrap: 'reach',
	sliceDinkTrap: 'reach',
	shortHop: 'reach',
	shovelDink: 'reach',
	volleyDink: 'reach',
	volleyTrap: 'reach',
	speedup: 'reach',
	flick: 'reach',
	roll: 'reach',
	drop: 'reach',
	lob: 'reach',
	drive: 'reach',
	driveTrap: 'reach',
	smash: 'reach',
	serve: 'reach',
	return: 'reach',
	// 手で投げる球（toss）は素手で投げるので、バックの構えにはならない（Court.astro の paddleOf は素手の人の構えを変えない）
	toss: 'front',
	tossOver: 'front',
};
/**
 * 両手でパドルを持つ打ち方（書き手 2026-12-01: ダブルバックハンド）。横から見た図に左腕を足して描く（lib/arm-shape.ts の syncLeftArm）。
 * 実際の図では、上から見たバックの形が両手のバック（BACKHAND_FORM の double）の人が両手で持つ（Court.astro の twoHand）。図の見方のカードはこの一覧で決める
 */
export const TWO_HAND_SHOTS: ReadonlySet<string> = new Set(['doubleBackhand']);
/**
 * 下がってワンバウンドで打つと両手のバックになる打ち方（書き手と決めた 2026-12-01。4th008）: キッチンライン付近（nearKitchen）にいた人が
 * 後ろへ下がり（データの move）、弾んだ球をこの打ち方のバックで打つときは、データに書かなくても両手のバック（BACKHAND_FORM の double）で描く
 * （Court.astro の stepBackTwoHand）。下がって打つバックのロールは、片手では難しいため。データでその手を paddle: fh と書いたときはフォアのまま
 */
export const STEP_BACK_TWO_HAND_SHOTS: ReadonlySet<string> = new Set(['roll']);
/**
 * フォアとバックで、横から見た体の前後の位置（打つ所から体までの距離）が大きく違う打ち方（書き手と決めた 2026-12-01。4th008）。
 * 打つ側を切り替えるだけの人は、ふつう体の前後の位置をフォアとバックの平均に置く（Court.astro）が、この打ち方をフォアとバックの両方で
 * 打つ人は平均しない。ロールボレーは、フォア（腕を前へ伸ばす）とバック（体の前）で約35cm 違い、平均するとバックの面が球に届かない
 */
export const SPLIT_BACK_SHOTS: ReadonlySet<string> = new Set(['roll']);
/** 素手で投げる打ち方（パドルを持たない人 paddle: none だけが投げる。図の見方のカードも素手で描く） */
export const BARE_SHOTS: ReadonlySet<string> = new Set(['toss', 'tossOver']);
/**
 * 両手に1つずつ球を持つ人（手投げに hand を書いた素手の人。書き手の指示 2026-12-01。vly009）の形。
 * handX・handF: 上から見た図の手の位置（体の中心から左右へ handX、前へ handF。人の大きさ FIG に対する割合）。2つの球が重ならないよう、両手を離す。
 * palmF: 手のひらに乗った球の前の位置。
 * sideBack: 横から見た図で、投げない手の球を、手のひら（投げる手の球）から体の側へずらす量（ft）。横から見ると両手が重なるので、ずらして2つ見せる。
 * returnStop: この人へ返す球を、受ける所（手の球の真ん中）の何 ft 手前で止めるか（受けないので、手の球とぶつからない所で止める）
 */
export const TWO_BALL = { handX: 0.95, handF: 2.0, palmF: 2.25, sideBack: 0.8, returnStop: 1.8 } as const;
/** 上から見た図のボールの半径（ft）: 地面で ground、高さ 1ft ごとに perFt だけ大きく、max まで（高さは右の帯で見せる。court-anim.ts と、手に持った球） */
export const TOP_BALL_R = { ground: 0.6, perFt: 0.05, max: 1 } as const;
/** 速い球か（SHOT_PACE が fast）。move は球ではないので false */
export const isFastShot = (t: string): boolean => (SHOT_PACE as Record<string, string>)[t] === 'fast';
/** キッチン付近の深さ（DEPTHS の netSide・inKitchen・kitchen・kitchenBack）にいるか。DINK_COVER を使うかどうかに使う */
const KITCHEN_DEPTHS = ['netSide', 'inKitchen', 'kitchen', 'kitchenBack'] as const;
export function nearKitchen(y: number): boolean {
	return (['far', 'near'] as const).some((side) => {
		const ys = KITCHEN_DEPTHS.map((d) => DEPTHS[side][d]);
		return y >= Math.min(...ys) - 0.01 && y <= Math.max(...ys) + 0.01;
	});
}

/**
 * ドロップの的にする柵（L字）。相手のキッチンに、サイドラインから 40cm、キッチンラインからパドル1本分の位置に置く。
 * データでは `fence: far-left` のように「奥/手前・左/右」で書く（左右は図で見た左右。柵はそのレーンのサイドライン側に置く）。
 */
export const FENCE = {
	/** サイドラインからの距離（40cm） */
	fromSideline: 0.4 / 0.3048,
	/** キッチンラインからの距離（パドル1本分 ≒ 40cm） */
	fromKitchenLine: 0.4 / 0.3048,
	/** キッチンラインと平行な横木の長さ */
	railAlongKitchen: 6.7,
	/** ネットの手前で止める距離 */
	stopBeforeNet: 0.5,
	/** 着地点: 柵の角をねらう（クロスドロップ）ときは角から、柵の内側をねらうときはさらに内側へ、それぞれ縦横にこの距離 */
	cornerInset: 1,
	insideInset: 2.2,
} as const;
const FENCE_SPEC = /^(near|far)-(left|right)$/;
/**
 * 深さをねらう練習の柵（コの字。書き手 2026-12-02。rtn002 のサーブ打ちっぱなし）: `fence: far-back` のように「手前/奥-back」で書くと、
 * そのベースラインの上に端から端まで柵を並べ（FENCE.railAlongKitchen の長さの横木を3つ）、両方のサイドラインのベースラインに近い所にも
 * 1つずつ置く（サイドラインの上、ベースラインからネットの側へ横木1本分）。長すぎてベースラインを越えた球は、弾む前に柵に当たる（アウト）。
 * 打球の行き先に `to: fence.<レーン>`（例: fence.left。レーンは LANES）と書くと、球はそのレーンの所で奥の柵に当たって止まる（弾まない）。
 * 止まる高さは FENCE_BACK.hitFt、柵の手前で止める距離は FENCE_BACK.stop。
 * 球が落ちる半面だけを使うドリル（rtn002・rtn003）は、`fence: far-back-left` のように「手前/奥-back-左/右」で書くと、その半面のベースラインの上と、
 * 外側のサイドラインのベースラインに近い所だけに置く（コの字の半分。センターライン側には置かない。書き手の指摘 2026-12-02: 片面だけの説明なので、片面だけに）
 */
const FENCE_BACK_SPEC = /^(near|far)-back(?:-(left|right))?$/;
/** コの字の柵: 柵に当たった球が止まる高さ（ft。膝の高さ。横から見た図には柵を描かない）と、奥の横木の手前で止める距離（ft。ボールが横木に重ならないように） */
export const FENCE_BACK = { hitFt: 1.3, stop: 0.75 } as const;

/** 柵の線分と、着地点（corner = 柵の角のすぐ内側、inside = 柵の内側。コの字の柵は lane = 奥の横木のレーンの所）の座標 */
export function fenceGeometry(spec: string): {
	segments: [[number, number], [number, number]][];
	targets?: { corner: [number, number]; inside: [number, number] };
	lane?: (x: number) => [number, number];
} {
	const back = spec.match(FENCE_BACK_SPEC);
	if (back) {
		const far = back[1] === 'far';
		const y0 = far ? 0 : COURT.length;
		const toNet = far ? 1 : -1;
		// 柵を置く幅（全面か、半面）。横木は railAlongKitchen くらいの長さで、幅を等しく分ける（全面は3本、半面は2本）
		const half = back[2] as 'left' | 'right' | undefined;
		const [xa, xb] = half === 'left' ? [0, COURT.width / 2] : half === 'right' ? [COURT.width / 2, COURT.width] : [0, COURT.width];
		const n = Math.ceil((xb - xa) / FENCE.railAlongKitchen - 0.05);
		const w = (xb - xa) / n;
		// 横の柵は外側のサイドラインの上だけ（全面なら両方）
		const sides = half === 'left' ? [0] : half === 'right' ? [COURT.width] : [0, COURT.width];
		const segments: [[number, number], [number, number]][] = [
			...Array.from({ length: n }, (_, i) => [[round(xa + i * w), y0], [round(xa + (i + 1) * w), y0]] as [[number, number], [number, number]]),
			...sides.map((x) => [[x, y0], [x, round(y0 + toNet * FENCE.railAlongKitchen)]] as [[number, number], [number, number]]),
		];
		return { segments, lane: (x) => [x, round(y0 + toNet * FENCE_BACK.stop)] };
	}
	const m = spec.match(FENCE_SPEC);
	if (!m) throw new Error(`コート図: fence は near-left のように「手前/奥-左/右」か、far-back のように「手前/奥-back」（コの字）、far-back-left のように「手前/奥-back-左/右」（半面だけのコの字）で書く（"${spec}"）`);
	const far = m[1] === 'far';
	const left = m[2] === 'left';
	const kitchenLine = far ? COURT.net - COURT.kitchen : COURT.net + COURT.kitchen;
	const toNet = far ? 1 : -1; // キッチンラインからネットへ向かう向き
	const inward = left ? 1 : -1; // サイドラインからコートの内側へ向かう向き
	const x0 = left ? FENCE.fromSideline : COURT.width - FENCE.fromSideline;
	const y0 = kitchenLine + toNet * FENCE.fromKitchenLine;
	const p = (dx: number, dy: number): [number, number] => [round(x0 + inward * dx), round(y0 + toNet * dy)];
	const corner = p(0, 0);
	const segments: [[number, number], [number, number]][] = [
		[corner, p(FENCE.railAlongKitchen, 0)],
		[corner, [corner[0], round(COURT.net - toNet * FENCE.stopBeforeNet)]],
	];
	return {
		segments,
		targets: { corner: p(FENCE.cornerInset, FENCE.cornerInset), inside: p(FENCE.insideInset, FENCE.insideInset) },
	};
}
const round = (n: number) => Math.round(n * 100) / 100;

/**
 * ラインマーカー（書き手 2026-12-02。rtn002）: コートに置く平たい線の目印。図のデータの `lineMarkers: [far-deep]` のように名前で置く。
 * 置く向きは名前の形で決まる:
 * - 「手前/奥-深さ」（例: far-deep）: ベースラインと平行に、コートの幅いっぱいに置く（深さは人の立ち位置の DEPTHS か、物を置く PLACE_DEPTHS。
 *   far-deep はベースラインから約90cm 内側）
 * - 「手前/奥-左/右-深さ」（例: far-left-deep）: ベースラインと平行に、その半面の幅だけに置く（書き手の指摘 2026-12-02。rtn002: 球が落ちる半面だけを使う
 *   ドリルは、柵とラインマーカーをその半面だけに置く）。深さが kitchen のものは、下のネットと直角のラインマーカーになる
 * - 「手前/奥-レーン-kitchen」（例: far-left-kitchen）: ネットと直角に、そのレーン（LANES か PLACE_LANES）の所に、キッチンラインから
 *   ネットの手前（stopBeforeNet）まで置く（書き手 2026-12-02。gam012: キッチンの中の半面の真ん中あたりに縦に並べ、外側で弾んだらアウト）。
 *   深さは kitchen だけ（キッチンの奥行きいっぱい）
 * - 「手前/奥-レーン-kitchenLine」（例: near-center-kitchenLine）: ネットと直角に、そのレーンの所に1本（約40cm）だけ置く。キッチンラインに
 *   少しかかり（ネットの側へ overKitchenLine）、残りはキッチンラインの後ろ（ベースラインの側）に出る（書き手の指摘 2026-12-04。dnk017:
 *   動く人が打つたびに足でタッチしに行く目印。キッチンラインに重なるように、どちらかというと後ろに1本置く）
 * 上から見た図に、コートの白い線と見分けがつくライム（サイトのアクセントの色）の線で描く。横から見た図では、地面の線の上の小さな印
 * （ネットと直角のものは、置いた長さの帯）で描く。
 * 打球の行き先に書ける名前（ベースラインと平行な、最初のラインマーカーを使う）:
 * - marker.beyond.<レーン>: ラインマーカーを越えた所（ラインマーカーとベースラインの真ん中）。深い球のねらい
 * - marker.short.<レーン>: ラインマーカーの手前（ネットの側へ shortFt）。届かなかった球
 * - band: 線の太さ（ft）、edge: 濃い縁の太さ（ft）。柵（FENCE_LOOK.bar 0.34）より細くする
 * - stopBeforeNet: ネットと直角のラインマーカーを、ネットのどれだけ手前で止めるか（ft。L字の柵の FENCE.stopBeforeNet と同じ）
 * - overKitchenLine: キッチンラインにかけて置く1本（kitchenLine）が、キッチンラインからネットの側へどれだけ出るか（ft。約9cm。残りの約31cm は後ろ）
 * - piece: 1本の長さ（ft。約40cm）、gap: 並べるときの間の目安（ft）。ラインマーカーは約40cm の物を間をあけて並べて置くので、上から見た図では
 *   つながった線ではなく、約40cm の短い線を間をあけて並べた点線で描く（書き手の指摘 2026-12-02。lineMarkerPieces）
 */
export const LINE_MARKER = { beyondAt: 0.5, shortFt: 4, band: 0.26, edge: 0.07, stopBeforeNet: 0.5, piece: 1.31, gap: 0.55, overKitchenLine: 0.3 } as const;
/**
 * ラインマーカーの線分を、約40cm（piece）の物を並べた形に分ける（書き手の指摘 2026-12-02）。両端に1本ずつ置き、間（gap の目安）を等しくそろえる。
 * 線分が1本より短ければ、そのまま1本で返す
 */
export function lineMarkerPieces([a, b]: [[number, number], [number, number]]): [[number, number], [number, number]][] {
	const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
	const { piece, gap } = LINE_MARKER;
	if (len <= piece) return [[a, b]];
	const n = Math.max(2, Math.round((len + gap) / (piece + gap)));
	const step = (len - piece) / (n - 1);
	const ux = (b[0] - a[0]) / len;
	const uy = (b[1] - a[1]) / len;
	const at = (d: number): [number, number] => [round(a[0] + ux * d), round(a[1] + uy * d)];
	return Array.from({ length: n }, (_, i) => [at(i * step), at(i * step + piece)]);
}
const MARKER_SPEC = /^(near|far)-(\w+)$/;
const MARKER_ACROSS_SPEC = /^(near|far)-(\w+)-kitchen$/;
const MARKER_ON_KITCHEN_LINE_SPEC = /^(near|far)-(\w+)-kitchenLine$/;
const MARKER_HALF_SPEC = /^(near|far)-(left|right)-(\w+)$/;
/**
 * ラインマーカーの線分。across: ネットと直角に置いたか。ベースラインと平行なものは、位置（y）と、そのラインマーカーの側のベースラインの y も返す。
 * 名前でなければ undefined
 */
export function lineMarkerGeometry(
	spec: string,
): { across: false; y: number; baseline: number; segment: [[number, number], [number, number]] } | { across: true; segment: [[number, number], [number, number]] } | undefined {
	// キッチンラインにかけて置く1本（「手前/奥-レーン-kitchenLine」）。ネットと直角に、ネットの側へ overKitchenLine 出し、残りを後ろへ出す
	const k = spec.match(MARKER_ON_KITCHEN_LINE_SPEC);
	if (k) {
		const x = k[2] in LANES ? LANES[k[2] as Lane] : k[2] in PLACE_LANES ? PLACE_LANES[k[2] as PlaceLane] : undefined;
		if (x === undefined) return undefined;
		const toNet = k[1] === 'far' ? 1 : -1;
		const kitchenLine = COURT.net - toNet * COURT.kitchen;
		const front = kitchenLine + toNet * LINE_MARKER.overKitchenLine;
		// 長さは1本（piece）よりわずかに短くする（ちょうど piece だと、小数の誤差で lineMarkerPieces が2本に分けることがある）
		return { across: true, segment: [[x, round(front)], [x, round(front - toNet * (LINE_MARKER.piece - 0.01))]] };
	}
	const a = spec.match(MARKER_ACROSS_SPEC);
	if (a) {
		const x = a[2] in LANES ? LANES[a[2] as Lane] : a[2] in PLACE_LANES ? PLACE_LANES[a[2] as PlaceLane] : undefined;
		if (x === undefined) return undefined;
		const toNet = a[1] === 'far' ? 1 : -1;
		const kitchenLine = COURT.net - toNet * COURT.kitchen;
		return { across: true, segment: [[x, kitchenLine], [x, round(COURT.net - toNet * LINE_MARKER.stopBeforeNet)]] };
	}
	const h = spec.match(MARKER_HALF_SPEC);
	const m = h ? ([h[0], h[1], h[3]] as const) : spec.match(MARKER_SPEC);
	if (!m) return undefined;
	const side = m[1] as Side;
	const y = m[2] in DEPTHS[side] ? DEPTHS[side][m[2] as Depth] : m[2] in PLACE_DEPTHS[side] ? PLACE_DEPTHS[side][m[2] as PlaceDepth] : undefined;
	if (y === undefined || y < 0 || y > COURT.length) return undefined;
	// 半面だけに置くときは、その半面の幅（左は 0〜10、右は 10〜20）
	const [xa, xb] = h?.[2] === 'left' ? [0, COURT.width / 2] : h?.[2] === 'right' ? [COURT.width / 2, COURT.width] : [0, COURT.width];
	return { across: false, y, baseline: side === 'far' ? 0 : COURT.length, segment: [[xa, y], [xb, y]] };
}
/** ラインマーカーを越えた所（beyond）・手前（short）の着地点の y */
export function markerTargetY(g: { y: number; baseline: number }, where: 'beyond' | 'short'): number {
	const toNet = g.baseline < COURT.net ? 1 : -1;
	return round(where === 'beyond' ? g.baseline + (g.y - g.baseline) * LINE_MARKER.beyondAt : g.y + toNet * LINE_MARKER.shortFt);
}

/**
 * 判定役（人の role: judge。書き手 2026-12-02。rtn002）: 柵の後ろに立ち、深さをねらう球が弾んだ（柵に当たった）直後に、手でサインを出す。
 * パドルは持たない（コードが paddle: none にする）。サインは、ラインマーカーと着地点から、コードが決める（content.config.ts の call）:
 * - good: ラインマーカーを越えて入った（ラインマーカーとベースラインの間で弾んだ）→ 両腕で頭の上に丸
 * - out: 柵に先に当たった → 片腕を上へまっすぐ伸ばし、人差し指を立てる
 * - short: ラインマーカーより手前で弾んだ → 両腕を胸の前で交差（バツ）
 * 上から見た図では、判定役の右に文字（JUDGE_CALL_LABEL）を出す（「得点」「×」と同じ出方）。横から見た図では腕の形で見せる。
 * arm は手前の腕、arm2 は奥の腕（横から見ると体の奥に隠れる）の関節の角度（lib/side-figure.ts の PoseAngles。素手なので paddle は手のひらの向き）。
 * finger: 人差し指を立てて見せるか（1 = 見せる）。ひざと上体は4つとも同じにして、腕だけを動かす。
 * 角度は /dev/joints/ の範囲（lib/joint-range.ts。肩 -45〜170、ひじ 0〜140）に入れてある
 */
export type JudgeCall = 'good' | 'out' | 'short';
type JudgeArm = { knee: number; lean: number; shoulder: number; elbow: number; paddle: number };
export type JudgePose = { arm: JudgeArm; arm2: JudgeArm; finger: number };
const JUDGE_BODY = { knee: 12, lean: 3 } as const;
export const JUDGE_POSES: Record<'ready' | JudgeCall, JudgePose> = {
	// 構え: 背を伸ばして立ち、両腕は体の横に下ろす
	ready: { arm: { ...JUDGE_BODY, shoulder: 8, elbow: 18, paddle: 0 }, arm2: { ...JUDGE_BODY, shoulder: 8, elbow: 18, paddle: 0 }, finger: 0 },
	// 丸: 両腕を前から頭の上へ上げ、ひじを曲げて手を頭の上で合わせる（横から見ると、ひじが前上に出て、手が頭のすぐ上に来る弧）
	good: { arm: { ...JUDGE_BODY, shoulder: 145, elbow: 85, paddle: 0 }, arm2: { ...JUDGE_BODY, shoulder: 145, elbow: 85, paddle: 0 }, finger: 0 },
	// アウト: 手前の腕を上へまっすぐ伸ばし（肩は範囲の上の端 170°）、人差し指を立てる。奥の腕は下ろしたまま
	out: { arm: { ...JUDGE_BODY, shoulder: 170, elbow: 0, paddle: 0 }, arm2: { ...JUDGE_BODY, shoulder: 8, elbow: 18, paddle: 0 }, finger: 1 },
	// バツ: 胸の前で両方の前腕を交差させる。手前の腕は上腕を前へほぼ水平に出して前腕を上へ立て、奥の腕は上腕を下ろしたまま前腕を前上へ出す。
	// 横から見ると、2本の前腕が胸の前（高さ約1.2m、体の約30cm 前）で約65°に交わる
	short: { arm: { ...JUDGE_BODY, shoulder: 60, elbow: 135, paddle: 0 }, arm2: { ...JUDGE_BODY, shoulder: 10, elbow: 120, paddle: 0 }, finger: 0 },
};
/**
 * 判定役のサインの文字（上から見た図）。丸は「得点」と同じ生成り、アウトとバツはミスと同じ赤（styles/court.css の .call-label）。
 * 丸とバツは記号の右に言葉を並べ（「○ 深い」「× 短すぎる」）、アウトは「アウト」の文字だけ（書き手の指摘 2026-12-02。rtn002）
 */
export const JUDGE_CALL_LABEL: Record<JudgeCall, { mark?: string; word: string }> = { good: { mark: '○', word: '深い' }, out: { word: 'アウト' }, short: { mark: '×', word: '短すぎる' } };
/** 判定役のサインの文字を1つの文字列にしたもの（読み上げや説明の文に使う） */
export const JUDGE_CALL_TEXT: Record<JudgeCall, string> = Object.fromEntries(
	(Object.keys(JUDGE_CALL_LABEL) as JudgeCall[]).map((c) => [c, [JUDGE_CALL_LABEL[c].mark, JUDGE_CALL_LABEL[c].word].filter(Boolean).join(' ')]),
) as Record<JudgeCall, string>;
/**
 * 判定役のサインの文字の大きさ（ft。styles/court.css の .call-mark・.call-word と合わせる。○・× は mark、言葉は word。gap は記号と言葉の間）と、文字の箱の半分の幅。
 * 文字は図（凡例のカードも）の枠の中に収める（書き手の指摘 2026-12-02: 凡例のカードで「アウト」の右端が切れていた）。置く所を決めるときは、
 * この半分の幅で枠からはみ出さないように寄せる（Court.astro の callOf、DiagramLegend.astro の判定役のカード）
 */
export const JUDGE_CALL_FS = { mark: 2.6, word: 1.8, gap: 0.4 } as const;
export const judgeCallHalf = (c: JudgeCall) => {
	const { mark, word } = JUDGE_CALL_LABEL[c];
	return ((mark ? [...mark].length * JUDGE_CALL_FS.mark + JUDGE_CALL_FS.gap : 0) + [...word].length * JUDGE_CALL_FS.word) / 2;
};
/** 横から見た図の人差し指の長さと太さ（ft。手の丸の中心から。実物より少し太く長く描く） */
export const JUDGE_FINGER = { len: 0.38, width: 0.09 } as const;

/** 「人の手前に落とす」着地点（to: A.front）: 受ける人のネット側、どれだけ手前か（ft） */
export const LAND_IN_FRONT_FT = 2.5;
/** 受ける人の手前の着地点の座標。y はその人の位置、ネットへ向かって LAND_IN_FRONT_FT */
export function landInFront(x: number, y: number): [number, number] {
	return [x, round(y + (y < COURT.net ? 1 : -1) * LAND_IN_FRONT_FT)];
}

/** 人の役割（色分けと凡例に使う） */
export const roleLabels = {
	feed: '球出し役',
	practice: '練習役',
	partner: '味方',
	opponent: '相手',
	// 判定役（書き手 2026-12-02。rtn002）: 柵の後ろで球の深さを見て、手でサインを出す人（JUDGE_POSES）。打たない
	judge: '判定役',
} as const;
export type Role = keyof typeof roleLabels;

/** 打球・動きの種類（線の色・形と凡例に使う） */
export const shotLabels = {
	dink: 'ディンク',
	drop: 'ドロップ',
	reset: 'リセット',
	drive: 'ドライブ・ストローク',
	volleyDink: 'ボレーディンク',
	// 練習で続けるためのボレー（書き手 2026-11-30:「普通のボレーを足しましょう。練習専用のボレー」「続けるボレーなので、若干弧を描くような感じ」）。
	// ボレーボレー（vly001〜003）のように、相手が打ちやすい高さへ返して打ち合いを続ける。試合で速い球を止めるブロックボレー、
	// 攻めるパンチボレーとは分ける
	volley: 'ボレー',
	block: 'ブロックボレー',
	roll: 'ロールボレー',
	punch: 'パンチボレー',
	// 両手でパドルを持つバックハンドのボレー（書き手 2026-12-01:「ここぞという時に、バックハンドで非常に力強く相手に打ち返すことができる攻撃的なショット」）。
	// 腰より上の球をノーバウンドで打つ。図の線の名前に出るので短くする（両手で持つことは「図の見方」の説明と用語集に書く）
	doubleBackhand: 'ダブルバックハンド',
	speedup: 'スピードアップ',
	flick: 'フリック',
	rollDink: 'ロールディンク',
	sliceDink: 'スライスディンク',
	shortHop: 'ショートホップ',
	// ショベル（スクープ）: 体の横か少し後ろの低い球を、面を大きく開いてすくうように運ぶディンク（書き手が足した 2026-12-14。dnk019・dnk020・drp009）
	shovelDink: 'ショベル',
	dinkTrap: 'ディンク（トラップ）',
	sliceDinkTrap: 'スライスディンク（トラップ）',
	resetTrap: 'リセット（トラップ）',
	volleyTrap: 'ボレー（トラップ）',
	// ストローク（トラップ）（書き手の指示 2026-12-02。drv003）: ベースラインの後ろで、弾んできた球をストロークの構えのままパドルで受けてポンと上げ、
	// 足元でもう一度弾ませてから、ストロークで打つ。強く打たず、フォームを確かめる
	driveTrap: 'ストローク（トラップ）',
	lob: 'ロブ',
	smash: 'スマッシュ',
	serve: 'サーブ',
	return: 'リターン',
	// 手で投げる（書き手 2026-12-01: リセットキャッチボール。rst001）: パドルを持たない人（paddle: none）が、両手を水をすくう形にして
	// 球を乗せ、下半身の動きで下から前上へふわっと投げる。受ける人は下半身を落として、両手で勢いを吸収して受ける
	toss: '手で投げる',
	// 片手で投げ下ろす（書き手の指示 2026-12-01。dnk009 の球出し）: 右手に球を持ち、肩の上へ振りかぶって、上から相手の足元へ勢いよく投げ下ろす。
	// データでは toss に throw: overhand と書く（content.config.ts がこの打ち方に直す）
	tossOver: '片手で投げ下ろす',
	move: '人の動き',
} as const;
export type ShotType = keyof typeof shotLabels;
/**
 * トラップしてから打つ打ち方と、そのあとに打つ元の打ち方（書き手と決めた）。来た球をパドルで受けて勢いを殺し、ポンと少し上げる。
 * ディンクは、足元でワンバウンドさせてから打つ。リセットとボレーは弾ませずに、落ちてきた球を打つ（ボレーはボレーディンクで打つ）。
 * ストローク（driveTrap。2026-12-02。drv003）は、弾んできた球をストロークの構えのまま受けてポンと上げ、足元でもう一度弾ませてから打つ。
 * 打つ形・高さ・速さは元の打ち方と同じ。ただしストロークのトラップは、フォームを確かめる練習の球なので、相手が手で取れる速さ（shotSpeedKmh）
 */
export const TRAP_BASE = { dinkTrap: 'dink', sliceDinkTrap: 'sliceDink', resetTrap: 'reset', volleyTrap: 'volleyDink', driveTrap: 'drive' } as const;
/**
 * トラップしてから打つ打ち方の、アニメーションの線の名前（ふつうは元の打ち方の名前。Court.astro）。
 * ストローク（トラップ）は、強く打たずにフォームを確かめる球なので、「ドライブ・ストローク」ではなく「ストローク」と出す（2026-12-02。drv003）
 */
export const TRAP_LINE_LABEL: Partial<Record<keyof typeof TRAP_BASE, string>> = { driveTrap: 'ストローク' };
export type TrapShot = keyof typeof TRAP_BASE;
/** 弾ませずに打つトラップ（ポンと上げて、落ちてきた球を打つ。書き手の指摘: リセットのトラップはワンバウンドしない） */
export const TRAP_NO_BOUNCE = new Set<string>(['resetTrap', 'volleyTrap']);
/** 打つ形を決めるときの打ち方（トラップは元の打ち方） */
export const baseShot = (t: string): string => (TRAP_BASE as Record<string, string>)[t] ?? t;

/**
 * 打球の線の曲げ具合。上から見た図ではボールの通り道はほぼまっすぐなので、すべて 0（まっすぐ）。
 * 高さは横から見た帯で見せる。
 */
export const shotCurve: Record<ShotType, number> = {
	lob: 0,
	drop: 0,
	dink: 0,
	reset: 0,
	serve: 0,
	return: 0,
	speedup: 0,
	flick: 0,
	rollDink: 0,
	sliceDink: 0,
	shortHop: 0,
	shovelDink: 0,
	dinkTrap: 0,
	sliceDinkTrap: 0,
	resetTrap: 0,
	volleyTrap: 0,
	driveTrap: 0,
	smash: 0,
	drive: 0,
	volleyDink: 0,
	volley: 0,
	block: 0,
	roll: 0,
	punch: 0,
	doubleBackhand: 0,
	toss: 0,
	tossOver: 0,
	move: 0,
};

/**
 * 打球のおおよその速さ（時速 km、実際の球速の目安）。人の動きは歩く・小走りの速さ。
 * アニメーションでは、飛ぶ時間 = 距離 ÷ この速さ にして、同じ種類の球は距離によらず同じ速さに見せる。
 * 実際の速さのままでは目で追えないので、全体を ANIM_SLOWDOWN 倍ゆっくり再生する（種類どうしの速さの比は保つ）。
 */
export const shotSpeedKmh: Record<ShotType, number> = {
	smash: 75,
	speedup: 70,
	flick: 65,
	drive: 65,
	// ディンクの仲間の速さ: ロールがいちばん速く、スライスとショートホップはゆっくり（書き手の指摘 2026-11-28）
	rollDink: 31,
	sliceDink: 20,
	shortHop: 20,
	shovelDink: 18,
	dinkTrap: 25,
	sliceDinkTrap: 20,
	resetTrap: 30,
	volleyTrap: 25,
	// ストローク（トラップ）: フォームを確かめる練習の球。強く打たず、相手（球出し役）が手で取れる速さ（書き手の指示 2026-12-02。drv003:
	// 「キャッチできるぐらいの勢いで返球」）。ふつうのドライブ（65）よりずっとゆっくり。打つ形は元のドライブのまま
	driveTrap: 25,
	punch: 60,
	// ダブルバックハンド: パンチボレーと同じくらいの速い球（両手で振り抜くので、ブロックやボレーよりずっと速い）
	doubleBackhand: 60,
	roll: 50,
	block: 40,
	// 練習で続けるボレー: ブロックボレー（40）より少しゆっくり。相手が構え直して返せる速さ
	volley: 30,
	volleyDink: 25,
	serve: 50,
	return: 50,
	drop: 30,
	reset: 30,
	lob: 30,
	dink: 25,
	// 手で投げる球: キッチンの中どうし（約3.4m）を、山なりにふわっと投げる（実際の空を飛ぶ時間 約0.8秒から）
	toss: 12,
	// 片手で投げ下ろす球: ふわっとさせず、攻めのロールディンクと同じ速さで、足元へ勢いよく（書き手の指摘 2026-12-01。dnk009: ロールディンクと同じような軌道に）
	tossOver: 31,
	move: 12,
};
/**
 * 片手ずつ投げる手投げ（toss に hand を書いた手。両手に1つずつ球を持ち、片方だけを投げる反応の球出し）の速さ（時速 km）。
 * 書き手の指摘 2026-12-01（vly009: 投げる球はもっと速く）。反応してボレーで打ち返す練習の球なので、両手で下からふわっと送る手投げ（toss の 12km/h。
 * rst001・rst002 はこのまま）ではなく、片手で投げ下ろす球（tossOver）と同じ 30km/h にする。練習で続けるボレー（volley）と同じ速さで、
 * キッチンライン付近で受けても反応が間に合い、ボレーの練習の球として速すぎない。
 * 山の高さは手投げと同じ肩の少し下（shoulder・約1.4m）のままにする。腰（約1m）から約4.3m 先の腰上（約1.2m）へ 30km/h で投げると、
 * 空を飛ぶのは約0.5秒で、重力でまっすぐの線から約30cm 垂れる（約1.4m の山になる）ため、この速さに合った低めの弧になっている
 */
export const TOSS_HAND_KMH = 30;
/** アニメーションをどれだけゆっくり再生するか（実際の何倍の時間をかけるか） */
export const ANIM_SLOWDOWN = 1.7;
/**
 * 人が相手の打球を見てから動き出すまでの時間（秒）。相手が打った手と同じ手で動く人（ロブを見て下がる、
 * 打たれた球に合わせてサイドステップするなど）は、この分だけ遅れて動き出す。自分で打ちながら動くときは遅れない
 */
export const REACTION_S = 0.3;
export const reactionMs = Math.round(REACTION_S * 1000 * ANIM_SLOWDOWN);
/*
 * 反応して動く人の動き方（Court.astro の quickStep、scripts/court-anim.ts の movers）:
 * ふつうは、反応の遅れのあと、球が届くまでいっぱいに使って動く（ロブを見て下がる、球に合わせて寄るなど）。
 * ただし、ワンバウンドさせるために下がる人（同じ手に、自分へ来る弾む球（bounce: front か弾む所を書いた球）があり、
 * データの move でネットから離れる向きへ動く人。sidestep の動きと、ロブを見て走って下がる動きは除く）は、相手が打った瞬間に判断して（反応の遅れは同じ）、
 * 自分の速さ（data-ms。約0.4秒）ですばやく1歩引き、そこで球を待つ（書き手と決めた 2026-12-01。4th008: 球が届くまで引き伸ばすと、
 * 球が出た直後からゆっくり下がり続け、最初から下がっているように見えた）
 */
/**
 * 打つ動きの時間（ミリ秒。上から見た図・横から見た図・図の見方のカードで共通。scripts/court-anim.ts と components/DiagramLegend.astro）:
 * 振りかぶり → 打つ所 → 振り抜き（swing）、振り抜いた形で止める（hold）、パドルと腕の構えを戻す（ret）。
 * 上から見た図でボールを指し始めるのと、横から見た図でホームポジションへ移るのも、ret のあいだに同じ速さで進む（court-anim.ts の trackWeight）。
 * 打ってから戻り終わるまでを約0.5秒にする（書き手の指摘 2026-11-29:「打った後にホームポジションに戻るのが遅い」。
 * 前は hold 220・ret 450 で約0.8秒）。hold 80（約5こま）は振り抜いた形が見えるいちばん短い長さ、ret 250 は速い球の打ち合いで
 * 次の球までに構え直せる速さ。人がコートの上を動く速さは変えない
 */
export const SWING_TIMING = { swing: 300, hold: 80, ret: 250 } as const;
/**
 * キッチンの中（キッチンラインよりネット側。立ち位置の深さなら inKitchen・netSide）に立って、パドルを持って打つ人の打ち方
 * （書き手の指示 2026-12-01。rst002 の手投げのリセット「ずっとリセットの構えで、下半身の動きだけで打つ」を、キッチンの中でラリーするとき全部の決まりにした）。
 * 打っていない間もホームポジションへ戻らず、打つ球の構えのまま待つ（court-anim.ts の trackWeight を使わない。lib/side-figure.ts の holdsShotStance）。
 * 打つときは腕を大きく振らず、下半身で打つ: 引き切りでひざを曲げて沈み（dip）、ひざを伸ばしながら当てて、振り抜きで少し伸び上がる（rise）。
 * arm: 引き切りと振り抜きの腕の形を、打つ瞬間の形から元の決めのポーズへ動かす割合（0 = 腕は動かさない）。
 * dip・rise: 打つ瞬間のひざの曲げに足す・引く角度（度）。上体の前傾はその lean 倍だけ一緒に変える（上体の前傾はひざの曲げの半分以下の決まり）。
 * ひざ 60° から 75° へ沈むと腰は約6cm、48° へ伸びると約4cm 上がり、横から見た図で上下に動いて見える
 */
export const KITCHEN_SWING = { arm: 0.3, dip: 15, rise: 12, lean: 0.25 } as const;
/** 1手の時間の下限・上限（ミリ秒）。短すぎて見えない・長すぎて待たされることがないようにする */
export const ANIM_MS_MIN = 400;
export const ANIM_MS_MAX = 2000;

/**
 * 距離（ft）と種類から、アニメーションで飛ぶ（動く）時間（ミリ秒）を出す。kmh を渡すと、種類の速さの代わりに使う（片手ずつ投げる手投げの TOSS_HAND_KMH）。
 * cap を false にすると、上限（ANIM_MS_MAX）を当てない（回り道の人の動き。content.config.ts の detour。長い道のりも人のふつうの速さで動く）
 */
export function animMs(type: ShotType, distanceFt: number, kmh = shotSpeedKmh[type], cap = true): number {
	const ftPerSec = (kmh * 1000) / 3600 / 0.3048;
	const ms = (distanceFt / ftPerSec) * 1000 * ANIM_SLOWDOWN;
	return Math.round(Math.min(cap ? ANIM_MS_MAX : Infinity, Math.max(ANIM_MS_MIN, ms)));
}

/**
 * 強調できるエリア（名前 → 矩形 [x, y, 幅, 高さ]）。
 * kitchen-left-top などはキッチンの半分（左右の半面の、奥・手前のキッチン）。半面で打ち合うドリルで、落としてよいキッチンを塗るときに使う
 * （書き手が決めた 2026-12-04。dnk001 の派生形 kitchen。前はコートの幅いっぱいの kitchen-top・kitchen-bottom で塗っていた）
 */
export const zoneRects = {
	left: [0, 0, 10, 44],
	right: [10, 0, 10, 44],
	'kitchen-top': [0, 15, 20, 7],
	'kitchen-bottom': [0, 22, 20, 7],
	'kitchen-left-top': [0, 15, 10, 7],
	'kitchen-left-bottom': [0, 22, 10, 7],
	'kitchen-right-top': [10, 15, 10, 7],
	'kitchen-right-bottom': [10, 22, 10, 7],
	'left-top': [0, 0, 10, 22],
	'right-top': [10, 0, 10, 22],
	'left-bottom': [0, 22, 10, 22],
	'right-bottom': [10, 22, 10, 22],
} as const satisfies Record<string, readonly [number, number, number, number]>;
export type ZoneName = keyof typeof zoneRects;

/**
 * ボールの高さの段階（フィート。値はあとで調整する）。低い順。
 * アニメーションのボールの大きさに使う（真上から見た図なので、高い球ほど大きく描く）。
 */
export const heightLevels = {
	ground: { label: '地面', note: 'バウンドする位置', ft: 0 },
	// ショートホップの打点: 弾んだ直後、球が上がりきる前の低い所（Richard の動画: 足首〜すねの高さで、体を深く沈めて打つ）
	shin: { label: 'すねの高さ', note: 'ショートホップの打点（弾んだ直後の低い球）', ft: 0.7 },
	knee: { label: '膝の高さ', note: 'ディンク・ドライブの打点（弾んで低くなった球を打つ）', ft: 1.3 },
	belowWaist: { label: '腰の下', note: 'ドロップ・ロブ・ロールボレー・ボレーディンクの打点', ft: 2.0 },
	thigh: { label: '太ももの高さ', note: 'サーブ・リターンの打点（サーブはおへそより下で打つ決まり）', ft: 2.4 },
	underTape: { label: '白帯のちょい下', note: 'スピードアップの打点（ネットより少し低い球）', ft: 2.5 },
	tape: { label: 'ネットの白帯', note: 'ネットの高さ', ft: 2.9 },
	waist: { label: '腰の高さ', note: '腰より上のリセット・ボレーの打点。手で投げる・受ける高さ', ft: 3.2 },
	overTape: { label: '白帯のちょい上', note: 'フリックの打点', ft: 3.3 },
	// ディンクはネットぎりぎりを通さない（ネットにかけやすい）。ネットの上は余裕を持って通し、相手が打つところで低くなればよい（書き手の指摘、2026-11-28）
	dinkArc: { label: '白帯の約30cm上', note: 'ディンク・ボレーディンク・リセットの頂点（打つ人の側で山になり、ネットを越えたら下がる）。ボレーの頂点（真ん中で山になる）', ft: 3.9 },
	waistToShoulder: { label: '腰上〜肩下', note: 'ボレーの打点', ft: 4.0 },
	// 手で投げる球の山。弧は残しつつ低くする（書き手の指摘 2026-12-01: 最高到達点を少し低く）。約1.4m
	shoulder: { label: '肩の少し下', note: '手で投げる球の頂点。片手で投げ下ろす球が手から離れる高さ', ft: 4.6 },
	// 片手で投げ下ろす球の山。肩の高さで手から離れた球が、手の少し先で約12cm 上がってから下がる（ロールディンクと同じ、打つ人の側で山になる弧）
	aboveShoulder: { label: '肩の少し上', note: '片手で投げ下ろす球の頂点', ft: 5.0 },
	head: { label: '肩より上・頭付近', note: '強めのボレーの打点', ft: 5.5 },
	aboveTape: { label: '白帯から上', note: 'サーブ・リターン・ドロップの頂点', ft: 6.0 },
	// 腕とパドルをいっぱいに伸ばして届く高さ（図の人で、パドルの面の真ん中が約 6.8ft まで届く。届かない高さにすると、面が球に当たらない）
	overhead: { label: '頭より上', note: 'スマッシュの打点', ft: 6.7 },
	highArc: { label: '頭のかなり上', note: '下がって打つボレーで、キッチンへ落とす球の頂点', ft: 10 },
	sky: { label: 'かなり上', note: 'ロブの頂点', ft: 14 },
} as const;
export type HeightLevel = keyof typeof heightLevels;

/**
 * 長さを、ページに出すときの日本の単位（cm・m）にする。データと計算は ft のまま（コートの寸法がフィートで決まっているため）。
 * 1m 未満は 5cm 単位の「約 NNcm」、1m 以上は 0.1m 単位の「約 N.Nm」（書き手の指示: 日本人が読むので、長さは cm・m で出す）
 */
export const metric = (ft: number): string => {
	// 先に丸めてから単位を決める（97.5cm を「約100cm」にせず「約1.0m」にする）
	const cm = Math.round((ft * 30.48) / 5) * 5;
	if (ft === 0) return '0cm';
	return cm < 100 ? `約${cm}cm` : `約${(ft * 0.3048).toFixed(1)}m`;
};
/**
 * 打球の種類ごとの、打つ高さ（hit）と山の高さ（peak）の既定値。
 * 山が打つ高さ・受ける高さより低いときは、山を作らずにそのままつなぐ。
 * 受ける高さは、受けた人が次に打つ球の打点（次がなければ「腰上〜肩下」）。
 * range: 打つ高さが場面で大きく変わる打ち方の、高さの幅（「図の見方」の一覧に、hit の代わりに出す）。hit はその代表（図の既定値）で、
 * ドリルごとに shots の hit で変えられる
 */
type ShotHeight = { hit: HeightLevel; peak: HeightLevel; range?: string };
// トラップの打ち方（TrapShot）は、下の for で元の打ち方から埋める。書く所では TrapShot を除いた全部があるかを確かめ、使う所では全部ある型にする
export const shotHeights = {
	// 打点は動画（Richard・はるきコーチ）と記事から: サーブとリターンは太もも、ドライブは体の前の腰の高さ（2026-11-28 に確かめた）
	serve: { hit: 'thigh', peak: 'aboveTape' },
	return: { hit: 'thigh', peak: 'aboveTape' },
	drop: { hit: 'belowWaist', peak: 'aboveTape' },
	dink: { hit: 'knee', peak: 'dinkArc' },
	rollDink: { hit: 'knee', peak: 'dinkArc' },
	sliceDink: { hit: 'knee', peak: 'dinkArc' },
	shortHop: { hit: 'shin', peak: 'dinkArc' },
	// ショベル: 低い球の下に面を入れて取る（すねの高さ）。柔らかく長い弧で運ぶ
	shovelDink: { hit: 'shin', peak: 'dinkArc' },
	// リセット: 打つ高さは場面で変わる（腰の高さ〜足首、ワンバウンドさせてから打つこともある。書き手の指摘）。図の既定値は膝の高さ
	reset: { hit: 'knee', peak: 'dinkArc', range: '腰〜足首の高さ。ワンバウンドしてから打つこともある' },
	// ドライブ: Richard の「ドライブをマスター！」（3:38〜）では、低く弾んだ球を膝の高さで打っている
	drive: { hit: 'knee', peak: 'tape' },
	// ボレーディンク: ネットより下で面を作って当て、弧を描いてゆっくり落とす（ディンクやドロップをノーバウンドで受け流す）
	volleyDink: { hit: 'belowWaist', peak: 'dinkArc' },
	// ブロックボレー: 体の前に来た速い球を、振らずに面で止めて返す
	block: { hit: 'waistToShoulder', peak: 'waistToShoulder' },
	// ボレー（練習で続けるボレー）: 腰の高さで当て、わずかに弧を描いて（ネットの上で白帯の約30cm上）、相手の腰の高さへ返す
	// （書き手 2026-11-30:「若干弧を描くような感じ」）。山は真ん中（ストレートならネットの上）。受ける高さは次に打つボレーの打点（腰）
	volley: { hit: 'waist', peak: 'dinkArc' },
	// ロールボレー: 下から振り上げて回転をかけ、ネットを越えたあとに沈める（ドライブと同じ沈む軌道）
	// ロールボレーはフリック（白帯のちょい上）より低い球を打つ（書き手の指摘）。腰の下くらい
	roll: { hit: 'belowWaist', peak: 'tape' },
	// パンチボレー: ネットより上の球を、上から足元へ速く打ち込む
	punch: { hit: 'waistToShoulder', peak: 'waistToShoulder' },
	// ダブルバックハンド: 腰より上（腰〜胸）の球を、体の前で、ほぼ水平に相手へ強く打ち返す。腰より低い hit を書くと図を作るときに止まる
	// （components/Court.astro。低い球は両手のロールやリセットなど別の打ち方にする）
	doubleBackhand: { hit: 'waistToShoulder', peak: 'waistToShoulder' },
	// スピードアップ: 白帯のちょい下（約76cm）の球を、ひざを伸ばしながら前上へ打つ（書き手と決めた 2026-11-29。前は白帯のちょい上。
	// Richard の動画のように、沈んだ形で打つため）。山は白帯のちょい上で、ネットの白帯より NET_CLEAR_FT 上を通る（components/Court.astro）
	speedup: { hit: 'underTape', peak: 'overTape' },
	// フリック: 白帯より少し高い球を、手首と前腕で下から上へはじき、強い順回転をかけて打ち返す
	flick: { hit: 'overTape', peak: 'overTape' },
	smash: { hit: 'overhead', peak: 'overhead' },
	lob: { hit: 'belowWaist', peak: 'sky' },
	// 手で投げる球（書き手 2026-12-01）: 腰の高さで手から離れ、ネットの上を余裕を持って越える山なり（白帯から上）で、相手の腰の高さで受ける
	// （受ける高さは受けた人が次に打つ球の打点なので、キャッチボールでは投げる高さと同じ）
	toss: { hit: 'waist', peak: 'shoulder' },
	// 片手で投げ下ろす球（書き手の指摘 2026-12-01。dnk009: 肩ぐらいから投げ、ロールディンクと同じような軌道に）: 肩の高さで手から離れ、
	// 手の少し先で山（肩の少し上）になり、ネットを越えて下がって、相手の足元で弾む。ロールディンクと同じ柔らかく落とす弧（SOFT_ARC）で描く
	tossOver: { hit: 'shoulder', peak: 'aboveShoulder' },
} satisfies Record<Exclude<ShotType, 'move' | TrapShot>, ShotHeight> as Record<Exclude<ShotType, 'move'>, ShotHeight>;
/**
 * 手前で弾ませる手投げ（toss に bounce を書いた球）の山の高さを、手から弾む所までの距離で抑える（書き手の指摘 2026-12-02。drv002:
 * 横から見た図の手投げが、手から上へフィッと跳ね上がって見えた）。同じ側の近い人へ弾ませる手投げは、腰の高さから低い弧で前へ送る。
 * 山（shotHeights.toss の peak）は、手から離れる高さ + risePerFt × 手から弾む所までの距離（ft）まで。弾む所は受ける人の少し手前
 * （Court.astro の BOUNCE_BEFORE.toss）で、手から線の 35% より近くにはしない。弾まずにネットを越えて投げ合う手投げ（rst001・rst002・vly009）は、
 * もとの山（肩の少し下）のまま。データに peak を書いた手投げは、書いた高さのまま
 */
export const TOSS_ARC = { risePerFt: 0.1 } as const;
/**
 * 弾んだ球が上がる高さと、落ちてくる途中で受ける球（書き手の注文から決めた 2026-12-05。drv005: 手で高く浮かせた球が弾み、落ちてくるのを待って
 * ひざの高さで打つ。components/Court.astro の heightFn の afterBounce）。
 * keep: 弾んだ球が上がる高さの、1つ目の山の高さに対する割合（ピックルボールは約2m から落とすと約80cm 弾む）。
 * 弾んだ球は、1つ目の山から弾む所までの √keep 倍の道のりで上がりきる。受ける人がそれより遠く、弾んだ山が受ける高さより fallMinFt（約30cm）以上
 * 高いときだけ、弾んで上がって落ちてくる途中を受ける形に描く。ほかは今までどおり、弾んでから受ける高さまで上がる所で受ける
 * （ディンクなど低い山の球は、弾んでも受ける高さとほとんど変わらないので、山を描かない）
 */
export const BOUNCE_UP = { keep: 0.4, fallMinFt: 1 } as const;
/**
 * 柔らかく落とす弧（ディンクの仲間とリセット）: 打つ人の側で山になり、ネットの白帯より netClearFt 上を通って、ネットを越えたら下がっていく。
 * ネットの上の高さより、相手が打つところで低いことが大事（書き手の指摘、2026-11-28）。トラップしてから打つ打ち方も元の打ち方に従う。
 * 片手で投げ下ろす球（tossOver）も、攻めのロールディンクと同じ弧にする（書き手の指摘 2026-12-01。dnk009）。肩の高さで手から離れるので、
 * 山は手のすぐ先になり、ネットの上はロールディンクより少し高く通る
 */
export const SOFT_ARC = { types: ['dink', 'rollDink', 'sliceDink', 'shortHop', 'shovelDink', 'volleyDink', 'reset', 'tossOver'] as ShotType[], netClearFt: 0.65 } as const;
/**
 * キッチンライン付近同士で続けるボレーの弧（書き手の指摘 2026-12-02:「キッチンライン同士でボレーで続けることを目的としている練習は、
 * ちょっとだけ大きく」）。打つ人と受ける人がどちらもキッチン付近（nearKitchen。キッチンの中を含む）にいて、弾ませずに続ける
 * ボレー（types）は、山を打ち方の山（データに peak を書いた球はその山）より extraFt（約21cm）高くする（components/Court.astro の heightFn）。
 * データには書かない。トランやベースラインが絡むボレー、速めのボレーボレー（block で描く）、パンチ・ブロックなどの強い球は変えない
 */
export const KITCHEN_VOLLEY_ARC = { types: ['volley', 'volleyTrap'] as ShotType[], extraFt: 0.7 } as const;
/**
 * アウトの球の弧（2026-12-04。vly015〜vly017・lob009: アウトになる球を見極めて見送る練習）: types の球（トラップしてから打つ球は元の打ち方で見る。
 * baseShot）を、コートの外（ベースラインの後ろ・サイドラインの外。outOfCourt）の点に落とす球（miss でない）は、打った高さから上がり続け、
 * 線の riseTo の所で山になってから、コートの外へ落ちる（components/Court.astro の heightFn）。山は、データの peak があればその高さ、
 * なければ peak の既定値（肩の少し上）。ownPeak の打ち方（ロブ）は、その打ち方の山（shotHeights）が既定値。
 * 山が低くてネットの所で白帯より NET_CLEAR_FT 上を通らないときは、山を上げる（ほかの弧と同じ）。
 * 受ける側のキッチンラインやトランでは、まだ上がっている球に見える（打った人が近くて、肩や胸より上に上がり続ける球はアウトになりやすい。
 * 頭の上を越えて、まだ上がり続けるロブも同じ）。ドライブの沈む弧やロブの真ん中で山になる弧で描くと、受ける人の所で下がってきて、
 * コートに入る球に見えるため。データには書かない（peak を書けば山の高さだけ変わる）
 */
export const OUT_BALL = {
	types: ['drive', 'speedup', 'punch', 'flick', 'roll', 'block', 'doubleBackhand', 'lob'] as ShotType[],
	riseTo: 0.75,
	peak: 'aboveShoulder' as HeightLevel,
	ownPeak: ['lob'] as ShotType[],
} as const;
/** コートの外（ベースラインの後ろ・サイドラインの外）の点か */
export const outOfCourt = ([x, y]: readonly [number, number]): boolean => x < 0 || x > COURT.width || y < 0 || y > COURT.length;
/**
 * 球を見送る動き（打球の letGo。2026-12-04。vly015〜vly017・lob009）: 見送る人の体の丸とパドルが、実際に描く球の通り道
 * （打った人のパドルの面から出る上から見た線。components/Court.astro の lineOf）に近ければ、球から離れる向きへ体をずらして通し、
 * すぐ元の所へ戻る（components/Court.astro の letGoMovesOf が、経由点 via のある動きを足す）。
 * 近いかどうか: 球の通り道と、体の丸の縁・パドルの線（太さの半分 paddleHalfFt）の間に、球の半径（上から見た図の大きさ。TOP_BALL_R）と
 * marginFt のすき間がとれるか。とれなければ、体とパドルが通り道の片側にすき間をとって収まる所まで、通り道に直角にずらす。
 * 左右どちらにずらすかは、ずらす幅が小さいほう（体の真ん中を通るときは、パドルのある利き手の側になる。差が sameFt より小さければ利き手の側）。
 * ずらす幅が minFt より小さければ（小さくずらすと、跳ねたように見える）動かない。球がいちばん近くを通るときの高さが overhead（頭より上）
 * 以上なら（ロブ）、頭の上を通るので動かない。
 * 体をずらした所に着くのは、球が体の横を通る瞬間（手の始まりから、court-anim.ts の手の長さ = 球と人の動きの data-ms + data-delay の
 * いちばん長い時間で数える）。行きと帰りを同じ長さにし、打った瞬間より前に動き出さず、手が終わるまでに戻り終える。
 * 片道が halfMinMs より短くなるときは（跳んで見える）、動かない
 */
export const LET_GO = { marginFt: 0.2, paddleHalfFt: 0.225, minFt: 0.4, sameFt: 0.05, overhead: 'overhead' as HeightLevel, halfMinMs: 120 } as const;
export const LET_GO_LABEL = '見送る';
// トラップしてから打つ打ち方は、元の打ち方と同じ高さ
for (const [t, b] of Object.entries(TRAP_BASE) as [TrapShot, Exclude<ShotType, 'move' | TrapShot>][]) (shotHeights as Record<string, unknown>)[t] = { ...shotHeights[b], range: undefined };
/** 次に打つ球がないときの、受ける高さ */
export const defaultReceiveHeight: HeightLevel = 'waistToShoulder';

/**
 * 打球の種類ごとの、打つ動き（パドルの振り）。ピックルボールのコーチの記事・動画の説明から決めた（2026-11-27 に調べた）。
 * back: 振りかぶった所、follow: 振り抜いた所。どちらも、打つ所（パドルの面の真ん中）からのずれ [上へ ft, 前へ ft]（前は打球の進む側）。
 * bh: バックハンドで打つときの形（フォアとバックで形が大きく違う打ち方だけ。人の paddle が bh のときに使う）。
 * setup: 振りかぶった形（back）をそのまま構えにする（ほかの球と同じ構えから打つ打ち方。スピードアップはディンクの構え）。
 *   球を待つ間はずっとその形で、打ったあとも元の構え（back）に戻る。
 * via: 振りかぶりから打つ所までの途中の点 [上へ ft, 前へ ft, パドルの回り 度]（なくてもよい）。いったん下がってから上がる振り（サーブ）などの形を決める。
 * turn: 振りかぶった所と振り抜いた所での、パドルの向きの回り方 [度, 度]（打つときの向きから。+ はヘッドが前から上へ回る向き）。
 * 例: ドライブは振りかぶりでヘッドが後ろへ倒れ（-75°。体の後ろでパドルが後ろを向く）、振り抜きで上へ回る（+70°）。スマッシュは頭の後ろへ倒れ（+110°）、前下へ振り下ろす（-135°）
 * 相手の球が飛んでくる間に back へ振りかぶり、打つ手で back → 打つ所 → follow と振り、元の構えへ戻る。
 * 上から見た図では前へのずれだけ、横から見た図では上下と前の両方で動かす。「図の見方」の一覧にも note を出す
 *
 * 調べたことの要点: 柔らかい球（ディンク・ドロップ・リセット・ブロック）は手首を固めて肩から振り、振り抜きは
 * ブロック・リセット（ほぼなし）＜ディンク（短い）＜ドロップ（肩の高さまで）。ドライブ・サーブ・リターンは下から上へ大きく。
 * パンチボレーとスピードアップは前へまっすぐ短く。ロールボレーとロブは下から上へこすり上げる。上から下へ振るのはスマッシュだけ
 */
/** フォアかバックかで、打つ動きの形を選ぶ */
/** 腰の高さ（ft、約 90cm）。打つ高さがこれより上か下かで形が変わる打ち方がある（shotSwing の high。リセット） */
export const WAIST_FT = 2.95;
/**
 * 面で受けるボレー（パンチボレー・ブロックボレー。フォアもバックも）のパドルの傾き（度。書き手の指摘 2026-11-30）: ヘッドは手首から
 * 真上（横から見た絵の面の中）に立てず、見ている人のほうの軸（奥行き。右利きのフォアなら体の右、バックなら左）へ傾ける。
 * 面はネットへ向けたまま、面に垂直な軸のまわりに回す形なので、面の向き（横から見ると、縁の線に垂直な向き）は変わらない。
 * 真上と真横（体の前を横切るパドル）のちょうど間の 45°（正面から見て10時半・1時半）。横から見たパドルの長さは cos 45° ≒ 71% になる。
 * 30° では 87% で、傾けたことが横から見て分かりにくい。60° より寝かせると、パドルが体の前を横切る形（腰の高さのリセット）に近くなる。
 * 横から見た図は、パドルの軸（グリップの端から面の先まで）をこの割合に縮めて描き、面の真ん中（手から 9 インチの縮めた所）を球に置く
 * （面の幅は描かない。フリックの図と同じ描き方。書き手の指摘 2026-11-28）。lib/side-figure.ts の STANCE_BY_SHOT の tilt
 */
export const VOLLEY_TILT = 45;
/**
 * 腰より上のボレーディンク（keyPoses の volleyDink:high）のパドルの傾き（度）: 面で受けるボレー（VOLLEY_TILT）より寝かせて、
 * ヘッドを体の横へ倒す（腰の高さのリセットの RESET_TILT と同じ 60°）。腰の高さの球を、手を腰の前に置いてパドルを立てて取ると、
 * 横から見た手首の角度が大きくなる（前腕はほぼ水平、パドルはほぼ真上）。45° では、ホームポジションとのあいだの形で
 * パドルが長く見えるこまがあり、/dev/joints/ で手首（掌屈 78〜84°）が外れた。60° にすると横から見た長さが 50% になり、外れない
 */
export const VOLLEY_DINK_HIGH_TILT = 60;
/**
 * 腰の高さのリセットのパドルの傾き（度）: パドルを体の前でほぼ水平に持ち、ヘッドは手首より少し上（shotSwing.reset.high の説明）なので、
 * ボレーより寝かせて真上から 60°（ヘッドは水平より 30° 上）。横から見たパドルの長さは 50%。
 * 前は真横（90°。面の幅だけの短い線）で描いていたが、手の上に短い線が立ち、パドルを立てているように見えた（書き手の指摘 2026-11-30）
 */
export const RESET_TILT = 60;
/** 打ち方と打つ高さから、決めのポーズを選ぶ（腰より上で「打ち方:high」があればそれ） */
export const keyPoseOf = (t0: string, hitH?: number) => {
	const t = baseShot(t0);
	return (hitH !== undefined && hitH > WAIST_FT ? keyPoses[`${t}:high` as KeyPoseName] : undefined) ?? keyPoses[t as KeyPoseName];
};
/**
 * バックハンドでも、腰より下の球を決めのポーズで描く打ち方: 後ろへ大きく引いて、体の横で下から前へ振るストローク（ドライブ）。
 * 横から見た図はコートの前後と高さだけを描き、左右は描かないので、フォアとバックの違い（体のどちら側で振るか）は見えず、
 * 後ろへ引いて体の前で打ち、前へ振り抜く形は同じになる。決めのポーズがないと手の位置の振り（shotSwing.drive）で動かすが、
 * その振りはパドルの回りが打つ所で逆向きになり（上を向いた振りかぶりから前下へ回り、振り抜きでまた上へ）、振り始めで手が1こまに約1.7ft 跳び、
 * 打つ瞬間の面の向きが球の飛ぶ向きと 29° ずれていた（2026-11-30。drv001 の自由の4手目とバック。ドライブをバックで打つ初めての図）。
 * ほかの打ち方のバックは、腰より上の球だけ決めのポーズで描く（腰より下のバックは体の前で面を作る形がフォアと違うため）
 */
export const KEYPOSE_BOTH_HANDS: ReadonlySet<string> = new Set(['drive']);
/** 打ち方・構え（fh / bh）・打つ高さから、横から見た人を描く決めのポーズを選ぶ。なければ手の位置の振りで動かす（CourtFrame.astro・lib/side-render.ts で同じ決まりを使う） */
export const keyPoseFor = (t: string, hand?: string, hitH?: number) =>
	hand !== 'bh' || (hitH ?? 0) > WAIST_FT || KEYPOSE_BOTH_HANDS.has(baseShot(t)) ? keyPoseOf(t, hitH) : undefined;
export const swingOf = (t: Exclude<ShotType, 'move'>, hand?: string, hitH?: number): SwingForm => {
	const sw = shotSwing[baseShot(t) as Exclude<ShotType, 'move'>] as SwingForm & { bh?: SwingForm; high?: SwingForm };
	const form = hitH !== undefined && hitH > WAIST_FT && sw.high ? sw.high : hand === 'bh' && sw.bh ? sw.bh : sw;
	// トラップしてから打つ打ち方は、振りは元の打ち方のまま、説明だけトラップのもの
	return t in TRAP_BASE ? { ...form, note: shotSwing[t].note } : form;
};
/** 打つ動きの形（shotSwing の1つ分。bh はバックハンドで打つときの形） */
export interface SwingForm {
	back: [number, number];
	follow: [number, number];
	turn: [number, number];
	via?: [number, number, number][];
	setup?: boolean;
	/** 打ったあと、振り終わりの形のまま止めて、手を戻さない（フリック。書き手の指摘 2026-11-28: フリスビーを投げた形から手を戻さない） */
	hold?: boolean;
	/** 3次元で動かす振り（フリック。lib/swing-path.ts の flickLines）: 横から見たパドルの先の、始めと終わりの向き（度。前が 0、上が 90）。turn は半円の中の位置 */
	lateral?: [number, number] | [number, number, number];
	/**
	 * 3次元で動かす振りで、パドルが手より手前（見ている人の側）にあり、グリップが見える間（半円の中の位置 0〜1 の範囲）。
	 * この間は手の上にパドルを描く。ほかの間は手の下（グリップが手に隠れる）。フォアは始めも終わりも見えない、バックは始めだけ見える（書き手の説明 2026-11-28）
	 */
	gripFront?: [number, number];
	/**
	 * 3次元で動かす振りで、ひじの曲げ方を変える: 半円の始め（0）と終わり（1）での、ひじの曲がる向きと量（1 は打つ瞬間の形の向きのまま、
	 * -1 は逆の向きにいっぱい、0 は腕をまっすぐ）。途中はそのあいだ。バックのフリックは、振り始めはひじを落とし、振り終わりは逆の「へ」の字（書き手の指摘 2026-11-28）
	 */
	elbowBend?: [number, number];
	/** 関節を軸に回す振り: 腕とパドルを1つのかたまりとして肩かひじのまわりに turn の角度だけ回す（back と follow は使わない） */
	pivot?: 'shoulder' | 'elbow';
	/** pivot の振りで、腕を回す角度（なければ turn と同じ）。パドルはそのうえで turn まで、振りに合わせて少しずつ回る */
	pivotTurn?: [number, number];
	/** 手をまっすぐ押し出す（肩を中心にした弧で動かさない）。パンチボレー・ブロックボレー */
	straight?: boolean;
	note: string;
}
type ShotSwing = { back: [number, number]; follow: [number, number]; turn: [number, number]; via?: [number, number, number][]; setup?: boolean; hold?: boolean; lateral?: [number, number] | [number, number, number]; gripFront?: [number, number]; elbowBend?: [number, number]; pivot?: 'shoulder' | 'elbow'; pivotTurn?: [number, number]; straight?: boolean; note: string; bh?: SwingForm; high?: SwingForm };
// トラップの打ち方（TrapShot）は、下の for で元の打ち方から埋める（shotHeights と同じ）
export const shotSwing = {
	dink: { back: [-0.1, -0.6], follow: [0.5, 0.7], turn: [-10, 25], note: '少しだけ後ろに引き、肩から振り子のように前へ。振り抜きは短く、腰の高さで目標を指す' },
	// ロールディンク: ヘッドを下げた所から、球の後ろを下から上へこすり上げて順回転をかける。ディンクより速く、鋭いクロスを狙える
	rollDink: { back: [-0.25, -0.5], follow: [0.6, 0.55], turn: [-15, 30], note: 'ヘッドを下げた所から、球の後ろを下から上へこすり上げて順回転をかける。振り抜きは短く、目標の方向へ' },
	// スライスディンク: 面を少し上へ開いたまま（垂直から約30°）、手首を固めて、体の前で短く前へ運ぶ。回転は面の角度でかかる。
	// 上から下へ切る振りはテニスのスライスで、ピックルボールではしない（書き手の指摘。コーチの記事も「チョップしない、コンパクトに前へ」）
	sliceDink: { back: [0, -0.45], follow: [0.1, 0.6], turn: [0, 0], straight: true, note: '面を少し上へ開いたまま、手首を固めて、体の前で短く前へ運ぶ。回転は面の角度でかかる。上から下へは切らない' },
	// ショートホップ（Richard「Master the Short Hop in Pickleball」8qz235sZn5w の 1:10 バックハンド・6:17 フォアハンドのコマ）:
	// 弾んだ直後の低い球を、足を広げてひざを深く曲げ、上体を前へ倒して取る。手首は打つ前に固め、パドルの先は前下へ向けたまま、
	// 面を狙う方向へ向けて、体の前でほとんど引かずに短く運ぶ。打つ瞬間に面を合わせにいかない（面が立つ・開くと浮く）
	// ショベル（Pickleball Union「How to Hit the Forehand Shovel Drop」）: 手首をいっぱいまで後ろへ折って面を大きく上へ開き、
	// その角度を打ち終わりまで変えない。ひざを曲げて低くなり、体の横か少し後ろの球の下に面を入れ、肩から小さく振って運ぶ。大きくすくい上げない
	shovelDink: { back: [-0.15, -0.3], follow: [0.1, 0.55], turn: [0, 0], straight: true, note: '面を大きく上へ開いて手首を固め、体の横か少し後ろの低い球の下に面を入れ、肩から小さく振ってすくうように運ぶ。大きくすくい上げない' },
	shortHop: { back: [0, -0.3], follow: [0.12, 0.45], turn: [0, 0], straight: true, note: '弾んだ直後の低い球を、ひざを深く曲げて体の前で取る。手首を固め、面を狙う方向へ向けたまま、ほとんど引かずに短く運ぶ' },
	// ドロップ・ロブ: 引いた所はディンクと同じ形（腰を落とし、ヘッドを下げる。書き手の指摘）。ディンクより高い所で打つぶん、
	// 打つ所のパドルはディンクより約 20° 起きているので、引く所ではそのぶん多く回してヘッドを下げる（ディンク -10° → -30°）。
	// ドロップはさらに、引いた所でパドルを地面と垂直（ヘッドが真下）にする（書き手の指摘。打つ所の向き 約 -46° から -45° 回す）
	drop: {
		back: [-0.15, -0.9], follow: [2.6, 1.7], turn: [-45, 70], note: 'ディンクと同じ構え（腰を落とし、ヘッドを下げる）から低く小さく引き、下から上へ運ぶ。打ったあとも止めずに、目標へ向けて肩の高さまで長く振り抜く',
	},
	// リセット: バックハンドで取ることが多い。打つ高さが腰（約90cm）より上か下かで形が変わる（書き手の指示）。
	// 腰より下: ヘッドを手首より下げ、面を少し上へ向けて球の少し下に入れる。腰より上: ブロックボレーのように、パドルを上へ斜めに
	// 持ち（ヘッドが手首より上）、面で当てて勢いを殺す
	reset: {
		back: [0, -0.15],
		follow: [0.1, 0.25],
		turn: [-5, 10],
		note: '腰より下の球。バックハンドで取ることが多い。ほとんど引かず、ヘッドを手首より下げ、面を少し上へ向けて球の少し下に入れて勢いを殺す。振り抜きはほぼなし',
		high: { back: [0, -0.05], follow: [-0.03, 0.25], turn: [0, 0], straight: true, note: '腰の高さくらいの球。バックハンドで低く構え、パドルを体の前でほぼ水平に持ち、面を上へ開く（ヘッドは手首より少し上）。面の向きを変えずに、前へ押し出さず肩から持ち上げるように当て、胸の高さで止める' },
	},
	// ドライブ（はるきコーチの動画「ドライブを打つコツ3つ」: パドルのヘッドを下げて押し出す、後ろから前へ体重移動、早いタイミングで打つ）
	// ドライブの動きは決めのポーズ（keyPoses.drive）で動かす。ここは決めのポーズを使えないとき（バックハンドなど）の手の位置の振りと、
	// 「図の見方」の説明の文。振り抜きは上へ上げず前に残す（書き手のドライブ）
	drive: {
		back: [2.8, -1.2],
		via: [[0.6, -1.2, 60]],
		follow: [2.7, 0.8],
		turn: [150, 140],
		note: 'パドルを腰の後ろへ引き、低い球を体の前でヘッドを下げたまま下から前へ打つ。振り抜きは上へ上げず、腕を目標へ伸ばして前に残す',
	},
	// 腰より上のボレーディンク（high）: ネットのすぐそば（netSide）に立つ人が、ネットを越えてすぐの球を取るときの形。打つ高さは図に
	// hit で書く（dnk012）。形は決めのポーズ（keyPoses の volleyDink:high）で動かす。ここは「図の見方」のカードの説明の文
	volleyDink: {
		back: [0, -0.15],
		follow: [0.15, 0.3],
		turn: [0, 5],
		note: 'ふつうのディンクの振り終わりの形（腕を前下へ伸ばし、ヘッドを下げる）で構え、そこからほんの少しだけ前へ動かして当てる',
		high: { back: [0, -0.1], follow: [0.05, 0.25], turn: [0, 0], straight: true, note: '腰より上の球（ネットのすぐそばで、ネットを越えたばかりの球を取るとき）。パドルを立て、ヘッドを体の横へ傾けて、面をネットへ向ける。面の向きを変えずに、前へほんの少しだけ押し出して当てる' },
	},
	// ボレー（練習で続けるボレー）: ブロックボレーと同じく大きく引かず、体の前で面を作って当てるが、止めずに前へ少し運んで、
	// 相手の打ちやすい高さへ返す（ブロックの振り抜き 0.25ft より長く、パンチの 0.9ft より短い）。パドルの向きは高さの規則で決め、
	// 面を球の飛ぶ向き（前上 約10°）へ向ける（lib/side-figure.ts の STANCE_BY_SHOT）。バックハンドで打つのを基本にはしない（BACKHAND_SHOTS に入れない）:
	// 練習ではフォアもバックも同じだけ打つので、バックで描く人には paddle: bh を書く
	volley: {
		back: [0, -0.1],
		follow: [0.05, 0.5],
		turn: [0, 0],
		straight: true,
		note: '大きく引かず、体の前で面を作って当て、相手のほうへ少し運ぶ。強く打たず、相手が打ちやすい高さへ、少し弧を描いて返す（練習で続けるためのボレー）',
		bh: { back: [0, -0.1], follow: [0.05, 0.45], turn: [0, 0], straight: true, note: '体の正面、胸の前でパドルを立て、ひじを体の前へ出して構える。大きく引かず、面を作って当て、相手のほうへ少し運んで、少し弧を描いて返す' },
	},
	// ブロックボレーもバックハンドで打つのが基本（BACKHAND_SHOTS。書き手 2026-11-30）。bh がその形で、フォアは paddle: fh と書いた人だけ
	block: {
		back: [0, 0],
		follow: [-0.05, 0.25],
		turn: [0, 0],
		straight: true,
		note: '振らずに面で止める（前へ数cm だけ）',
		bh: { back: [0, 0], follow: [-0.05, 0.25], turn: [0, 0], straight: true, note: '体の正面、胸の前でヘッドを上げ、体の横へ傾けて構え、ひじを体の前へ出す。振らずに面で止める（前へ数cm だけ）' },
	},
	// ロールボレーは肩を軸に、フリックはひじを軸に振る（動画「フリックは肘起点、ロールは肩起点」）。はるきコーチのロールボレーの動画:
	// 「前ならえをして手のひらを相手に向ける」「ヘッドを下げてパドルをセットする」「インパクト後にヘッドを上げてフィニッシュ」、
	// よくない例は「パドルを後ろに引いてしまう」「パドルが低いところで終わってしまう」。腕とパドルは1つのかたまりのまま肩で回し、
	// 手首は返さない（書き手の指摘）。ヘッドを下げた形で球を待つ（setup）
	roll: {
		back: [0, 0],
		follow: [0, 0],
		// 腕は肩で 45° 振り上げ（前ならえの腕が前上まで）、パドルは振りに合わせて少しずつ回り、真下から前まで上がる
		// （インパクト後にヘッドを上げてフィニッシュ）。前腕ごとワイパーのように回る分で、手首で急に返すのではない
		// 構えはスピードアップに近く、パドルを低く下げてヘッドを真下へ（書き手の指摘）。腕を肩から下げた所から振り上げる
		// 構えのパドルはちょうど垂直（打つ所の -60° から 30° 戻して -90°。書き手の指摘: 垂直を通り越している）。
		// 打つ瞬間は、前へ回し始めたヘッドが前下 60° にあり、面は前上 30°（球の飛ぶ向きとそろえる。lib/side-figure.ts の STANCE_BY_SHOT.roll）。
		// 振り抜きは前まで（0°。前は打つ所 -95° から +95°）
		turn: [-30, 60],
		pivotTurn: [-30, 45],
		pivot: 'shoulder',
		setup: true,
		note: '腰を大きく落とし、前ならえのように腕を前へ伸ばして、手のひら（面）を相手に向ける。ヘッドを真下まで下げて面をネットへ向け、後ろには引かない。手首は返さずに肩を軸に腕ごと振り上げ、ヘッドを前へ回しながら球の後ろを下から上へこする。球の下はすくわない。ヘッドを前まで上げて終える',
		bh: {
			back: [0, 0],
			follow: [0, 0],
			turn: [-30, 60],
			pivotTurn: [-30, 45],
			pivot: 'shoulder',
			setup: true,
			note: '腰を落とし、腕を体の前へ伸ばして手首を固める。ヘッドを真下まで下げて面をネットへ向ける。手首は返さずに肩を軸に腕ごとひざから肩の高さへ持ち上げ、ヘッドを前へ回しながら球の後ろを下から上へこする。球の下はすくわない',
		},
	},
	// パンチ・ブロック: こぶしは前へ、少し下へ、まっすぐ押し出す（書き手の指摘: 上へ押し出しているように見える）
	// パンチボレーはバックハンドで打つのが基本（BACKHAND_SHOTS。書き手の指摘 2026-11-30）。bh がその形で、フォアは paddle: fh と書いた人だけ
	punch: {
		back: [0, -0.1],
		follow: [-0.35, 0.9],
		turn: [0, -5],
		straight: true,
		note: '胸の前から、前へ（少し下へ）まっすぐ短く押し出す（30〜45cm）',
		bh: { back: [0.05, -0.15], follow: [-0.3, 0.8], turn: [0, -5], straight: true, note: '体の正面、胸の前でヘッドを上げ、体の横へ傾けて構え、ひじを体の前へ出す。手首を固めたまま、前腕を伸ばして前へ（少し下へ）まっすぐ短く押し出す' },
	},
	// ダブルバックハンド（書き手 2026-12-01）: 動きは決めのポーズ（keyPoses.doubleBackhand）で動かす。ここは「図の見方」の説明の文と、
	// 決めのポーズを使えないとき（腰より低い球。図を作るときに止めるので、ふつうは使わない）の手の位置の振り。
	// 調べたこと: 左手は右手のすぐ上に添える（Zane Navratil、pickleball.com）。手は体の近く（へそのあたり）で構え、引きは小さく、
	// 体の前で面をネットへ向けて当て、球を包み込まずに押し出す（Parris Todd の両手のカウンター、pickleball.com）。力は腕でなく上体の回転から出し、
	// 振り終わりは体が正面を向く（The Dink「Two-Handed Backhand Volley: 6 Keys From a Pro」）。肩の高さの球は、体の前を後ろから前へ振り抜き、
	// 両手はパドルから離さない（Walker Sisters、The Dink）
	doubleBackhand: {
		back: [0.1, -0.7],
		follow: [0.6, 0.6],
		turn: [15, -10],
		straight: true,
		note: '両手でパドルを持ち（左手は右手のすぐ上）、へその前で構える。上体を左へ小さくひねって短く引き、前足の前で、面をネットへ向けて当てる。腕で大きく振らず、上体を正面へ戻す勢いで前へ押し出し、肩の高さで止める',
	},
	// スピードアップ（フォア）は決めのポーズ（keyPoses.speedup）で動かす。ここは決めのポーズを使えないとき（バックハンド）の手の位置の振りと、
	// 上から見た図の前後の動き。turn: 打つ瞬間（先は前下 75°）から回す角度。構えはヘッドを真下近く（-85°）、振り抜きは前上（40°）
	speedup: { back: [-1.5, -0.3], follow: [0.7, 0.8], turn: [-10, 115], setup: true, note: 'ディンクと同じ構えから、パドルの先を真下へ落とし（大きく引かない）、ひざを伸ばしながら前上へ短く鋭く。振り抜きは顔の高さで、パドルの先は前上' },
	// フリックはひじから先（前腕と手首）で振る（動画「フリックは肘起点、ロールは肩起点」「フリック向きの高さは胸の下から太もも」）。
	// ヘッドは手首を折って下げて待ち（setup。書き手の指摘）、打つときに前腕を振り出しながら手首を戻す。
	// バックはフリスビーを投げるように前へ振り出し、パドルを上へ立てずに面を目標へ向けて止める（書き手の指摘）
	flick: {
		// フォア（2026-11-28 に作り直した。書き手の説明と Richard の動画 nYQxmcDYgEg の 1:14〜1:16 のコマ）:
		// 実際の動き: ヘッドを下げて待ち、手首を軸に、体の横（見ている向き）の側を通る半円を描くようにパドルを上げる。手は少しだけ前へ押し出す。
		// 横から見た図では（前が3時）、パドルの先がほぼ6時から1時の向きへ動いて見え、打つ瞬間は体の横を向くので面の幅だけが見える。
		// 3次元で動かして横から見た形にする（lateral。lib/swing-path.ts の flickLines）。turn の -100〜100 が半円の始めから終わり
		// 構えは低い所から（書き手の指摘「最初はもうちょい低いとこからスタートする」）。Richard の動画のコマでは、構えの手は
		// 股の高さで、パドルの先はひざの近くまで下がる。振り終わりの手はおへその高さ。手は約 0.6ft 下から上がる
		back: [-1.75, -0.7],
		follow: [-0.35, 1],
		turn: [-100, 100],
		// 2026-11-28: 値は書き手が調整画面（/dev/stroke/）で決めた
		lateral: [-115, 55, 0.3],
		elbowBend: [0.05, 0.75],
		gripFront: [0, 0],
		setup: true,
		hold: true,
		// 説明の文は実際の動き（手首を軸に半円）を書く。6時から1時は、横から見た図での見え方（書き手の指摘: 実際の動きと混ぜない）
		note: 'パドルのヘッドを下げて体の前で待つ。手首を軸に、半円を描くようにパドルを上げ、手は少しだけ前へ押し出す。振り終わりの形で止め、手を戻さない（横から見ると、パドルの先がほぼ6時から1時の向きへ動いて見える）',
		// バック: ヘッドは手首で下げる（前腕は動かさず、手首を折ってパドルを下へ向ける。ひじを曲げて下げるのではない。書き手の指摘）。
		// 打つときは、前腕を前へ振り出しながら手首を戻し、面を目標へ向けて止める
		// 2026-11-28: 値は書き手が調整画面（/dev/stroke/）で決めた
		bh: {
			// バックもフォアと同じ要領で3次元で動かす（書き手の指示 2026-11-28）: 構えは体の前（利き手と反対の側）の低い所で、ひじを上げ、
			// パドルの先はほぼ真下。手首を軸に、体の横（利き手と反対の側）を通る半円を描いてパドルを上げ、腕を目標へ伸ばす（フリスビー）。
			// Richard の動画 nYQxmcDYgEg の 7:29 ごろのコマでも、構えの手は腰の前、パドルの先はひざの近くまで下がる。
			// 振り終わりはフリスビーの投げ終わり: 腕を前へ伸ばし切り、パドルは前腕の延長（パドルを上へ立てない。書き手の指摘）。横から見て2時
			// 振り始めの手は低く（書き手の指摘「手首をさらに下に」。前は -0.4）
			// 手を体へ少し寄せる（-0.4ft）。手を下げたうえで、ひじの「へ」の字を大きく曲げるため（遠いと腕が伸びて曲がらない）
			back: [-1.45, -0.7],
			// 振り始めはひじが手首より上、振り終わりは手首を返すので、手首がひじより少し上（書き手の指摘と、同じ動画の 7:31 ごろのコマ）。
			// 手を肩より上まで上げ、前へは伸ばしすぎない（伸ばしきると、ひじが手首より上のまま終わる）
			follow: [0.15, 1.75],
			turn: [-100, 100],
			// 横から見て、振り始めは7時と8時のあいだ（-135°）、振り終わりは2時（30°。書き手の指示 2026-11-28）。
			// 3つ目は、見ている向き（y）へのふくらみ。バックは横から見た面（x-z）でほぼ半円を描かないので、大きくする（書き手の指摘。
			// x は人の向く向き、y は見ている向き、z は上。前は「人の目線」を見ている人の向きと取り違え、逆に小さくしていた）
			lateral: [-145, 35, 4.6],
			// 構えから打つ瞬間までは、パドルが手より手前でグリップが見える。手首を返したあと（振り終わり）は見えない
			gripFront: [0, 0.35],
			// 振り始めはひじを落とし、「へ」の字の曲がりは大きめ（0.8。前は 0.5）、振り終わりは逆の「へ」の字（ひじが下）
			// 振り始めのひじはもう少し下（書き手の指摘）: 曲げを 0.75 にしてひじを下げ、手も少し下げる
			elbowBend: [1.5, -0.1],
			setup: true,
			hold: true,
			note: 'ひじを手首より高く上げてネットへ向け、手首を折ってヘッドを下げ、体の前の低い所で待つ。フリスビーを投げるように、手首を軸に半円を描いてパドルを上げながら、ひじを伸ばして腕を目標へまっすぐ振り出す。振り終わりはパドルが腕と一直線（横から見ると、パドルの先が7時と8時のあいだから2時の向きへ動いて見える）',
		},
	},
	lob: { back: [-0.2, -0.6], follow: [2.4, 0.8], turn: [-30, 70], note: 'ディンクと同じ構え（腰を落とし、ヘッドを下げる）から、球の下に入れて上へすくい上げる。振り抜きは頭の高さまで' },
	smash: { back: [0.4, -1.9], follow: [-3.6, 1.2], turn: [110, -135], note: '頭の後ろに振りかぶり（トロフィーの形）、前下へ振り下ろす。振り抜きは反対の腰まで' },
	serve: { back: [0.6, -1.8], via: [[-0.4, -0.6, -20]], follow: [2.6, 1.8], turn: [-60, 80], note: '腰の前で構え、パドルを腰の横の後ろ下へ引く。肩から振り子のように振り、体の前の低い所（腰より下）でヘッドを手首より下にして当て、下から前上へ振り抜く' },
	// リターン（はるきコーチの動画「リターンの打ち方 3STEP」: 助走をつけて後ろから前に動きながら打つ、テイクバックは最小限、
	// フォロースルーを前に大きく。よくない例は「テイクバックが大きい」）
	return: { back: [-0.3, -0.8], follow: [1.4, 2.0], turn: [-30, 60], note: 'テイクバックは腰の横まで小さく、後ろから前へ動きながら、体の前の太ももの高さで打つ。フォロースルーは前へ大きく、腕を目標へ伸ばす' },
	// 手で投げる（素手。動きは決めのポーズ keyPoses.toss で動かす。ここは「図の見方」の説明の文と、決めのポーズが使えないときの手の位置の振り）
	toss: { back: [-1.2, -0.3], follow: [1.3, 0.6], turn: [0, 0], straight: true, note: '両手を水をすくう形にして球を乗せる。ひざを曲げて腰を落とした所から、ひざを伸ばしながら両手で下から前上へふわっと送り出す。腕では振らない' },
	// 片手で投げ下ろす（素手。動きは決めのポーズ keyPoses.tossOver で動かす）
	tossOver: { back: [1.0, -0.8], follow: [-2.2, 1.0], turn: [0, 0], straight: true, note: '右手に球を持ち、肩の上へ振りかぶる。ひじから前へ出し、肩の高さで手から離して、攻めのロールディンクのような弧で相手の足元へ勢いよく投げる' },
} satisfies Record<Exclude<ShotType, 'move' | TrapShot>, ShotSwing> as Record<Exclude<ShotType, 'move'>, ShotSwing>;
// トラップしてから打つ打ち方は、元の打ち方と同じ振り（説明だけ変える）
for (const [t, b] of Object.entries(TRAP_BASE) as [TrapShot, Exclude<ShotType, 'move' | TrapShot>][]) {
	const note = {
		dinkTrap: '来た球をパドルで受けて勢いを殺し、ポンと少し上げて足元でワンバウンドさせる。弾んだ球をディンクで返す',
		sliceDinkTrap: '来た球をパドルで受けて勢いを殺し、ポンと少し上げて足元でワンバウンドさせる。弾んだ球をスライスディンクで返す',
		resetTrap: '来た球をパドルで受けて勢いを殺し、ポンと少し上げる。弾ませずに、落ちてきた球をリセットで低く返す',
		volleyTrap: '来た球をパドルで受けて勢いを殺し、ポンと少し上げる。弾ませずに、落ちてきた球をボレーディンクで返す',
		driveTrap: '弾んできた球を、ストロークの構えのままパドルで受けてポンと上げ、足元でもう一度弾ませる。弾んだ球を、ヘッドを下げたまま前へ押し出すストロークで、少し弧を描いてゆっくり返す',
	}[t];
	(shotSwing as Record<string, unknown>)[t] = { ...shotSwing[b], high: undefined, bh: undefined, note };
}

/**
 * 決めのポーズ（書き手と決めた進め方「案A」）: 打ち方ごとに、お手本の動画のコマ（構え・引き切り・打つ瞬間・振り抜き）を見て、
 * 関節の角度で決める。角度の意味は lib/side-figure.ts の PoseAngles。動画のコマと並べて確かめるページは /dev/pose/（手元だけ）。
 * アニメーションは、4つのポーズのあいだを動かす（court-anim.ts の poseRig、lib/side-render.ts の mixPose・fitPoses）
 */
/** 決めのポーズの名前: 打ち方、または「打ち方:high」（打つ高さが腰より上のときの形） */
export type KeyPoseName = Exclude<ShotType, 'move'> | `${Exclude<ShotType, 'move'>}:high`;
type KeyPoseAngles = { knee: number; lean: number; shoulder: number; elbow: number; paddle: number; across?: number; tilt?: number };
/**
 * catch: 受ける形（手で投げる球だけ。書き手 2026-12-01）。球を待つ人は、相手の球が飛んでくる間に構え（ready）からこの形へ移り、
 * 来た球を両手で受ける。投げる手の初めに、この形から引き切り（back。ひざを深く曲げて腰を落とした形）へ、球を手に乗せたまま下がって
 * 勢いを吸収し、そこから投げる（court-anim.ts の運ぶ球 data-carry）。手のひらは打つ瞬間と同じ所（球を受ける所）に来るよう、
 * 肩とひじの角度をコードが合わせる（lib/side-render.ts の fitPoses）
 */
export const keyPoses: Partial<Record<KeyPoseName, { source: string; poses: Record<'ready' | 'back' | 'contact' | 'finish', KeyPoseAngles> & { catch?: KeyPoseAngles } }>> = {
	// Richard Pickleball「ドライブをマスター！」3:38〜（正面から撮った動画。横から見た角度は読み取り）
	drive: {
		source: 'https://youtu.be/ZhiDMU3nemg?t=218',
		poses: {
			ready: { knee: 25, lean: 10, shoulder: 30, elbow: 90, paddle: 60 },
			back: { knee: 35, lean: 20, shoulder: -40, elbow: 25, paddle: -80 },
			contact: { knee: 55, lean: 30, shoulder: 15, elbow: 15, paddle: 0 },
			// 振り抜きは上へ上げず、前に残す（書き手のドライブ: 腕を目標へ伸ばし、パドルも前へ向けて止める）
			finish: { knee: 30, lean: 15, shoulder: 95, elbow: 15, paddle: 0 },
		},
	},
	// はるきコーチ「NGリターンと改善方法」の「リターンの打ち方3STEP」（11:16〜）: 助走をつけて後ろから前へ動きながら打つ、
	// テイクバックは最小限（腰の横まで）、フォロースルーを前に大きく
	return: {
		source: 'https://youtu.be/WxABIAnrI8M?t=676',
		poses: {
			ready: { knee: 30, lean: 15, shoulder: 30, elbow: 70, paddle: 40 },
			back: { knee: 35, lean: 20, shoulder: -20, elbow: 20, paddle: -50 },
			contact: { knee: 30, lean: 15, shoulder: 45, elbow: 10, paddle: -15 },
			finish: { knee: 25, lean: 15, shoulder: 95, elbow: 10, paddle: 5 },
		},
	},
	// 腰の高さのリセット（Briones Pickleball Academy「なぜリセットが浮いてしまうのか」1:22〜、書き手の指定）: 低く構え、バックハンドで
	// パドルを体の前に横切らせて持つ（手はおなかの前）。面は少しだけ開き（上の端が体の側へ 15°）、ネットの方を向く。
	// 字幕「パドルの面を開いたまま、肩から持ち上げるように打つ。前に押し出すのではなく」: 面の向きを変えずに、肩から胸の高さへ持ち上げる。
	// 横から見ると、パドルのヘッドは見ている人のほうへ傾いている（RESET_TILT）。across は横から見たパドルの向き（面の縁の線。
	// 真下から回る角度で、195 は上の端が体の側へ 15°）で、パドルの軸を cos(RESET_TILT) に縮めて描く（PoseAngles の across・tilt）
	// 腰より上で、弾ませずに打つリセットは、パドルの先を下へ向けず、横か少し上に向けて取る（書き手と決めた 2026-12-02。rst011。
	// lib/side-figure.ts の HIGH_RESET_TIP）。この形では、4つのポーズとも先は水平より約 29° 上（横から見た線は真上から 15° 体の側、
	// 見ている人のほうへ 60° 傾ける）。ポーズを直すときは先を水平より下げない（下げるとビルドの「図の確かめ」に出る）
	'reset:high': {
		source: 'https://youtu.be/efOysBmrWfw?t=82',
		poses: {
			ready: { knee: 60, lean: 28, shoulder: 20, elbow: 75, paddle: 0, across: 195, tilt: RESET_TILT },
			back: { knee: 60, lean: 28, shoulder: 15, elbow: 80, paddle: 0, across: 195, tilt: RESET_TILT },
			contact: { knee: 60, lean: 28, shoulder: 25, elbow: 70, paddle: 0, across: 195, tilt: RESET_TILT },
			finish: { knee: 55, lean: 25, shoulder: 45, elbow: 60, paddle: 0, across: 195, tilt: RESET_TILT },
		},
	},


	// ボレーディンク（書き手の指示）: ふつうのディンクの振り終わりの形（腕を前へ伸ばし、パドルは前下を向き、面は少し開く）から始めて、
	// ほんの少しだけ前へ動かす。ノーバウンドで受けて、勢いを殺して落とす。上体はディンクより少し前のめり（書き手の指摘）。
	// 腰はディンクと同じだけ落とす（ひざ 60°。書き手の指摘）
	volleyDink: {
		source: '',
		poses: {
			ready: { knee: 60, lean: 25, shoulder: 38, elbow: 12, paddle: -22 },
			back: { knee: 60, lean: 25, shoulder: 35, elbow: 14, paddle: -22 },
			contact: { knee: 60, lean: 25, shoulder: 40, elbow: 10, paddle: -20 },
			finish: { knee: 60, lean: 25, shoulder: 46, elbow: 8, paddle: -18 },
		},
	},
	// 腰より上のボレーディンク（2026-11-30。dnk012 で、ネットのすぐそば（netSide）に立つ相手役が、ネットを越えたばかりの球を
	// ノーバウンドで取る）。ネットのそばでは、腰の下で取ると球はネットを越えるために急に上がり（飛ぶ向きは前上 70〜80°）、
	// 腰の下の形（面は前上 約30°）のまま上へ回して打つ高さに合わせると、面が 40° ずれた。ネットを越えたばかりの球は白帯より上にあるので、
	// 腰より上で取り、ほぼ水平に押し出す（飛ぶ向きは前上 10°〜前下 5° くらい）。
	// 形: 腰より上ではヘッドを上へ向ける（docs/diagrams.md の決まり）。パドルを立て、ヘッドを見ている人のほう（体の横）へ
	// VOLLEY_DINK_HIGH_TILT 傾け、面をネットへ向ける。面の向きは across で決める（面の縁の線が真上から 3° 後ろ = 面は前上 3°）。
	// across で決めると、打つ高さに合わせて上腕を回しても（fitPoses）面の向きは変わらない（手首の角度で決めると、上腕を回したぶん面も回る）。
	// 構え → 引き切り → 打つ瞬間 → 振り抜きで、手を少し引いてから前へほんの少し押し出す。面の向きはほぼ変えない。
	// 上腕の向きは、白帯のちょい上（約1m）で打つときに、ほとんど回さずに面の真ん中が球に来る値
	'volleyDink:high': {
		source: '',
		poses: {
			ready: { knee: 50, lean: 20, shoulder: 17, elbow: 62, paddle: 0, across: 184, tilt: VOLLEY_DINK_HIGH_TILT },
			back: { knee: 50, lean: 20, shoulder: 14, elbow: 64, paddle: 0, across: 185, tilt: VOLLEY_DINK_HIGH_TILT },
			contact: { knee: 50, lean: 20, shoulder: 20, elbow: 60, paddle: 0, across: 183, tilt: VOLLEY_DINK_HIGH_TILT },
			finish: { knee: 50, lean: 20, shoulder: 27, elbow: 55, paddle: 0, across: 181, tilt: VOLLEY_DINK_HIGH_TILT },
		},
	},
	// ショベル（書き手の指摘 2026-12-14: 腕とパドルがほぼ 90°、打点はかなり後ろ）。Pickleball Union「How to Hit the Forehand Shovel Drop」と
	// 「JW Johnson's Scoop Dink」: 手首を 90° 近くまで折って面を大きく上へ開き、打ち終わりまで角度を変えない。ひざを深く曲げて低くなり、
	// 体の横か少し後ろの球の下に面を入れ、肩から小さく振って運ぶ（手首は使わない）。
	// 横から見ると、前腕は真下より後ろへ下がり、パドルは前腕と 90° で前へ出る。打点は腰の真横（足より少し後ろ）。4つのポーズで手首の角度（paddle）は変えない
	shovelDink: {
		source: 'https://pickleballunion.com/shovel-drop-in-pickleball/',
		poses: {
			ready: { knee: 70, lean: 28, shoulder: 5, elbow: 30, paddle: 30 },
			back: { knee: 110, lean: 38, shoulder: -52, elbow: 5, paddle: 90 },
			contact: { knee: 110, lean: 38, shoulder: -45, elbow: 5, paddle: 90 },
			finish: { knee: 105, lean: 36, shoulder: -28, elbow: 5, paddle: 90 },
		},
	},
	// スピードアップ（書き手と決めた 2026-11-29。見比べた案 a〜d から案 d に決め、打つ高さを白帯のちょい下へ下げて作り直した）。
	// お手本: Richard Pickleball「Win More Points with the Off Bounce Forehand Speed Up」の 5:05〜5:07 の、斜め後ろから撮った
	// キッチンラインでの球出しのコマ。305.4 秒 構え（ディンクの構え。パドルは体の前、先は前下）、305.9 秒 引き切り（ひざを深く曲げ、
	// 腕を前下へ伸ばしたまま、パドルの先を真下へ落とす。引くのではなく落とす）、306.1 秒 打つ瞬間（体の前で、ひざを伸ばしながら
	// 腕ごと前上へ）、306.3 秒 振り抜き（手は顔の高さ、パドルの先は前上）。記事（The Dink「How to Hit a Forehand Speed Up」は
	// Richard の教え方）: 大きく引かず、パドルを落としたところから短く上へ振る。
	// 打つ高さを白帯のちょい下（約76cm）にしたので、打つ瞬間も沈んだまま（ひざ 52°・上体 25°）で、関節の範囲と面の向きの決まりに入る。
	// パドルの先は前下 約69°（面は 約21° 上。今の図では、球の飛ぶ向きとの差は 2〜17°）、手首の背屈は 55°（範囲は 60° まで）。
	// 前の高さ（白帯のちょい上、約1m）では、手が球より上に来るので、体を立てて腕をまっすぐ前へ伸ばさないと範囲に入らなかった。
	// 4つのこまとそのあいだで、肩・ひじ・手首・上体・股関節・ひざが範囲に入る（/dev/joints/ で測る）
	speedup: {
		source: 'https://youtu.be/7XJnsV6dNGY?t=305',
		poses: {
			// 構え: ディンクと同じ（ひざを曲げて腰を落とし、パドルは体の前で、先は前下）。打つ直前までディンクに見える
			ready: { knee: 50, lean: 20, shoulder: 35, elbow: 45, paddle: -42 },
			// 引き切り: ひざをさらに曲げ、上体を前へ倒し、腕を前下へ伸ばしてパドルの先を真下へ落とす（面は球より 約1.1ft 下）
			back: { knee: 60, lean: 30, shoulder: 28, elbow: 12, paddle: -40 },
			// 打つ瞬間: ひざを少し伸ばしながら、腕を前上へ振り出す。パドルの先は前下 約69°（面は 約21° 上）
			contact: { knee: 52, lean: 25, shoulder: 58, elbow: 18, paddle: -55 },
			// 振り抜き: 上体を起こし、ひじを曲げながら手を顔の前（約1.5m）へ上げる。パドルの先は前上 約45°
			finish: { knee: 45, lean: 10, shoulder: 70, elbow: 85, paddle: -20 },
		},
	},
	// ダブルバックハンド（両手で持つバックハンドのボレー。書き手 2026-12-01。vly007・vly008・vly009）: 腰〜胸の高さの球を、体の前で強く打ち返す。
	// 動画のコマは見られなかった（作った環境でブラウザを動かせなかった）ので、コーチの記事の説明から形を決めた（shotSwing.doubleBackhand の調べたこと）。
	// 横から見ると、両手で持ったパドルは体の前で立ち、ヘッドは体の左（バックの側）へ傾く（面で受けるボレーと同じ VOLLEY_TILT）。
	// 面の向きは across で決める（打つ高さに合わせて上腕を回しても、面の向きは変わらない）。左腕は、右手のすぐ上のグリップを握る形で
	// コードが描く（lib/arm-shape.ts の syncArm。左手の位置は右腕とパドルから決まる）。
	// 構え（ready）: へその前でパドルを立て、先は少し前（across 172）。
	// 引き切り（back）: 上体を左へ小さくひねり、手を体へ約25cm 引き寄せる。ヘッドは後ろへ倒れ、面は上を向く（across 200）。大きく引かない
	// 打つ瞬間（contact）: 手は体の前（肩から約55cm 前）、パドルはほぼ真上で、面はネットへ向く（across 182 = 面は前上 2°。球はほぼ水平に飛ぶ）。
	// 振り抜き（finish）: ひざを伸ばして上体を起こし、手を肩の高さまで押し出す。ヘッドは少し前へ倒れる（across 168）
	doubleBackhand: {
		source: 'https://pickleball.com/learn/how-do-i-hit-a-two-handed-backhand-zane-navratil-shares-key-tips',
		poses: {
			ready: { knee: 40, lean: 16, shoulder: 15, elbow: 75, paddle: 0, across: 172, tilt: VOLLEY_TILT },
			back: { knee: 42, lean: 18, shoulder: -5, elbow: 95, paddle: 0, across: 200, tilt: VOLLEY_TILT },
			contact: { knee: 40, lean: 18, shoulder: 45, elbow: 40, paddle: 0, across: 182, tilt: VOLLEY_TILT },
			finish: { knee: 32, lean: 12, shoulder: 72, elbow: 42, paddle: 0, across: 168, tilt: VOLLEY_TILT },
		},
	},
	// Richard Pickleball「These serves are huge!」（後ろから撮った動画。横から見た角度は読み取り）: 腰の前でパドルと球を持って構え、
	// パドルを腰の横の後ろ下へ引き、体の前の低い所（腰より下）でヘッドを手首より下にして当て、下から前上へ振り抜く
	serve: {
		source: 'https://youtube.com/shorts/_n0ogNoihIs',
		poses: {
			ready: { knee: 30, lean: 15, shoulder: 35, elbow: 50, paddle: 20 },
			back: { knee: 35, lean: 20, shoulder: -40, elbow: 15, paddle: -40 },
			contact: { knee: 30, lean: 15, shoulder: 45, elbow: 10, paddle: -15 },
			finish: { knee: 25, lean: 10, shoulder: 100, elbow: 20, paddle: 20 },
		},
	},
	// 手で投げる（素手。書き手 2026-12-01: リセットキャッチボール）: 素手の人（paddle: none）は、paddle の角度を手のひらの向き
	// （前腕に対する、手のひらに垂直な向き。球が乗る側）として読む（lib/side-figure.ts の bare）。
	// 構え（ready）: キッチンのホームポジションに近い、両手を胸の前に出した形。
	// 受ける形（catch）: ひざを曲げて腰を落とし、上体を少し前へ倒して、両手を体の前へ出す（手のひらは前上）。
	// 引き切り（back）: 受けた球の勢いを吸収して、ひざを深く曲げて腰を落とし、両手はひざの少し上（手のひらは上）。
	// 打つ瞬間（back → contact）: 腕は振らずに、ひざを伸ばしながら体ごと持ち上げ、腰の高さで両手から離す（手のひらは前上）。
	// 振り抜き（finish）: ひざがほぼ伸び、両手は胸の高さで前へ。上体の前傾はひざの曲げの半分以下（すねの前傾より大きくしない）
	toss: {
		source: '',
		poses: {
			ready: { knee: 30, lean: 12, shoulder: 20, elbow: 70, paddle: 60 },
			catch: { knee: 40, lean: 16, shoulder: 45, elbow: 30, paddle: 55 },
			back: { knee: 88, lean: 32, shoulder: 18, elbow: 20, paddle: 125 },
			contact: { knee: 35, lean: 14, shoulder: 50, elbow: 12, paddle: 70 },
			finish: { knee: 10, lean: 5, shoulder: 92, elbow: 8, paddle: 45 },
		},
	},
	// 片手で投げ下ろす（素手。書き手の指示 2026-12-01: dnk009 の球出しは、ふわっとではなく、片手で勢いよく）: 右腕だけで投げる。
	// 受ける形（catch）: 新しい球を右手に持って、体の前で胸の高さに構えた形（投げる手の初めの形。手のひらは打つ瞬間の所へコードが合わせる）。
	// 引き切り（back）: 上腕を肩の上へ上げ、ひじを曲げて球を頭の横へ引く（手のひらは上）。
	// 打つ瞬間（back → contact）: ひじから前へ出し、腕を前へほぼ水平に伸ばして、肩の高さ（約1.4m）で手から離す（手のひらは前。
	// 書き手の指摘 2026-12-01。dnk009: 肩ぐらいから投げる。前は腕を前上へ伸ばし、頭の高さで離していた）。
	// 振り抜き（finish）: 腕を前下へ振り下ろし、上体を前へ倒す（手のひらは下）
	tossOver: {
		source: '',
		poses: {
			ready: { knee: 25, lean: 10, shoulder: 30, elbow: 90, paddle: 60 },
			catch: { knee: 24, lean: 12, shoulder: 100, elbow: 25, paddle: -45 },
			back: { knee: 22, lean: 0, shoulder: 155, elbow: 115, paddle: -70 },
			contact: { knee: 28, lean: 16, shoulder: 100, elbow: 15, paddle: -60 },
			finish: { knee: 32, lean: 24, shoulder: 45, elbow: 10, paddle: -40 },
		},
	},
};
