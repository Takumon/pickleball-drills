import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';
import { docsLoader } from '@astrojs/starlight/loaders';
import { docsSchema } from '@astrojs/starlight/schema';
import { categoryCodes } from './config/categories';
import {
	BARE_SHOTS,
	CONE,
	COURT,
	DINK_COVER,
	FAST_COVER,
	isFastShot,
	fenceGeometry,
	heightLevels,
	LANES,
	lineMarkerGeometry,
	markerTargetY,
	type JudgeCall,
	roleLabels,
	shotLabels,
	spotPoint,
	coneRowOf,
	coneRowXs,
	type ConeRow,
	landInFront,
	nearKitchen,
	zoneRects,
	type HeightLevel,
	type Role,
	type ShotType,
	type ZoneName,
	WAIST_FT,
} from './config/court';

const keysOf = <T extends string>(o: Record<T, unknown>) => Object.keys(o) as [T, ...T[]];
const point = z.tuple([z.number(), z.number()]);

/** コート図（座標はフィート。src/config/court.ts 参照） */
const diagram = z.object({
	players: z
		.array(
			z.object({
				id: z.string(),
				/** 立ち位置の名前（例: near-right-baseline。config/court.ts の DEPTHS・LANES）。x・y の代わりに書く */
				at: z.string().optional(),
				x: z.number().optional(),
				y: z.number().optional(),
				role: z.enum(keysOf<Role>(roleLabels)).default('practice'),
				label: z.string().optional(),
				/**
				 * パドルの構え: ready=体の前 / fh=フォア側 / bh=バック側 / none=パドルを持たない（素手。書き手 2026-12-01: リセットキャッチボール）。
				 * 素手の人は、上から見た図では両腕を体の前で合わせ、横から見た図でもパドルを描かない。手で投げる球（toss）だけを投げる
				 */
				paddle: z.enum(['ready', 'fh', 'bh', 'none']).default('ready'),
				/** 向き。省略時はネット側（y<22 なら down、それ以外は up） */
				facing: z.enum(['up', 'down']).optional(),
				/** 左利きで描く（既定は右利き） */
				lefty: z.boolean().default(false),
				/**
				 * 相手の球を受けるときに動く位置（例: near-rightOuter-kitchen）。at が基本の位置になる。
				 * 書いておくと、コードが動きを足す: 相手がこの人へ打った手で、反応して sidestep の位置へ動き（球はそこへ届く）、
				 * 次に自分が打つ手で、打ちながら基本の位置へ戻る。最初の手で自分から打つ人は、受けたあとの sidestep の位置から始める
				 * （繰り返したときに最後の立ち位置と最初の立ち位置がそろい、人が跳ばない）
				 */
				sidestep: z.string().optional(),
			}),
		)
		.default([]),
	shots: z
		.array(
			z.object({
				from: z.union([z.string(), point]),
				to: z.union([z.string(), point]),
				/**
				 * 人の動き（move）の経由点（位置の名前か座標）。via へ行ってから to へ動く。1つの手の中で「前へ出て、すぐ戻る」動きに使う
				 * （例: ストロークを打った勢いで前へ出て、すぐベースラインの後ろへ戻る。to に元の立ち位置を書く）。
				 * 打つ人が打った直後に前へ出始め、勢いが止まったらすぐ戻り始め、その手の打球が相手に届くまでに戻り終わる（court-anim.ts）。
				 * 別の手に分けると、手と手の間（0.7秒）を待ってから戻るので、戻るのが遅く見える（書き手の指摘 2026-11-30。drp006）
				 */
				via: z.union([z.string(), point, z.array(z.union([z.string(), point])).min(2)]).optional(),
				/**
				 * 回り続ける人の動き（move だけ。書き手が決めた 2026-12-05。drv005）。円を回るように、手をまたいで動き続ける人の動きに書く。
				 * 反応の遅れを付けず、手の始まりから次の手が始まるまで（手と手の間も含む）、同じ速さで動き続ける。経由点（via）でも止まらない。
				 * 図の中で回り続ける人の手の長さはそろう（いちばん長い手に合わせる。court-anim.ts の flowPeriod）。
				 * 書いた人には、番号のある全部の手に1つずつ flow の move を書く（書かない手があると、そこで止まる）
				 */
				flow: z.boolean().optional(),
				/**
				 * 回り道（経由点のある move だけ。レビューの指摘 2026-12-05。drv004）。コーンなどをよけて、経由点を通って行き先へ回り込む動きに書く。
				 * 経由点のある動きは、ふつう同じ手の球が届くまでに動き終えるように縮める（「前へ出て、すぐ戻る」動きのため）。
				 * detour を書いた動きは縮めず、人のふつうの速さで動く（手の長さの上限 ANIM_MS_MAX も当てない）。その手の球は、人が着くまでかけてゆっくり飛ぶ。
				 * 経由点では止まらず、道のりの上を1つの動きとして進む（動き出しと着く所で、なめらかに速さを上げ下げする）。
				 * 道は、動き始め・経由点・行き先を通る、角のない曲線にする（centripetal Catmull-Rom。書き手の指摘 2026-12-05。drv004: 折れ線ではカクカクして見えた）。
				 * 曲線の向きは、同じ人の前後の手の動きにつながるように決める（前の手の動きの、行き先の1つ前に通る点（経由点がなければ動き始め）と、次の手の動きの、動き始めの次に通る点（経由点がなければ行き先）を見る。components/Court.astro の detourMoveOf）。
				 * 回り道では、経由点を2つ以上並べて書ける（via: [[x, y], [x, y]]）
				 */
				detour: z.boolean().optional(),
				/**
				 * つなぐ（人の move だけ。書き手の指摘 2026-12-05。drv004: 8の字の戻り道が手の切れ目で止まって見えた）。
				 * この動きは手の終わりで止まらず、次の手の同じ人の動きへ、同じ速さのまま続く（手と手の間を入れない）。
				 * 次の手（最後の手なら最初の手）に、同じ人の move をちょうど1つ書く。その動きは反応の遅れを付けず、手の始まりから動き、
				 * 行き先でゆるめて止まる（court-anim.ts の glide）。最後の手から最初の手へつなぐ図は、全員が最初の手の始まりの位置で終わるとき、
				 * 1周のあとの間を入れずに続ける。最後の手の glide は、全員が最初の手の始まりの位置で終わる図にだけ書ける（ビルドで止める）
				 */
				glide: z.boolean().optional(),
				/**
				 * この手を、前の手の球が飛んでいる途中から始める（書き手の指摘 2026-12-06。drv006: サーブがネットを越えたあたりから、
				 * 球出し役は手元のワンバウンドを始めてほしい）。値は前の手の球のどこで始めるか。今は net（前の手の球がネットを越えた瞬間）だけ。
				 * 番号 n のある打球（move でないもの）に書き、その手の打球のうち1つだけに書く。最初の手には書けない。
				 * 前の手は、打球がちょうど1つで、その球は誰も受けずにコートに落ちる球（行き先が座標）にし、ネットを越える。
				 * 前の手の球はネットを越えた所で手が終わり（人の動きもそこまでに終える）、残りの飛ぶ道は、この手の中で、手の始まりから続けて飛ぶ
				 * （線の名前は付けない）。手と手の間は入れない（court-anim.ts の tails・cut）。止まった図（共有の画像）では使わない
				 */
				startAt: z.enum(['net']).optional(),
				type: z.enum(keysOf<ShotType>(shotLabels)),
				/** 曲げる量（距離に対する割合）。ロブは指定しなければ 0.25 */
				curve: z.number().optional(),
				/** 順番を示す番号。番号ごとに1コマの図にする */
				n: z.number().int().optional(),
				/** 球出しの球なら true。線は球の種類で描き、名前は「球出し（ディンク）」のようにする */
				feed: z.boolean().default(false),
				/** 線の上に書く名前。省略時は打球の種類名（人の動きは「移動」） */
				label: z.string().optional(),
				/**
				 * バウンドする位置。線の上のいちばん近い点に印を付ける。
				 * front なら受ける人の手前（決まった距離）で弾む。
				 * 省略時: コートに落とす球（to が座標）は終点に印を付け、サーブ・リターンは front と同じ。
				 * false なら印を付けない（ノーバウンド）。
				 */
				bounce: z.union([point, z.literal(false), z.literal('front')]).optional(),
				/**
				 * この球を受ける人の構え（fh＝フォア / bh＝バック）。受ける手と、続けて打ち返す手（次に自分が打つ手）をこの構えで描く。
				 * 人は動かさない（書き手と決めた 2026-11-30: 打つ側を切り替えるだけの手では人を動かさない。vly003 の8の字ボレー）。
				 * 打ち方で決まるバック（BACKHAND_SHOTS）や、バックの側へ動いて取るバック（Court.astro の backhandAt）より優先する
				 */
				paddle: z.enum(['fh', 'bh']).optional(),
				/** 打つ前に、打つ人の手前で一度弾ませてから打つ（ワンバウンドさせてから出す球出しなど） */
				afterBounce: z.boolean().default(false),
				/** 打つ高さ・山の高さ（config/court.ts の heightLevels）。省略時は打球の種類で決まる。例: ロールのスピードアップは hit: underTape */
				hit: z.enum(keysOf<HeightLevel>(heightLevels)).optional(),
				peak: z.enum(keysOf<HeightLevel>(heightLevels)).optional(),
				/** 投げ下ろすような弧: 打った高さから上がらずに、だんだん速く下がっていく（上から投げ下ろす球出しなど）。peak は使わない */
				fall: z.boolean().default(false),
				/** ゲーム形式: この球で決まり、書いた人（ID）が1点取る。図に score があれば点の目盛りが動く。次の球は新しいボールになる */
				point: z.string().optional(),
				/**
				 * ゲーム形式の即勝ち（書き手と決めた 2026-11-30。gam004 のコーンに当てたら勝ち）: この球で、point に書いた人の組の勝ちが決まる。
				 * 手が終わったときに、コートの真ん中に「B・D の勝ち」のように組の人の名前で出す（score の「〇 の勝ち」と同じ見た目・出し方）。
				 * 組の人はコードが決める（point の人と、ネットの同じ側にいる人）。人の名前を書かせないのは、point と食い違わないようにするため。
				 * score（綱引きの目盛り）がない図でも出せる。point と一緒に書く
				 */
				win: z.boolean().default(false),
				/**
				 * 失敗した球（書き手と決めた 2026-11-28）。次の手からは、この球を書かない。名前と「×」は、ほかの線と違う色で出す。
				 * - net: ネットにかかる。受ける人へ向かって飛び、ネットで止まる。名前は「ミス（ネット）」
				 * - out: 受ける人の外へそれて、コートの外に落ちる（取れない）。名前は「ミス（アウト）」
				 * - bounce: to に書いた所（位置の名前・座標。人は書けない）で弾んでミスになる。キッチンの外で弾むなど、そのドリルの特別な制約のミスに使う。
				 *   名前は label で書く（書かなければ「ミス」）。コートの中の弾む所に使う（コートの外へ落とす球のアウトの弧と、判定役のサインは出ない）。
				 *   見送る人（letGo）は書いてよい（書き手の指示 2026-12-13。gam003.dinkles）
				 * 球の数で失敗を決める図（failAt）だけ、止まった所・落ちた所に、残りの球の数を出す
				 */
				miss: z.enum(['net', 'out', 'bounce']).optional(),
				/**
				 * 手で投げる球（toss）を投げる手（書き手の指示 2026-12-01。vly009）。書いた人は投げる前に右手と左手に1つずつ球を持ち、
				 * せーので両手を出すそぶりをして、この手の球だけを投げる（投げなかった球は手に残り、次に投げる手の前に、投げた手に新しい球が戻る）。
				 * 書かない手投げは、今までどおり両手の真ん中から投げる。1人の手投げに書くときは、その人の手投げの全部に書く
				 */
				hand: z.enum(['right', 'left']).optional(),
				/**
				 * 手で投げる球（toss）の投げ方（書き手の指示 2026-12-01。dnk009）。書かなければ underhand（両手で下からふわっと送り出す）。
				 * overhand は、右手に球を持ち、肩の上へ振りかぶって、肩の高さで手から離し、攻めのロールディンクと同じ弧と速さで相手の足元へ勢いよく投げる（片手で投げ下ろす球 tossOver として描く）。
				 * 片手で投げるので、hand（両手に1つずつ持って片方を投げる）とは一緒に書かない
				 */
				throw: z.enum(['underhand', 'overhand']).optional(),
				/**
				 * 球が当たったコーンを、当てた人の側へ移す（書き手の指摘 2026-12-04。dnk014 のコーン取り合い: 「コーンに当てたら、そのコーンを
				 * 自分の陣地に引き入れるモーションが欲しい」）。移す先を、コーンの置き場所と同じ位置の名前で書く（例: near-center-kitchenEdge）。
				 * 均等に並べる列の名前（例: near-leftRow-kitchenEdge。config/court.ts の coneRowOf）を書くと、その列のセンターラインの側の端に加わり、
				 * 加わった列も、コーンが抜けた列も、半面に均等に並び直す（書き手の指摘 2026-12-04）。
				 * to: cone.N の球だけに書ける。アニメーションでは、球が当たってコーンがはじけたあと、コーンが移す先へすべって移り、
				 * 並び直すほかのコーンも同時にすべる。次の手からは移したあとの位置に置く（打球の to: cone.N も、移したあとの位置をねらう）。
				 * 繰り返して最初の手へ戻るときは、最初と位置が違うコーンが薄くなって消え、最初の位置に現れる（court-anim.ts の rewind）。
				 * 止まった図（共有の画像）は、当たった位置のまま描く
				 */
				takeCone: z.string().optional(),
				/**
				 * この球を見送る人（ID）（2026-12-04。vly015〜vly017・lob009: アウトになる球を見極めて見送る練習）。書いた人は球に触らず、
				 * 球の通り道に近ければ、球から離れる向きへ体をずらして通し、すぐ元の所へ戻る（動きはコードが足す。config/court.ts の LET_GO、
				 * components/Court.astro の letGoMovesOf）。球は to の所（コートの外ならアウト。config/court.ts の OUT_BALL）に落ちる。
				 * 行き先が人の球・番号 n のない球には書けない。見送る人は、同じ手でほかの球を見送ったり、打ったり受けたりしない。
				 * 線の名前は、書かなければ「見送る」
				 */
				letGo: z.string().optional(),
			}),
		)
		.default([]),
	zones: z.array(z.enum(keysOf<ZoneName>(zoneRects))).default([]),
	/** ドロップの的の柵（例: far-left）。config/court.ts の FENCE の決まりで位置を計算する。打球の to に fence.corner / fence.inside と書ける */
	fence: z.string().optional(),
	/** 決まりに当てはまらない柵を、[[x1, y1], [x2, y2]] の線分で直接書くとき */
	fences: z.array(z.tuple([point, point])).default([]),
	/**
	 * コート上に置くコーン（書き手と決めた 2026-11-30）: 置き場所を立ち位置と同じ位置の名前で書く（例: near-leftSide-kitchenEdge）。
	 * 座標は書かない。打球の to に cone.1（1から数えて何番目のコーンか）と書くと、その球はコーンに当たる（config/court.ts の CONE）
	 */
	cones: z.array(z.string()).default([]),
	/**
	 * ラインマーカー（書き手 2026-12-02。rtn002）: コートに置く平たい線の目印。「手前/奥-深さ」（例: far-deep。深さは DEPTHS か PLACE_DEPTHS）は
	 * ベースラインと平行に、コートの幅いっぱいに置く。「手前/奥-左/右-深さ」（例: far-left-deep）は、その半面の幅だけに置く（rtn002）。「手前/奥-レーン-kitchen」（例: far-left-kitchen。gam012）は、ネットと直角に、そのレーンの所に
	 * キッチンラインからネットの手前まで置く（config/court.ts の LINE_MARKER）。「手前/奥-レーン-kitchenLine」（例: near-center-kitchenLine。dnk017）は、ネットと直角に1本だけ、キッチンラインに少しかけて大部分を後ろに置く。
	 * 打球の行き先に marker.beyond.<レーン>（越えた所）・marker.short.<レーン>（手前）と書ける（ベースラインと平行な、最初のラインマーカーを使う）。
	 * 判定役（role: judge）がいる図では、ベースラインと平行なラインマーカーの側に落ちる球ごとに、判定役のサイン（call）をコードが決める
	 */
	lineMarkers: z.array(z.string()).default([]),
	/** auto=使っている範囲だけ縦に切り出す / full=コート全体 */
	crop: z.enum(['auto', 'full']).default('auto'),
	caption: z.string().optional(),
	/**
	 * ゲーム形式の点の目盛り（綱引きのように、2人で1つの点を動かすゲーム）。to: 勝ちの点、plus: 点が増える人、minus: 点が減る人。
	 * 打球の point で点が動き、図の下の目盛りの印が左右に動く
	 */
	score: z.object({ to: z.number().int().min(1), plus: z.string(), minus: z.string() }).optional(),
	/**
	 * 失敗の決まり（球を何個も使うドリル）: 使っている球がこの数以下に減ったら失敗。最初の手の球の数から、ミス（miss）のたびに1つ減らす。
	 * 減ってこの数になった手では、コートの真ん中に「失敗 → 出し直し」と出す（書き手と決めた 2026-11-28）
	 */
	failAt: z.number().int().min(0).optional(),
	/**
	 * ラリー形式か（全部のドリルに必ず書く。書き手と決めた規則: ラリーかどうかで、アニメーションの繰り返し方が決まるため）。
	 * - 数（例: 2）: ラリー。書いた打球（1往復ぶん。例: A→B と B→A）を、球出しから始めてこの回数だけ往復させる。
	 *   最初の手は球出し（手元で一度弾ませて出す）になり、繰り返すときは新しい球の球出しから始め直す
	 * - true: ラリー。打球は書いたとおりに描き、最後の手から最初の手へ続けて繰り返す（球が4つ、点数を数える、途中でディンクをはさむなど）
	 * - false: ラリーではない（1本ずつ球出しして返す、決まった順に打つ）
	 */
	rally: z.union([z.number().int().min(1), z.boolean()], {
		error: 'コート図: rally（ラリー形式か）を必ず書く。2 などの数（コードが往復を作る）、true（書いた手のままのラリー）、false（ラリーではない）',
	}),
	/** 共有のプレビュー画像に描く手（番号 n）。書かなければ決まりで選ぶ（src/lib/og.ts） */
	ogSteps: z.array(z.number().int()).optional(),
	/**
	 * この図のアニメーションを何倍速で再生するか（書き手の指摘 2026-12-05。drv005: もっとテンポを速く）。書かなければ 1（今までどおり）。
	 * アニメーションの時計そのものを速めるので、人・球・横から見た図・手と手の間・1周のあとの間が、全部同じ倍率で速くなる（court-anim.ts の setup）。
	 * データの時間（球の速さ・人の速さの上限など）と動きの計算は変えない。止まった図（共有の画像）は変わらない。
	 * 派生形の図には、派生形の diagram に書く
	 */
	playbackRate: z
		.number()
		.min(0.5, { error: 'コート図: playbackRate（再生の速さ）は 0.5〜3 の数で書く' })
		.max(3, { error: 'コート図: playbackRate（再生の速さ）は 0.5〜3 の数で書く' })
		.optional(),
}).refine(
	// 番号（n）のある打球とない打球が混ざると、番号のない打球はどのコマにも入らず描かれない
	(d) => d.shots.every((s) => s.n !== undefined) || d.shots.every((s) => s.n === undefined),
	{ message: 'コート図: 打球の番号 n は、全部の打球に付けるか、全部付けないかのどちらかにする', path: ['shots'] },
).transform((d, ctx) => {
	// 名前で書いた位置（立ち位置・柵・着地点）を、config/court.ts の決まりで座標にする
	const fence = d.fence ? fenceGeometry(d.fence) : undefined;
	const markers = d.lineMarkers.map((name) => {
		const g = lineMarkerGeometry(name);
		if (!g)
			ctx.addIssue({
				code: 'custom',
				message: `コート図: ラインマーカー "${name}" は「手前/奥-深さ」（ベースラインと平行。例: far-deep）でも「手前/奥-左/右-深さ」（半面だけ。例: far-left-deep）でも「手前/奥-レーン-kitchen」（ネットと直角。例: far-left-kitchen）でも「手前/奥-レーン-kitchenLine」（キッチンラインの所に1本。例: near-center-kitchenLine）でもない`,
			});
		return g ?? { across: true as const, segment: [[0, 0], [0, 0]] as [[number, number], [number, number]] };
	});
	/** ベースラインと平行なラインマーカー（越えた所・手前のねらいと、判定役のサインに使う） */
	const levelMarkers = markers.flatMap((g) => (g.across ? [] : [g]));
	const ids = new Set(d.players.map((p) => p.id));
	// 物を置く所の名前（PLACE_LANES・PLACE_DEPTHS）は、コーンの置き場所だけに使える。人の立ち位置や打球の行き先に書いたときは、そう分かる文で止める
	const placeOnly = (name: string) => (spotPoint(name, { place: true }) || coneRowOf(name) ? '。物を置く所の名前（コーンの置き場所）は、人の立ち位置や打球の行き先には使わない' : '');
	/**
	 * コーンの置き場所。均等に並べる列（例: far-leftRow-kitchenEdge。config/court.ts の coneRowOf）のコーンは、列ごとに数えて半面に均等に並べる
	 * （cones に書いた順に、サイドラインの側から）。ほかは置き場所の名前の位置
	 */
	const coneRows = d.cones.map((name) => coneRowOf(name));
	const coneFixed = d.cones.map((name, k) => {
		if (coneRows[k]) return undefined;
		const pt = spotPoint(name, { place: true });
		if (!pt) ctx.addIssue({ code: 'custom', message: `コート図: コーン "${name}" は位置の名前ではない（例: near-leftSide-kitchenEdge、均等に並べる列は far-leftRow-kitchenEdge）` });
		return pt ?? ([0, 0] as [number, number]);
	});
	/** コーンの並び: 列ごとに並んでいるコーンの番号（サイドラインの側から）と、列にないコーンの位置 */
	type ConeLayout = { rows: Map<string, { row: ConeRow; ks: number[] }>; fixed: ([number, number] | undefined)[] };
	const layoutPoints = (lay: ConeLayout): [number, number][] => {
		const pts = lay.fixed.map((p) => p ?? ([0, 0] as [number, number]));
		for (const { row, ks } of lay.rows.values()) coneRowXs(row.half, ks.length).forEach((x, i) => (pts[ks[i]] = [x, row.y]));
		return pts;
	};
	const firstLayout: ConeLayout = { rows: new Map(), fixed: [...coneFixed] };
	coneRows.forEach((row, k) => {
		if (!row) return;
		if (!firstLayout.rows.has(row.key)) firstLayout.rows.set(row.key, { row, ks: [] });
		firstLayout.rows.get(row.key)!.ks.push(k);
	});
	const cones = layoutPoints(firstLayout);
	/** 打球の行き先がコーン（cone.1 など）なら、0 から数えた番号（cone.0 は resolve でエラーにする） */
	const coneOf = (ref: string | [number, number]): number | undefined => {
		const m = typeof ref === 'string' ? ref.match(/^cone\.(\d+)$/) : null;
		return m ? Number(m[1]) - 1 : undefined;
	};
	const players = d.players.map((p) => {
		const spot = p.at ? spotPoint(p.at) : undefined;
		if (p.at && !spot) ctx.addIssue({ code: 'custom', message: `コート図: at "${p.at}" は人の立ち位置の名前ではない（例: near-right-baseline）${placeOnly(p.at)}` });
		if (!p.at && (p.x === undefined || p.y === undefined)) ctx.addIssue({ code: 'custom', message: `コート図: 人 ${p.id} に at か x・y を書く` });
		// 判定役（role: judge）はパドルを持たない（手でサインを出す）。データには書かない
		if (p.role === 'judge' && (p.paddle === 'fh' || p.paddle === 'bh')) ctx.addIssue({ code: 'custom', message: `コート図: 判定役 ${p.id} はパドルを持たないので、paddle は書かない` });
		return { ...p, paddle: p.role === 'judge' ? ('none' as const) : p.paddle, x: spot ? spot[0] : (p.x ?? 0), y: spot ? spot[1] : (p.y ?? 0) };
	});
	const judges = new Set(d.players.filter((p) => p.role === 'judge').map((p) => p.id));
	/**
	 * 当たったコーンを移す球（takeCone）を、打つ順（番号 n。同じ番号は書いた順）に並べたもの。番号のない打球は移さない
	 */
	const takeShots = () =>
		shots
			.filter((s) => s.takeCone !== undefined && s.n !== undefined)
			.map((s, i) => ({ s, i }))
			.sort((a, b) => (a.s.n ?? 0) - (b.s.n ?? 0) || a.i - b.i)
			.map(({ s }) => s);
	/** 移す球を順に当てはめたあとのコーンの並び。当たったコーンは元の列から抜け、移す先の列の端に加わる（か、移す先の位置に置く） */
	const layoutAfter = (taken: (typeof shots)[number][]): ConeLayout => {
		const lay: ConeLayout = { rows: new Map([...firstLayout.rows].map(([key, r]) => [key, { row: r.row, ks: [...r.ks] }])), fixed: [...firstLayout.fixed] };
		for (const s of taken) {
			const k = coneOf(s.to);
			if (k === undefined || k < 0 || k >= cones.length) continue;
			const row = coneRowOf(s.takeCone!);
			const pt = row ? undefined : spotPoint(s.takeCone!, { place: true });
			if (!row && !pt) continue;
			for (const r of lay.rows.values()) r.ks = r.ks.filter((j) => j !== k);
			if (row) {
				if (!lay.rows.has(row.key)) lay.rows.set(row.key, { row, ks: [] });
				lay.rows.get(row.key)!.ks.push(k);
				lay.fixed[k] = undefined;
			} else lay.fixed[k] = pt;
		}
		return lay;
	};
	/**
	 * 手 n の始まりのコーンの位置（takeCone）: 前の手（番号が n より小さい手）で球が当たって移したコーンは、移した先にあり、
	 * 均等に並べる列は、その時点の数で並び直している。番号のない打球（n なし）は、移す前の位置
	 */
	const conesAt = (n: number | undefined): [number, number][] =>
		n === undefined ? [...cones] : layoutPoints(layoutAfter(takeShots().filter((s) => (s.n ?? 0) < n)));
	const resolve = (ref: string | [number, number], n?: number): string | [number, number] => {
		if (typeof ref !== 'string' || ids.has(ref)) return ref;
		if (ref === 'fence.corner' || ref === 'fence.inside') {
			if (!fence) ctx.addIssue({ code: 'custom', message: `コート図: ${ref} を使うには fence を書く` });
			if (fence && !fence.targets) ctx.addIssue({ code: 'custom', message: `コート図: ${ref} はL字の柵（fence: far-left など）だけで使える。コの字の柵（far-back）は fence.<レーン>（例: fence.left）と書く` });
			return fence?.targets ? fence.targets[ref === 'fence.corner' ? 'corner' : 'inside'] : [0, 0];
		}
		// コの字の柵の奥の横木に当てる（例: fence.left）。球はそのレーンの所で、柵に当たって止まる
		const fenceLane = ref.match(/^fence\.(\w+)$/);
		if (fenceLane && fenceLane[1] in LANES) {
			if (!fence?.lane) ctx.addIssue({ code: 'custom', message: `コート図: ${ref} を使うには、コの字の柵（fence: far-back など）を書く` });
			return fence?.lane ? fence.lane(LANES[fenceLane[1] as keyof typeof LANES]) : [0, 0];
		}
		// ラインマーカーを越えた所・手前（例: marker.beyond.left）。ベースラインと平行な、最初のラインマーカーを使う
		const mk = ref.match(/^marker\.(beyond|short)\.(\w+)$/);
		if (mk && mk[2] in LANES) {
			if (!levelMarkers[0]) ctx.addIssue({ code: 'custom', message: `コート図: ${ref} を使うには、ベースラインと平行なラインマーカー（lineMarkers: [far-deep] など）を書く` });
			return levelMarkers[0] ? [LANES[mk[2] as keyof typeof LANES], markerTargetY(levelMarkers[0], mk[1] as 'beyond' | 'short')] : [0, 0];
		}
		// コーンに当てる（例: cone.1）。球はコーンの所で止まる
		const cone = coneOf(ref);
		if (cone !== undefined) {
			if (cone < 0) {
				ctx.addIssue({ code: 'custom', message: `コート図: ${ref} は使えない。コーンの番号は1から数える（cones の最初のコーンが cone.1）` });
				return [0, 0];
			}
			if (!cones[cone]) ctx.addIssue({ code: 'custom', message: `コート図: ${ref} のコーンがない（cones に ${cone + 1} 個以上書く）` });
			// 前の手で移したコーン（takeCone）は、移したあとの位置をねらう
			return conesAt(n)[cone] ?? cones[cone] ?? [0, 0];
		}
		// 受ける人の手前に落とす（例: A.front）
		const front = ref.match(/^(\w+)\.front$/);
		if (front && ids.has(front[1])) {
			const p = players.find((q) => q.id === front[1])!;
			return landInFront(p.x, p.y);
		}
		const spot = spotPoint(ref);
		if (!spot) ctx.addIssue({ code: 'custom', message: `コート図: "${ref}" は人の ID でも人の立ち位置の名前でもない${placeOnly(ref)}` });
		return spot ?? [0, 0];
	};
	// 片手で投げ下ろす手投げ（toss の throw: overhand）は、片手で投げ下ろす球（tossOver）にする（決めのポーズ・速さ・高さを打ち方ごとの表で決めるため）。
	// tossOver はデータに直接書かない（手投げの投げ方は throw で書く）
	for (const s of d.shots) {
		if (s.type === 'tossOver') ctx.addIssue({ code: 'custom', message: `コート図: 片手で投げ下ろす手投げは、type: toss に throw: overhand と書く（tossOver は書かない）: ${String(s.from)}` });
		if (s.throw !== undefined && s.type !== 'toss') ctx.addIssue({ code: 'custom', message: `コート図: throw（投げ方）は、手で投げる球（toss）だけに書ける: ${String(s.from)}（${s.type}）` });
		if (s.throw === 'overhand' && s.hand !== undefined)
			ctx.addIssue({ code: 'custom', message: `コート図: 片手で投げ下ろす手投げ（throw: overhand）は右手だけで投げるので、hand は書かない: ${String(s.from)}` });
	}
	// ラリー: 1往復ぶんの手を、球出しから始めて rally 回往復させる（球出し → 返球 → … の 2×rally+1 手）
	let base = d.shots.map((s) => (s.type === 'toss' && s.throw === 'overhand' ? { ...s, type: 'tossOver' as const } : s));
	if (typeof d.rally === 'number') {
		const steps = [...new Set(d.shots.map((s) => s.n ?? 0))].sort((a, b) => a - b);
		const cycle = steps.map((n) => d.shots.filter((s) => (s.n ?? 0) === n));
		base = Array.from({ length: 2 * d.rally + 1 }, (_, k) =>
			cycle[k % cycle.length].map((s) =>
				// 手で投げる球（toss）の最初の1球は、手元で弾ませずに、手に乗せた球から投げ始める。2人とも同じ練習をするキャッチボールなので、
				// 線の名前も「球出し（…）」にせず、ほかの手と同じ「手で投げる」にする（書き手 2026-12-01: リセットキャッチボール）
				k === 0 && BARE_SHOTS.has(s.type)
					? { ...s, n: 1, feed: true, afterBounce: false, label: s.label ?? shotLabels[s.type] }
					: k === 0 && s.type !== 'move'
						? { ...s, n: 1, feed: true, afterBounce: true, label: undefined }
						: { ...s, n: k + 1 },
			),
		).flat();
	}
	// 基本の位置と受けるときの位置（sidestep）の行き来を、打つ順から動き（move）として足す
	const shots = [...base];
	// ここで足す動き（move）は、zod を通らないので win などの既定値が入らない（ないのは false と同じに読む）。型は shots の要素にそろえる
	type AddedShot = (typeof shots)[number];
	const hits = base.filter((s) => s.type !== 'move').sort((a, b) => (a.n ?? 0) - (b.n ?? 0));
	for (const p of d.players) {
		if (!p.sidestep) continue;
		const side = spotPoint(p.sidestep);
		if (!side) {
			ctx.addIssue({ code: 'custom', message: `コート図: sidestep "${p.sidestep}" は人の立ち位置の名前ではない${placeOnly(p.sidestep)}` });
			continue;
		}
		const first = hits.find((s) => s.to === p.id || s.from === p.id);
		let atSide = !!first && first.from === p.id && first.to !== p.id;
		if (atSide) {
			const q = players.find((q) => q.id === p.id)!;
			[q.x, q.y] = side;
		}
		const base = p.at ?? ([p.x ?? 0, p.y ?? 0] as [number, number]);
		for (const s of hits) {
			if (s.to === p.id && !atSide) {
				shots.push({ from: p.id, to: p.sidestep, type: 'move', n: s.n, feed: false, afterBounce: false, fall: false } as AddedShot);
				atSide = true;
			} else if (s.from === p.id && atSide) {
				shots.push({ from: p.id, to: base, type: 'move', n: s.n, feed: false, afterBounce: false, fall: false } as AddedShot);
				atSide = false;
			}
		}
	}
	// ディンクの打ち合いの立ち位置（書き手と決めた 2026-11-29）: 同じ側の2人がキッチン付近にいるとき、その手で球を受けない人は、
	// 球がどこへ飛んでいるか（次に打つ人）で立ち位置を変える。立ち位置はボールの位置で決まり、誰が打ったかでは決めない。
	// - 球が相手へ飛んでいる: 受ける相手（次に打つ相手）が正面（同じ側の半面。ストレート）ならラインを守り、基本の位置から外へ
	//   DINK_COVER.line 寄る。斜め（クロス）なら真ん中を守り、基本の位置から真ん中へ DINK_COVER.middle 寄る
	// - 球が味方へ飛んでいる（味方が受けて次に打つ）: 味方がボールに近いライン側を守るので、自分は真ん中を守り、
	//   基本の位置から真ん中（味方の側）へ DINK_COVER.middle 寄る
	// 打った人も同じ考え方で、自分の打った球を受ける相手（次に打つ相手）で決め、打ちながら寄る（正面へ打ったら外へ、斜めへ打ったら真ん中へ）。
	// 受ける人は寄らない（球へ動く）。寄るのは球が飛んでいる手で、球が届く（相手が打つ）までに寄り終える。
	// 寄りの幅はその手で飛ぶ球の速さ（config/court.ts の SHOT_PACE）で変える（書き手の指摘 2026-11-29）。柔らかい球
	// （ディンクの仲間・リセット・ドロップ・ロブ）の手は、上の寄る先まで寄る。速い球（スピードアップ・パンチなど）の手は、
	// 動く時間がないので、寄る先へ向かって、その手が始まったときの位置から FAST_COVER の幅までだけ動く。
	// 速い球の手から柔らかい球の手に戻ったら、また寄る先まで寄る。
	// 動き出しの遅れは Court.astro が付ける（ほかの人が打つ手の move。打った人の move には付かないので、打ちながら動く）。
	// 使わないとき: 1人で守る側、トランやベースラインにいる人、その手でその人の move をデータに書いたとき（書いた動きを優先）、
	// sidestep で打ちながら基本の位置へ戻る人（sidestep を優先する。外で受けた所から戻る動きなので、寄りを足すと戻りきらずに
	// 次の受けの基本の位置がずれる。寄りは次の手で、打ちも受けもしない人として付く）、
	// 2つの球が同時に飛ぶ手で向きが決まらないとき、受ける人がいない球（空いた所へ決める球、ネットにかかる球）。
	// 基本の位置: 最初は at（sidestep があっても at）。データの move で動いたら、動いた先を基本の位置にする（キッチンへ上がる、
	// 打ちながら戻るなど）。ただし、球を受ける手でキッチン付近の中を動く move（球へ寄る動き）と、sidestep の動きは、基本の位置を変えない。
	// ラリー（rally が数か true）で、データの動きだけなら最後に最初の立ち位置へ戻る人は、寄った分も含めて最後の立ち位置から始める
	// （繰り返したときに続けてラリーしているように見せる。sidestep の「最初の手で自分から打つ人」と同じ考え方）。
	// 速い球の手では少しずつしか寄らず、最後の立ち位置が最初の立ち位置しだいで変わるので、1周の最後と最初がそろうまで
	// 最初の立ち位置を最後の立ち位置に置き直して数え直す
	{
		const pointOf = (ref: string | [number, number]): [number, number] | undefined => (typeof ref === 'string' ? spotPoint(ref) : ref);
		const sidestepMoves = new Set(shots.slice(base.length));
		const sideOf = (pt: [number, number]) => pt[1] < COURT.net;
		const steps = [...new Set(shots.map((s) => s.n ?? 0))].sort((a, b) => a - b);
		const same = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.05;
		const simulate = (start: Map<string, [number, number]>) => {
			const pos = new Map(start);
			// データの動きだけで動いたときの位置（最後に最初の立ち位置へ戻るかを見る）
			const plain = new Map(start);
			const home = new Map(
				d.players.map((p) => [p.id, (p.at ? spotPoint(p.at) : undefined) ?? ([p.x ?? 0, p.y ?? 0] as [number, number])]),
			);
			const added: typeof shots = [];
			for (const n of steps) {
				const g = shots.filter((s) => (s.n ?? 0) === n);
				const strokes = g.filter((s) => s.type !== 'move');
				// この手のデータの move（と sidestep）で動いたあとの位置。球を受ける人は、動いた先で受ける
				const after = new Map(pos);
				const moved = new Set<string>();
				for (const s of g) {
					const to = s.type === 'move' && typeof s.from === 'string' ? pointOf(s.to) : undefined;
					if (!to) continue;
					after.set(s.from as string, to);
					plain.set(s.from as string, to);
					moved.add(s.from as string);
				}
				// 球の行き先の人（ネットにかかる球の行き先も含む）は寄らない
				const aimed = new Set(strokes.flatMap((s) => (typeof s.to === 'string' && ids.has(s.to) ? [s.to] : [])));
				const receiversOf = (ss: typeof strokes) => [...new Set(ss.flatMap((s) => (typeof s.to === 'string' && ids.has(s.to) && !s.miss ? [s.to] : [])))];
				const receivers = receiversOf(strokes);
				// 速い球が飛ぶ手か（球を何個も使う手は、どれか1つでも速い球なら速い手）
				const fast = strokes.some((s) => isFastShot(s.type));
				const targets: [string, [number, number]][] = [];
				for (const p of players) {
					if (strokes.length === 0 || aimed.has(p.id) || moved.has(p.id)) continue;
					const now = after.get(p.id)!;
					const mine = sideOf(now);
					const team = players.filter((q) => sideOf(after.get(q.id)!) === mine);
					if (team.length !== 2 || !team.every((q) => nearKitchen(after.get(q.id)![1]))) continue;
					const h = home.get(p.id)!;
					const out = Math.sign(h[0] - COURT.width / 2); // 自分の側のサイドラインの向き（x）
					if (!nearKitchen(h[1]) || sideOf(h) !== mine || out === 0) continue;
					// この手の球の行き先で決める。打った人は、その球が自分の打った球のときだけ（球を何個も使う手では寄らない）
					const opp = receivers.filter((r) => sideOf(after.get(r)!) !== mine);
					const own = receivers.filter((r) => sideOf(after.get(r)!) === mine);
					const hitter = strokes.some((s) => s.from === p.id);
					if (hitter && (own.length > 0 || receiversOf(strokes.filter((s) => s.from === p.id)).length !== 1)) continue;
					const middle: [number, number] = [h[0] - out * DINK_COVER.middle, h[1]];
					let target: [number, number];
					let kind: 'line' | 'middle';
					if (opp.length === 1 && own.length === 0) {
						const straight = Math.sign(after.get(opp[0])![0] - COURT.width / 2) === out;
						kind = straight ? 'line' : 'middle';
						target = straight ? [h[0] + out * DINK_COVER.line, h[1]] : middle;
					} else if (opp.length === 0 && own.length > 0) {
						kind = 'middle';
						target = middle;
					} else continue;
					// 速い球が飛ぶ手: 寄る先へ向かって、この手が始まったときの位置から FAST_COVER の幅までだけ動く
					if (fast) {
						const dx = target[0] - now[0];
						const dy = target[1] - now[1];
						const len = Math.hypot(dx, dy);
						const cap = FAST_COVER[kind];
						if (len > cap) target = [now[0] + (dx / len) * cap, now[1] + (dy / len) * cap];
					}
					if (same(target, now)) continue;
					targets.push([p.id, target]);
				}
				for (const [id, target] of targets) {
					added.push({ from: id, to: target, type: 'move', n, feed: false, afterBounce: false, fall: false } as AddedShot);
					after.set(id, target);
				}
				// 基本の位置を、この手のデータの move で更新する
				for (const s of g) {
					if (s.type !== 'move' || typeof s.from !== 'string' || sidestepMoves.has(s)) continue;
					const to = pointOf(s.to);
					const from = pos.get(s.from);
					if (!to || !from) continue;
					const toBall = strokes.some((t) => t.to === s.from) && nearKitchen(from[1]) && nearKitchen(to[1]);
					if (!toBall) home.set(s.from, to);
				}
				for (const [id, pt] of after) pos.set(id, pt);
			}
			return { added, end: pos, plain };
		};
		const start = new Map(players.map((p) => [p.id, [p.x, p.y] as [number, number]]));
		let run = simulate(start);
		if (d.rally !== false) {
			const shiftedOf = () =>
				players.filter((p) => same(run.plain.get(p.id)!, start.get(p.id)!) && !same(run.end.get(p.id)!, start.get(p.id)!));
			for (let k = 0; k < 30; k++) {
				const shifted = shiftedOf();
				if (shifted.length === 0) break;
				for (const p of shifted) start.set(p.id, run.end.get(p.id)!);
				run = simulate(start);
			}
			const left = shiftedOf();
			if (left.length > 0) console.warn(`[図の確かめ] ディンクの打ち合いの立ち位置: ${left.map((p) => p.id).join('・')} は1周の最後と最初の立ち位置がそろわない（ループで跳ぶ）`);
			for (const p of players) [p.x, p.y] = start.get(p.id)!;
		}
		shots.push(...run.added);
	}
	// 球を見送る人（letGo。config/court.ts の LET_GO）の確かめ。球の通り道に近いときに体をずらす動きは、実際に描く線（打った人のパドルの面から出る線）で
	// 決めるので、components/Court.astro の letGoMovesOf が足す
	{
		const steps = [...new Set(shots.map((s) => s.n ?? 0))];
		for (const n of steps) {
			const g = shots.filter((s) => (s.n ?? 0) === n);
			// ミスの行き先: net・out は受ける人へ向かう球（to は人）、bounce は書いた所で弾む球（to は人でない）
			for (const s of g) {
				if (!s.miss) continue;
				const toPlayer = typeof s.to === 'string' && ids.has(s.to);
				if ((s.miss === 'bounce') === toPlayer) {
					ctx.addIssue({
						code: 'custom',
						message: `コート図: miss: ${s.miss} の行き先は${s.miss === 'bounce' ? '人でない所（位置の名前・座標）' : '人'}に書く: ${String(s.from)} → ${String(s.to)}`,
					});
				}
				// 柵・コーン・マーカーに当たる球は弾まないので、「弾んでミス」にならない
				if (s.miss === 'bounce' && typeof s.to === 'string' && /^(fence|cone|marker)\./.test(s.to)) {
					ctx.addIssue({ code: 'custom', message: `コート図: miss: bounce の行き先は、コートの中の弾む所（位置の名前・座標）に書く（柵・コーン・マーカーには書かない）: ${String(s.from)} → ${s.to}` });
				}
			}
			const seen = new Set<string>();
			for (const s of g) {
				if (s.letGo === undefined) continue;
				const where = `${String(s.from)} → ${String(s.to)}`;
				if (!ids.has(s.letGo)) {
					ctx.addIssue({ code: 'custom', message: `コート図: letGo（見送る人）"${s.letGo}" は人の ID ではない: ${where}` });
					continue;
				}
				if (s.type === 'move' || s.n === undefined || (typeof s.to === 'string' && ids.has(s.to)) || (s.miss && s.miss !== 'bounce') || s.letGo === s.from) {
					ctx.addIssue({ code: 'custom', message: `コート図: letGo（見送る人）は、番号 n のある打球で、行き先が人でない球（コートに落とす球）に、打った人とは別の人を書く: ${where}` });
					continue;
				}
				if (g.some((t) => t.type === 'move' && t.from === s.letGo)) {
					ctx.addIssue({ code: 'custom', message: `コート図: 見送る人 ${s.letGo} の動きはコードが足すので、同じ手に ${s.letGo} の move を書かない: ${where}` });
					continue;
				}
				// 同じ手で2つの球を見送ると、体をずらす向きと時刻が決まらない
				if (seen.has(s.letGo)) {
					ctx.addIssue({ code: 'custom', message: `コート図: 見送る人 ${s.letGo} は、同じ手で1つの球だけを見送る（同じ手の2つの球に letGo: ${s.letGo} を書かない）: ${where}` });
					continue;
				}
				seen.add(s.letGo);
				// 見送る手は球に触らないので、同じ手で打つことも受けることもしない（パドルで球を追う・取る動きと、見送る動きがぶつかる）
				if (g.some((t) => t.type !== 'move' && (t.from === s.letGo || (t.to === s.letGo && !t.miss)))) {
					ctx.addIssue({ code: 'custom', message: `コート図: 見送る人 ${s.letGo} は、同じ手で打つ球・受ける球を書かない（見送る手は球に触らない）: ${where}` });
					continue;
				}
			}
		}
	}
	// 素手の人（paddle: none）と手で投げる球（toss）: 手で投げる球は素手の人だけが投げ、素手の人は手で投げる球だけを投げる
	// （パドルを持たないので、パドルで打つ打ち方は描けない。パドルを持った人の手投げの球出しは、dnk009 のように打ち方と fall で書く）
	{
		const bare = new Set(d.players.filter((p) => p.paddle === 'none').map((p) => p.id));
		for (const s of shots) {
			if (s.type === 'move' || typeof s.from !== 'string') continue;
			if (BARE_SHOTS.has(s.type) && !bare.has(s.from))
				ctx.addIssue({ code: 'custom', message: `コート図: 手で投げる球（toss）は、パドルを持たない人（paddle: none）だけが投げる: ${s.from}` });
			if (!BARE_SHOTS.has(s.type) && bare.has(s.from))
				ctx.addIssue({ code: 'custom', message: `コート図: パドルを持たない人（paddle: none）${s.from} は、手で投げる球（toss）だけを投げる（${s.type} は打てない）` });
			if (BARE_SHOTS.has(s.type) && s.afterBounce)
				ctx.addIssue({ code: 'custom', message: `コート図: 手で投げる球（toss）は手に乗せた球から投げるので、afterBounce は書かない: ${s.from}` });
			if (s.hand !== undefined && s.type !== 'toss')
				ctx.addIssue({ code: 'custom', message: `コート図: hand（投げる手）は、手で投げる球（toss）だけに書ける: ${s.from}（${s.type}）` });
		}
		// 両手に球を持つ人（hand を書いた手投げ）は、手投げの全部に hand を書く（書かない手投げは、どちらの手から投げるか決まらないため）
		const twoBall = new Set(shots.flatMap((s) => (s.type === 'toss' && s.hand && typeof s.from === 'string' ? [s.from] : [])));
		for (const s of shots)
			if (s.type === 'toss' && typeof s.from === 'string' && twoBall.has(s.from) && !s.hand)
				ctx.addIssue({ code: 'custom', message: `コート図: ${s.from} の手投げは、ほかの手投げに hand があるので、この手投げにも hand（right / left）を書く` });
	}
	// 判定役は打たない（サインを出すだけ）
	for (const s of shots)
		if (s.type !== 'move' && typeof s.from === 'string' && judges.has(s.from))
			ctx.addIssue({ code: 'custom', message: `コート図: 判定役 ${s.from} は打たない（球を打つ人の role を judge 以外にする）` });
	// 経由点（via）は、人の動き（move）で、人（ID）が動くときだけに書ける
	const viaList = (v: (typeof shots)[number]['via']): (string | [number, number])[] =>
		v === undefined ? [] : typeof v === 'string' || typeof v[0] === 'number' ? [v as string | [number, number]] : (v as (string | [number, number])[]);
	for (const s of shots)
		if (s.via !== undefined && (s.type !== 'move' || typeof s.from !== 'string' || !ids.has(s.from) || viaList(s.via).some((v) => typeof v === 'string' && ids.has(v))))
			ctx.addIssue({ code: 'custom', message: `コート図: via（経由点）は人の動き（type: move）で、from に人の ID を書いたときだけに書ける。via は位置の名前か座標（人の ID は書けない）: ${String(s.from)} → ${String(s.to)}` });
	// 回り道（detour）は、経由点（via）のある人の動き（move）だけに書ける。回り続ける人の動き（flow）とは一緒に書けない
	// （flow は手の長さ全体にならして動くので、縮めない・延ばすの決まりが当たらない）
	for (const s of shots)
		if (s.detour && (s.type !== 'move' || s.via === undefined || s.flow))
			ctx.addIssue({ code: 'custom', message: `コート図: detour（回り道）は、経由点 via のある人の動き（type: move）だけに書ける。flow とは一緒に書けない: ${String(s.from)} → ${String(s.to)}` });
	// 経由点を2つ以上並べるのは、回り道（detour）だけ（ほかの経由点のある動きは、経由点で一度止まる1つの折り返しのため）
	for (const s of shots)
		if (viaList(s.via).length > 1 && !s.detour)
			ctx.addIssue({ code: 'custom', message: `コート図: via に経由点を2つ以上並べられるのは、detour（回り道）の move だけ: ${String(s.from)} → ${String(s.to)}` });
	// つなぐ（glide）: 番号のある人の move だけに書ける。次の手（最後の手なら最初の手）に、同じ人の move をちょうど1つ書く。
	// つないだ先の動きは、続けてつなげない（つなぐのは2つの手まで）。回り続ける人（flow）のいる図とは一緒に書けない（手の長さの決め方が違う）。
	// コードが足す動き（sidestep の行き来・letGo）の人には書けない（足した動きがつないだ先の手に入り、ちょうど1つにならない）
	{
		const steps = [...new Set(shots.flatMap((s) => (s.n === undefined ? [] : [s.n])))].sort((a, b) => a - b);
		const sidesteps = new Set(d.players.flatMap((p) => (p.sidestep ? [p.id] : [])));
		for (const s of shots) {
			if (!s.glide) continue;
			const where = `${String(s.from)} → ${String(s.to)}`;
			if (s.type !== 'move' || typeof s.from !== 'string' || !ids.has(s.from) || s.n === undefined || s.flow) {
				ctx.addIssue({ code: 'custom', message: `コート図: glide（つなぐ）は、番号 n のある人の動き（type: move。flow でないもの）だけに書ける: ${where}` });
				continue;
			}
			if (shots.some((o) => o.flow)) ctx.addIssue({ code: 'custom', message: `コート図: glide（つなぐ）は、回り続ける人（flow）のいる図には書けない: ${where}` });
			const id = s.from;
			if (sidesteps.has(id) || shots.some((o) => o.letGo === id))
				ctx.addIssue({ code: 'custom', message: `コート図: glide（つなぐ）は、sidestep や letGo（コードが動きを足す人）には書けない: ${where}` });
			const k = steps.indexOf(s.n);
			const nextN = steps[(k + 1) % steps.length];
			const nexts = shots.filter((o) => o.type === 'move' && o.from === id && o.n === nextN);
			if (steps.length < 2 || nexts.length !== 1)
				ctx.addIssue({ code: 'custom', message: `コート図: glide（つなぐ）を書いた ${id} の手 ${s.n} の次の手 ${nextN} に、${id} の move がちょうど1つない: ${where}` });
			else if (nexts[0].glide) ctx.addIssue({ code: 'custom', message: `コート図: glide（つなぐ）でつないだ先の動き（手 ${nextN}）は、続けてつなげない: ${where}` });
		}
		// 最後の手の glide（最初の手へつなぐ）は、全員が最初の手の始まりの位置で終わる図にだけ書ける（コードレビューの指摘 2026-12-05）。
		// そうでない図は、1周のあとに最初の立ち位置へ戻す（court-anim.ts の rewind）ので、つないだ人が手の終わりで止まり、つなぐ動きにならない。
		// 人の位置は、手の順に move の行き先へ動かして数える（sidestep・ディンクの打ち合いの立ち位置でコードが足した動きも入る。
		// 見送る人の動き letGo は、行って元の所へ戻るので数えない。court-anim.ts の glideLoops と同じ 0.05ft で比べる）
		const lastN = steps[steps.length - 1];
		const lastGlides = shots.filter((s) => s.glide && s.type === 'move' && s.n === lastN);
		if (steps.length >= 2 && lastGlides.length) {
			const end = new Map(players.map((p) => [p.id, [p.x, p.y] as [number, number]]));
			const moves = shots
				.map((s, k) => ({ s, k }))
				.filter(({ s }) => s.type === 'move' && typeof s.from === 'string' && ids.has(s.from))
				.sort((a, b) => (a.s.n ?? 0) - (b.s.n ?? 0) || a.k - b.k);
			for (const { s } of moves) {
				const to = resolve(s.to, s.n);
				if (typeof to !== 'string') end.set(s.from as string, to);
			}
			const off = players.filter((p) => Math.hypot(end.get(p.id)![0] - p.x, end.get(p.id)![1] - p.y) >= 0.05);
			if (off.length)
				ctx.addIssue({
					code: 'custom',
					message: `コート図: 最後の手（${lastN}）の glide（最初の手へつなぐ）は、全員が最初の手の始まりの位置で終わる図にだけ書ける。${off.map((p) => p.id).join('・')} が最初の手の始まりの位置で終わらない: ${lastGlides.map((s) => `${String(s.from)} → ${String(s.to)}`).join('、')}`,
				});
		}
	}
	// 前の手の球が飛んでいる途中から始める手（startAt。書き手の指摘 2026-12-06。drv006）: 番号のある打球に、手ごとに1つだけ書ける。最初の手には書けない。
	// 前の手は、打球がちょうど1つで、その球は誰も受けずにコートに落ち（行き先が座標。コーン・柵・ラインマーカーに当てる球、ミス・得点・勝ちの球ではない）、
	// ネットを越える（前の手はネットを越えた所で終わり、残りの飛ぶ道をこの手で飛ばすため。court-anim.ts の tails・cut）。
	// 前の手に startAt があるとき（続けて重ねる）と、回り続ける人（flow）の図、コードが往復を作るラリー（rally: 数）、判定役のいる図には書けない（手の長さの決め方・手の終わりに出す印と合わないため）
	{
		const steps = [...new Set(shots.flatMap((s) => (s.n === undefined ? [] : [s.n])))].sort((a, b) => a - b);
		for (const s of shots) {
			if (s.startAt === undefined) continue;
			const where = `${String(s.from)} → ${String(s.to)}`;
			if (s.type === 'move' || s.n === undefined) {
				ctx.addIssue({ code: 'custom', message: `コート図: startAt（前の手の球の途中から始める）は、番号 n のある打球（move でないもの）だけに書ける: ${where}` });
				continue;
			}
			const n = s.n;
			const k = steps.indexOf(n);
			if (k <= 0) {
				ctx.addIssue({ code: 'custom', message: `コート図: startAt は最初の手には書けない（前の手がない）: ${where}` });
				continue;
			}
			if (shots.filter((o) => o.n === n && o.startAt !== undefined).length > 1)
				ctx.addIssue({ code: 'custom', message: `コート図: startAt は、1つの手の打球のうち1つだけに書く（手 ${n}）: ${where}` });
			if (typeof d.rally === 'number' || shots.some((o) => o.flow) || judges.size > 0)
				ctx.addIssue({ code: 'custom', message: `コート図: startAt は、rally が数の図・回り続ける人（flow）のいる図・判定役のいる図には書けない: ${where}` });
			const prevN = steps[k - 1];
			const prevHits = shots.filter((o) => o.n === prevN && o.type !== 'move');
			const prev = prevHits[0];
			if (prevHits.length !== 1 || !prev) {
				ctx.addIssue({ code: 'custom', message: `コート図: startAt を書いた手 ${n} の前の手 ${prevN} には、打球をちょうど1つ書く: ${where}` });
				continue;
			}
			// 続けて重ねない（前の手も途中から始まると、前の手の終わりに、さらに前の手の球の続きが飛び終わっていないことがある）
			if (prev.startAt !== undefined)
				ctx.addIssue({ code: 'custom', message: `コート図: startAt を書いた手 ${n} の前の手 ${prevN} にも startAt がある。続けて重ねられない: ${where}` });
			const to = resolve(prev.to, prev.n);
			const special = typeof prev.to === 'string' && /^(cone|fence|marker)\./.test(prev.to);
			if (typeof to === 'string' || special || prev.miss || prev.point || prev.win || prev.takeCone !== undefined || prev.letGo !== undefined) {
				ctx.addIssue({
					code: 'custom',
					message: `コート図: startAt を書いた手 ${n} の前の手 ${prevN} の球は、誰も受けずにコートに落ちる球（行き先が座標）にする（コーン・柵・ラインマーカーに当てる球、ミス・得点・勝ち・見送る球にはしない）: ${String(prev.from)} → ${String(prev.to)}`,
				});
				continue;
			}
			// 前の手の人の動きは、打った人が打ちながら動くもの（サーブのあと下がるなど）だけにする（コードレビューの指摘 2026-12-06）。
			// 前の手はネットを越えた所で終わるので、動きもそこまでに縮める（court-anim.ts の span）。次の動きは縮められない・縮めると合わない:
			// 回り道（detour。人のふつうの速さで動く決まり）、つなぐ動き（glide）とつないだ先の動き（手の切れ目をまたいで同じ速さで動く）、
			// ほかの人の動き（反応の遅れ reactionMs のあとに動き出すので、ネットを越えるまでに動く時間がほとんど残らない。
			// コードが足す寄り・sidestep の行き来も入る）。見送る人のすばやい動き（quick）は、上の letGo で止めてある
			const prevGlides = new Set(
				shots.flatMap((o) => (o.type === 'move' && o.glide && typeof o.from === 'string' && o.n !== undefined && steps[(steps.indexOf(o.n) + 1) % steps.length] === prevN ? [o.from] : [])),
			);
			for (const m of shots.filter((o) => o.type === 'move' && o.n === prevN)) {
				const why = m.detour
					? '回り道（detour）'
					: m.glide || (typeof m.from === 'string' && prevGlides.has(m.from))
						? 'つなぐ動き（glide）・つないだ先の動き'
						: m.from !== prev.from
							? `打った ${String(prev.from)} でない人の動き（反応の遅れのあとに動く。コードが足す寄り・sidestep の行き来も入る）`
							: undefined;
				if (why)
					ctx.addIssue({
						code: 'custom',
						message: `コート図: startAt を書いた手 ${n} の前の手 ${prevN} には、${why}を書けない（前の手はネットを越えた所で終わり、動きもそこまでに縮めるため）: ${String(m.from)} → ${String(m.to)}`,
					});
			}
			// 前の手の球を打つ人の、その手の位置（前の手より前の move の行き先へ、手の順に動かして数える）
			const at = new Map(players.map((p) => [p.id, [p.x, p.y] as [number, number]]));
			for (const m of shots.filter((o) => o.type === 'move' && typeof o.from === 'string' && ids.has(o.from) && (o.n ?? 0) < prevN).sort((a, b) => (a.n ?? 0) - (b.n ?? 0))) {
				const p = resolve(m.to, m.n);
				if (typeof p !== 'string') at.set(m.from as string, p);
			}
			const from = typeof prev.from === 'string' ? at.get(prev.from) : prev.from;
			if (!from || (from[1] - COURT.net) * (to[1] - COURT.net) >= 0)
				ctx.addIssue({ code: 'custom', message: `コート図: startAt: net を書いた手 ${n} の前の手 ${prevN} の球が、ネットを越えない: ${String(prev.from)} → ${String(prev.to)}` });
		}
	}
	// 回り続ける人の動き（flow）は、人（ID）の move だけに書ける。書いた人は、番号のある全部の手に1つずつ flow の move を書く
	// （書かない手で止まると、止まらずに回り続ける決まりにならない。書き手が決めた 2026-12-05。drv005）
	{
		const steps = [...new Set(shots.flatMap((s) => (s.n === undefined ? [] : [s.n])))];
		const flowers = new Set<string>();
		for (const s of shots) {
			if (!s.flow) continue;
			if (s.type !== 'move' || typeof s.from !== 'string' || !ids.has(s.from) || s.n === undefined)
				ctx.addIssue({ code: 'custom', message: `コート図: flow（回り続ける）は、番号 n のある人の動き（type: move）で、from に人の ID を書いたときだけに書ける: ${String(s.from)} → ${String(s.to)}` });
			else flowers.add(s.from);
		}
		// コードが足す動きも、回り続ける人には足せない（足した動きは flow でないので、その手で止まる。コードレビューの指摘 2026-12-05）:
		// 受けるときの位置（sidestep）の行き来と、見送る人（letGo）が体をずらす動き（components/Court.astro の letGoMovesOf）
		for (const p of d.players)
			if (p.sidestep && flowers.has(p.id))
				ctx.addIssue({ code: 'custom', message: `コート図: 回り続ける人 ${p.id} に sidestep は書けない（sidestep の行き来の動きはコードが足すので、回り続ける動きが止まる）` });
		for (const s of shots)
			if (s.letGo !== undefined && flowers.has(s.letGo))
				ctx.addIssue({ code: 'custom', message: `コート図: 回り続ける人 ${s.letGo} を letGo（見送る人）にはできない（見送る人が体をずらす動きはコードが足すので、回り続ける動きが止まる）: ${String(s.from)} → ${String(s.to)}` });
		for (const id of flowers)
			for (const n of steps) {
				const count = shots.filter((s) => s.flow && s.from === id && s.n === n).length;
				const other = shots.some((s) => s.type === 'move' && !s.flow && s.from === id && s.n === n);
				if (count !== 1 || other)
					ctx.addIssue({ code: 'custom', message: `コート図: 回り続ける人 ${id} の手 ${n} に、flow の move がちょうど1つない（回り続ける人は、全部の手に1つずつ flow の move を書く。flow でない move は書かない）` });
			}
	}
	// 即勝ち（win）は、勝った組を point から決めるので、point と一緒に書く（ないと勝ちの表示が出ないので、ビルドを止める）
	for (const s of shots)
		if (s.win && !s.point)
			ctx.addIssue({ code: 'custom', message: `コート図: 即勝ち（win: true）の球に point（点を取った人）がない: ${String(s.from)} → ${String(s.to)}。win は point と一緒に書く` });
	// スピードアップやカウンター（パンチボレー）を受けて打つリセットは、腰より上の球を取る（書き手と決めた規則）。hit を書いたときはそのまま
	const ordered = [...shots].filter((s) => s.type !== 'move').sort((a, b) => (a.n ?? 0) - (b.n ?? 0));
	for (const s of ordered) {
		if ((s.type !== 'reset' && s.type !== 'resetTrap') || s.hit) continue;
		const before = ordered.filter((t) => (t.n ?? 0) < (s.n ?? 0) && t.to === s.from).pop();
		if (before && (before.type === 'speedup' || before.type === 'punch' || before.type === 'doubleBackhand')) s.hit = 'waist';
	}
	// 腰より上で打つリセットは、弾ませずに取る（書き手と決めた 2026-12-02。rst011）。横から見た図では、パドルの先を下へ向けず、横か少し上に向けて
	// 取る形（config/court.ts の keyPoses の reset:high）で描く。この形は打つ高さだけで選ぶので、弾んだ球を腰より上で打つリセットを書くと、
	// 弾んだ球をすくう形（先を下げる形）にならない。そのときはビルドを止めて、どちらの形にするかを決めてもらう
	for (const s of ordered) {
		if ((s.type !== 'reset' && s.type !== 'resetTrap') || !s.hit || heightLevels[s.hit].ft <= WAIST_FT) continue;
		// この人に来る球（前の手。書いた手のままのラリーなら、最初の手は最後の手の球）
		const toMe = ordered.filter((t) => t.to === s.from && t !== s);
		const before = toMe.filter((t) => (t.n ?? 0) < (s.n ?? 0)).pop() ?? (d.rally === true ? toMe.filter((t) => (t.n ?? 0) > (s.n ?? 0)).pop() : undefined);
		const bounced = (before !== undefined && (before.bounce === 'front' || Array.isArray(before.bounce) || ((before.type === 'serve' || before.type === 'return') && before.bounce !== false))) || (s.afterBounce && !s.feed && s.type === 'reset');
		if (bounced)
			ctx.addIssue({
				code: 'custom',
				message: `コート図: ${String(s.from)} のリセット（hit: ${s.hit}）は、弾んだ球を腰より上で打つ。腰より上のリセットは弾ませずに取る形（パドルの先は横か少し上）で描くので、弾んだ球なら腰より下の hit を書く`,
			});
	}
	/**
	 * 判定役のサイン（書き手 2026-12-02。rtn002。config/court.ts の JUDGE_POSES）: 判定役がいて、ラインマーカーがある図で、ラインマーカーの側
	 * （ネットの同じ側）に落ちる球（行き先が人ではない球）と、コの字の柵に当たる球に付ける。柵に当たる → out、ラインマーカーとベースラインの間で弾む → good、
	 * ラインマーカーよりネットの側で弾む → short。データには書かない
	 */
	const callOf = (s: (typeof shots)[number], to: string | [number, number], fenceHit: boolean): JudgeCall | undefined => {
		if (judges.size === 0 || levelMarkers.length === 0 || s.type === 'move' || s.miss || typeof to === 'string') return undefined;
		if (fenceHit) return 'out';
		const m = levelMarkers.find((g) => g.y < COURT.net === to[1] < COURT.net);
		if (!m) return undefined;
		return Math.abs(to[1] - m.baseline) <= Math.abs(m.y - m.baseline) ? 'good' : 'short';
	};
	/**
	 * 均等に並べる列のコーンが、ほかのコーンと重ならないか（間隔が三角の大きさ CONE.size より狭くないか）。最初の並びと、移すたびに見る
	 */
	const rowsOverlap = (lay: ConeLayout) => {
		const pts = layoutPoints(lay);
		const inRow = new Set([...lay.rows.values()].flatMap((r) => r.ks));
		return pts.some((a, i) => pts.some((b, j) => j > i && (inRow.has(i) || inRow.has(j)) && Math.hypot(a[0] - b[0], a[1] - b[1]) < CONE.size));
	};
	if (rowsOverlap(firstLayout)) ctx.addIssue({ code: 'custom', message: 'コート図: 均等に並べるコーンの列が、ほかのコーンと重なる（1つの列は9つまで）' });
	/**
	 * 当たったコーンを移す球（takeCone）の、移したあとの全部のコーンの位置（coneAfter）。コーンに当てる球（to: cone.N）だけに書ける。
	 * 移す先が位置の名前なら、その手の時点でほかのコーンと重ならない所（三角の大きさ CONE.size より離れた所）にする。
	 * 均等に並べる列の名前なら、その列の端に加わり、列は並び直す（重なる数になるとビルドを止める）
	 */
	const coneAfterOf = (s: (typeof shots)[number]): [number, number][] | undefined => {
		if (s.takeCone === undefined) return undefined;
		const k = coneOf(s.to);
		if (k === undefined || s.type === 'move') {
			ctx.addIssue({ code: 'custom', message: `コート図: takeCone（当たったコーンを移す先）は、コーンに当てる球（to: cone.1 など）だけに書ける: ${String(s.from)} → ${String(s.to)}` });
			return undefined;
		}
		const row = coneRowOf(s.takeCone);
		const pt = row ? undefined : spotPoint(s.takeCone, { place: true });
		if (!row && !pt) {
			ctx.addIssue({ code: 'custom', message: `コート図: takeCone "${s.takeCone}" はコーンの置き場所の名前ではない（例: near-center-kitchenEdge、均等に並べる列は near-leftRow-kitchenEdge）` });
			return undefined;
		}
		if (s.n === undefined) {
			ctx.addIssue({ code: 'custom', message: `コート図: takeCone を書く図では、打球に番号 n を付ける（移したあとの並びを手ごとに決めるため）` });
			return undefined;
		}
		const order = takeShots();
		const before = layoutAfter(order.slice(0, order.indexOf(s)));
		if (row && before.rows.get(row.key)?.ks.includes(k))
			ctx.addIssue({ code: 'custom', message: `コート図: takeCone "${s.takeCone}" は、当たったコーンが今ある列。相手の側の列に移す` });
		if (pt) {
			const at = layoutPoints(before);
			if (at.some((q, j) => Math.hypot(q[0] - pt[0], q[1] - pt[1]) < (j === k ? 1e-6 : CONE.size)))
				ctx.addIssue({ code: 'custom', message: `コート図: takeCone "${s.takeCone}" には、その手の時点で別のコーンがある（か、当たったコーンと同じ所）。空いている所に移す` });
		}
		const after = layoutAfter(order.slice(0, order.indexOf(s) + 1));
		if (rowsOverlap(after)) ctx.addIssue({ code: 'custom', message: `コート図: takeCone "${s.takeCone}" で、均等に並べるコーンの列が、ほかのコーンと重なる（1つの列は9つまで）` });
		return layoutPoints(after);
	};
	return {
		...d,
		players,
		lineMarkers: markers.map((g) => g.segment),
		// cone: 当てるコーンの番号（0 から）。球はコーンの所で止まり、着いた瞬間にコーンが光る（Court.astro・CourtFrame.astro）
		// fenceHit: コの字の柵に当たって止まる球（弾まない。止まる高さは FENCE_BACK.hitFt。components/Court.astro）。call: 判定役のサイン
		// coneAfter: 当たったコーンを移したあと（takeCone）の、全部のコーンの位置（均等に並べる列は並び直したあと。Court.astro が手ごとのコーンの位置を決め、court-anim.ts が動かす）
		shots: shots.map((s) => {
			const to = resolve(s.to, s.n);
			const fenceHit = s.type !== 'move' && typeof s.to === 'string' && /^fence\.\w+$/.test(s.to) && !['fence.corner', 'fence.inside'].includes(s.to);
			// 経由点: via は最初の1つ（今までどおり）、vias は並べた全部（回り道の曲線。components/Court.astro の detourMoveOf）
			const vias = viaList(s.via).map((v) => resolve(v));
			return { ...s, from: resolve(s.from), to, via: vias[0], vias: vias.length ? vias : undefined, cone: coneOf(s.to), coneAfter: coneAfterOf(s), fenceHit, bounce: fenceHit ? (false as const) : s.bounce, call: callOf(s, to, fenceHit) };
		}),
		fences: [...(fence?.segments ?? []), ...d.fences],
		cones,
	};
});
export type Diagram = z.infer<typeof diagram>;

/** もしもの場面: 基本の図とは別に、「もし〜が来たら、こうする」を短い図で見せる */
const situation = z.object({
	/** 見出し（決まった形はない。「もし〜 → 〜」でも、ふつうの文でもよい。書き手と決めた 2026-11-28） */
	title: z.string(),
	diagram,
});

/**
 * 派生形: 同じドリルの、そのまま練習できる形の1つ（1段だけ。ボタン1つ＝1つの形。書き手と決めた 2026-12-02）。
 * 書いた項目だけ本体の内容を上書きする（探す順は「派生形 → 本体」。src/lib/drill-variants.ts）
 */
const variant = z.object({
	/** URLで使う派生形キー（例: rst003.ankle の ankle） */
	key: z.string().regex(/^[a-z0-9]+$/),
	name: z.string(),
	/** 図（アニメーション）はこの派生形で描いている。派生形があるドリルでは、ちょうど1つに付ける */
	default: z.boolean().default(false),
	/** 想定する試合の場面・その場面でやりたいこと・練習の目的も、派生形ごとに上書きできる（始め方が違う 7/11 など、場面が変わる派生形のため） */
	scene: z.string().optional(),
	purpose: z.string().optional(),
	focus: z.string().optional(),
	setup: z.string().optional(),
	feed: z.string().optional(),
	steps: z.array(z.string()).optional(),
	points: z.array(z.string()).max(5).optional(),
	diagram: diagram.optional(),
	/** もしもの場面。書いたら、この派生形では本体のもしもの場面の代わりにこれを出す */
	situations: z.array(situation).optional(),
	note: z.string().optional(),
});

/** 派生形の数の上限（書き手と決めた 2026-12-02 に4つ、2026-12-06 に5つへ。ボタンが入らないときは次の段へ折り返す） */
const MAX_VARIANTS = 5;

const drill = z.object({
	/** ドリルID: カテゴリ3文字 + 3桁（例: dnk001） */
	id: z.string().regex(/^[a-z0-9]{3}\d{3}$/),
	category: z.enum(categoryCodes),
	/**
	 * サブカテゴリ: メインのカテゴリ（ID の頭・フォルダ・サイドバーの場所）のほかに、このドリルで練習するカテゴリ（いくつでも）。
	 * ドリルのページの印、ビルダーのカテゴリの絞り込み、ドリル一覧のくわしく表示のカードの札に出す。サイドバーと、ドリル一覧のカテゴリの並びには出さない
	 * （書き手と決めた。ドリル一覧の「ほかのカテゴリから」の枠は 2026-12-04 にやめた）
	 */
	subCategories: z.array(z.enum(categoryCodes)).default([]),
	/** 別名・旧称（検索用） */
	aliases: z.array(z.string()).default([]),
	/**
	 * 人数（1組の人数）の上書き。ふつうは書かない（メインの図 diagram.players の人数をコードが数える。src/lib/drill-people.ts）。
	 * 図と違う人数でもできるドリルだけ、`people: 4`、または範囲 `people: [3, 4]`（3〜4人）と書く。ドリルのページの印とドリル一覧・ビルダーの人数の絞り込みに使う
	 */
	people: z.union([z.number().int().min(1).max(8), z.tuple([z.number().int().min(1).max(8), z.number().int().min(1).max(8)])]).optional(),
	/** 場面: このドリルが想定する試合の場面（何が起きていて、何が困るか）。目的の前に出す */
	scene: z.string(),
	purpose: z.string(),
	/** 練習の目的（見出し）: 同じ場面のドリルの中で、この練習で特に取り組むこと（1文）。purpose は「その場面でやりたいこと」 */
	focus: z.string(),
	setup: z.string(),
	feed: z.string(),
	steps: z.array(z.string()).min(1),
	points: z.array(z.string()).max(5).default([]),
	diagram: diagram.optional(),
	/**
	 * もしもの場面: 基本の図（ラリーを続ける形）とは別に、「もし〜が来たら、こうする」を短い図で見せる。
	 * 基本の図に混ぜると、ラリーの続きなのか別の場面なのかが分かりにくいため、切り離して図の下に出す（書き手と決めた 2026-11-28）
	 */
	situations: z.array(situation).default([]),
	variants: z
		.array(variant)
		.max(MAX_VARIANTS, { message: `派生形は ${MAX_VARIANTS} つまで（超えるときは別のドリルにする。add-drill の「ドリルの分け方」）` })
		.default([]),
	/** ビルダーでこのドリルを足したときの初期値（何分×何セット）。その日の実際の時間はメニューの URL が持つ。ドリルのページには出さない */
	builderDefault: z.object({ min: z.number(), sets: z.number().int() }).optional(),
	notes: z.string().optional(),
	/**
	 * 関連リンク: このドリルの元になった動画や投稿（YouTube・Instagram など）。
	 * 練習する人が、サイトの説明だけでは分かりにくいときに見て理解を深めるためのもの。公開されているものだけを載せる
	 */
	links: z.array(z.object({ title: z.string(), url: z.string().url() })).default([]),
}).refine((d) => !d.subCategories.includes(d.category) && new Set(d.subCategories).size === d.subCategories.length, {
	message: 'サブカテゴリにはメインのカテゴリと同じものや、同じものを2回書かない',
	path: ['subCategories'],
}).refine((d) => !Array.isArray(d.people) || d.people[0] < d.people[1], {
	message: '人数の範囲 people: [最小, 最大] は、最小が最大より小さくなるように書く（同じ人数なら people: 4 と書く）',
	path: ['people'],
}).refine((d) => d.variants.length === 0 || d.variants.filter((v) => v.default).length === 1, {
	message: '派生形があるときは、図で描いている派生形（default: true）をちょうど1つ決める',
	path: ['variants'],
});

export type Drill = z.infer<typeof drill>;

export const collections = {
	docs: defineCollection({
		loader: docsLoader(),
		schema: docsSchema({ extend: z.object({ drill: drill.optional() }) }),
	}),
};
