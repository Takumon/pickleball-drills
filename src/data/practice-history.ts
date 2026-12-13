/**
 * 練習の記録（/history/ と月ごとの /history/YYYY-MM/。src/pages/history/）のデータ。練馬ピックルの練習会で、書き手が事前に送った練習メニューを、
 * サイトのドリルに置き換えたもの（書き手が決めた 2026-12-03）。
 *
 * 載せてよいのは、開催日・練習の長さ（時間数）・面数・人数・メニューの中身だけ（AGENTS.md の例外、docs/principles.md の「公開しない情報」）。
 * 会場・開始と終わりの時刻・参加者・イベントの URL や ID は、ここにもコメントにも書かない。
 *
 * 置き換えの決まり:
 * - 材料の行は、同じ練習のドリル（ID と派生形）に置き換える。同じ練習だと言い切れない行は、自由記述の行（note）にして文字だけで出す。
 * - 材料に派生形の指定がない行は、既定の派生形（図で描いている派生形）にする。
 * - 材料の補足の行（練習の決まり）は載せない。決まりはドリルのページにまとまっているため（書き手の指摘 2026-12-03）。
 * - 書き手が投稿したメニューを置き換えた回の「のこりの時間はゲーム」は、分を付けない自由記述にする（材料の目安は「約N分」として文に入れる）。
 *   合計が練習の長さを超えないようにするため。これから組む予定の回は、practice-menu スキルの決まりで、最後のゲームに分を付け、片付けの前に「バッファ（球拾い・説明）」の行（分付き）を入れて、合計を練習の長さちょうどにする（書き手の指示 2026-12-13）。
 * - 実際にやった内容に直した回は、ゲームにも分を付け、予定どおりに進まず空いた時間を「バッファ（理由）」の行（分付き）で書いて、
 *   合計を練習の長さちょうどにする（書き手の指示 2026-12-13。12/12 前半）。「バッファ」の行は、見出しのまとまりに入れない（src/lib/menu.ts の isStandalone）。
 * - メニューの total は練習の長さ（hours × 60）。ページで付ける（ここには書かない）。
 *
 * 並びは新しい順。同じ日に2回あるときは、後半を上に置く。ビルドのときに validateHistory で確かめる。
 *
 * 回の id（ページの中のリンク /history/#<id>。書き手が決めた 2026-12-03）は、ここには書かず sessionIds で作る:
 * - 日付だけ（2026-12-10）。同じ日の2回目から -2・-3 を足す（その日の何回目かは、part の違う回を古い順に数える）。
 * - レベルで分けた回は、level.id を後ろに足す（2026-12-10-mid、2回目なら 2026-12-10-2-adv）。同じ時間帯にレベルで分けた回は、同じ part にして level だけ変える。
 * - 一度配った id は変えない（共有されたリンクが切れるため）。回は古い順に足していくので、あとから同じ日の前の回を足すことはない。足すときは、前からある回の id が変わらないかを確かめる。
 * - id が重なったらビルドを止める。
 * - 回の id は、共有用の短い URL（/m/<id>/。src/pages/m/[id].astro）にも使う。「動く図でやり方を見る」はこの URL へ行き、練習メニューのページへ移る。
 */
import { parseMenu, menuToQuery, totalMinutes, type Menu, type MenuItem } from '../lib/menu';

export interface PracticeSession {
	/** 開催日（YYYY-MM-DD） */
	date: string;
	/** 同じ日に2回あるときだけ、前半か後半か（時刻は書かない） */
	part?: '前半' | '後半';
	/** レベルで分けた回だけ。id は回の id の後ろに足す印（英小文字。例: mid・adv）、label はページに出す名前（例: 中級） */
	level?: { id: string; label: string };
	/** 練習の長さ（時間） */
	hours: number;
	/** 面数。分からないときは null（ページに出さない） */
	courts: number | null;
	/** 人数（ページでは「N人」。「約」は付けない。書き手が決めた 2026-12-13）。分からないときは null（ページに出さない） */
	people: number | null;
	/** 練習メニュー（total はページで hours から付ける） */
	menu: Omit<Menu, 'total'>;
}

const h = (text: string): MenuItem => ({ kind: 'heading', text });
const b = (min: number): MenuItem => ({ kind: 'break', min });
/** 自由記述。分を付けない行は合計に入らない */
const x = (text: string, min?: number): MenuItem => ({ kind: 'note', text, min });
/** ドリル。id は「ID」か「ID.派生形」 */
const d = (key: string, min: number, sets: number): MenuItem => {
	const [id, variant] = key.split('.');
	return { kind: 'drill', id, variant, min, sets };
};

/** ほとんどの回で最初にやるアップ（ストレートディンク・クロスディンク・ボレスト） */
const UP: MenuItem[] = [h('アップ'), d('dnk001', 1, 5), d('dnk003', 2, 5), d('drv001', 2, 5)];

export const PRACTICE_HISTORY: PracticeSession[] = [
	{
		date: '2026-12-28',
		hours: 3,
		courts: 3,
		people: 14,
		menu: {
			// 参加者の希望（サーブから4thまでのパターン練習）から決めた（書き手の指示 2026-12-13）。4人以上で回す形。2人だけのときの形は書き手に別に見せる
			theme: 'サーブから4thまでを、決めたパターンで打つ',
			aim: [
				'試合の最初の4球は、毎回同じ流れで来る。打つ形を決めておけば、迷わずに打てる',
				'サーブとリターンは深く、3rdと4thは浮かせずに返して、キッチンへ上がる',
				// 「詰まったらドロップ」は drv006 の中だけの打ち方なので、3rd の原則として書かない（書き手の指摘 2026-12-13）
				'3rdはドロップで前へ上がるのが基本。打ちやすい球や、走っている相手には、ドライブで攻める',
			],
			aimHow: '判断',
			items: [
				x('設営', 10),
				...UP,
				b(2),
				h('パターン① 基礎（深いリターン・3rd）'),
				d('rtn001', 2, 5),
				d('drp003', 2, 5),
				d('drv006', 2, 5),
				h('パターン② 応用（4th）'),
				d('4th013', 2, 5),
				h('パターン③ 実戦形式（サーブから）'),
				d('4th005', 2, 5),
				b(2),
				h('パターン④ 対戦形式'),
				// 3rdのクロスドロップ版のあとに、リターン側がスタッキングして3rdがストレートのストロークになる版を順にやる（書き手の指示 2026-12-13）
				d('gam002', 2, 5),
				d('gam002.stack', 2, 5),
				b(2),
				x('ゲーム', 39),
				x('バッファ（球拾い・説明）', 20),
				x('片付け', 10),
			],
		},
	},
	{
		date: '2026-12-24',
		hours: 3,
		courts: 3,
		people: 14,
		menu: {
			theme: '左右に振られても、追いついて体の前で打つ',
			// 今回のねらい（なぜ・目標・3つ目。practice-menu スキルの決まり。書き手の指示で私が書いた 2026-12-13）
			aim: [
				'体の横や後ろで打つと、球が浮きやすい。体の前で打てれば、振られても浮かせずに返せる',
				'振られた球に追いついて体の前で打ち、打ったらすぐ元の位置へ戻る',
				'足を交差させず、サイドステップで動く。相手が打つ瞬間は止まって構える',
			],
			aimHow: '動き方',
			items: [
				x('設営', 10),
				...UP,
				b(5),
				h('フットワーク① キッチン（サイドステップ）'),
				d('ftw001', 1, 5),
				d('dnk017', 2, 5),
				d('dnk017.sbh', 2, 5),
				d('dnk017.cfh', 2, 5),
				b(5),
				h('フットワーク② キッチン（クロス・揺さぶり）'),
				d('dnk015', 2, 5),
				d('dnk015.bh', 2, 5),
				d('dnk012', 2, 5),
				b(5),
				// 前後に動く lob010・rst008 はテーマ（左右）から外れ、球出しだけで球拾いも増えるので、バッファのために外した（書き手の指示 2026-12-13）
				h('フットワーク③ ベースライン・トラン'),
				d('drv002', 2, 5),
				d('rst003.side', 2, 5),
				// 書き手が最後のゲーム形式の代わりに入れた（2026-12-06）。その場で打つのでテーマ（左右）から少し外れるが、書き手が残すと決めた（2026-12-13）
				d('rst004.smash', 2, 5),
				// 予定の回にも、球拾い・説明・休憩の延びの分を最初からとっておく（書き手の指示 2026-12-13。12/10 の参考値）
				x('バッファ（球拾い・説明）', 25),
				x('片付け', 10),
			],
		},
	},
	{
		date: '2026-12-17',
		hours: 3,
		courts: 3,
		people: 15,
		menu: {
			theme: 'ボレーの打ち合いで、打ち負けない',
			// 今回のねらい（なぜ・目標・3つ目。practice-menu スキルの決まり。書き手の指示で私が書いた 2026-12-13）
			aim: [
				'ボレーの打ち合いは、先に球を浮かせたほうが決められる',
				'速い球は浮かせずに止めて返し、腰より上の球は強く打ち返す',
				'大きく振らず、体の前で面を作る。速い球ほど振らずに当てる',
			],
			items: [
				x('設営', 10),
				...UP,
				b(2),
				h('ボレー① 基礎'),
				d('vly001', 1, 5),
				d('vly001.bh', 1, 5),
				d('vly010', 1, 5),
				d('vly010.bh', 1, 5),
				d('vly002', 2, 5),
				d('vly002.bh', 2, 5),
				b(2),
				h('ボレー② ブロック・強いボレー'),
				d('vly004.fh', 2, 5),
				d('vly004.bh', 2, 5),
				// フォアとバックを混ぜる vly004・vly007 は、③の速めのボレーボレーと勝負で混ざるので、バッファのために外した（球出しだけで球拾いも増える。書き手の指示 2026-12-13）
				d('vly007.fh', 2, 5),
				d('vly007.bh', 2, 5),
				b(2),
				h('ボレー③ 速めのボレー・勝負'),
				d('vly011', 2, 5),
				d('vly012', 19, 1),
				// 予定の回にも、球拾い・説明・休憩の延びの分を最初からとっておく（書き手の指示 2026-12-13。12/10 の参考値）
				x('バッファ（球拾い・説明）', 20),
				x('片付け', 10),
			],
		},
	},
	{
		date: '2026-12-12',
		part: '後半',
		hours: 2,
		courts: 1,
		people: 4, // 予定は3人。急に1人増えて4人になった（書き手の指摘 2026-12-13）
		menu: {
			theme: '3rdドロップを4thで浮かせずに返す',
			items: [
				// 実際にやった内容（書き手の指摘 2026-12-13）。場所が移って設営が入った。アップはストレートディンク勝負だけ（クロスディンク勝負・ボレストは省いた）
				x('設営', 10),
				h('アップ'),
				d('dnk001', 1, 5),
				b(2),
				h('4th① 基礎'),
				d('4th008', 2, 5),
				d('4th008.bh', 2, 5),
				h('4th② 応用'),
				d('4th010', 2, 5),
				d('4th012', 2, 5),
				h('4th③ 実戦形式'),
				d('4th013', 2, 5),
				b(2),
				h('4th④ 対戦形式'),
				d('gam002', 2, 5),
				d('gam002.stroke', 2, 5),
				// サーブ1人対リターン2人 勝負（gam013）は省いた。合計を練習の長さちょうどにするため、空いた時間を「バッファ」の行で書く（12/12 前半と同じ決まり）
				// 前のほう（基礎・応用）の球出しが中心のドリルで球が散らかり、拾う時間がかかって間延びした（書き手の振り返り 2026-12-13）
				x('バッファ（球拾い）', 21),
				x('片付け', 10),
			],
		},
	},
	{
		date: '2026-12-12',
		part: '前半',
		hours: 4,
		courts: 2,
		// 予定は約10人。実際は2面で8人（1面4人で抜ける人がいない）だった（書き手 2026-12-13）
		people: 8,
		menu: {
			theme: '3rdドロップでキッチンに上がる',
			// 実際にやった内容に直した（書き手 2026-12-13）。1面4人で抜ける人がいないため、ドリルのあいだに休む時間がなく、休憩を多めに入れて、予定の後ろのほうはできなかった
			items: [
				x('設営', 10),
				...UP,
				b(5),
				h('3rdドロップ① 基礎'),
				d('drp001', 2, 5),
				d('drp001.bh', 2, 5),
				b(5),
				h('3rdドロップ② 応用'),
				// フォアとバックを2分×5ずつやった（スピンは決めない）。drp002 にはフォア・バックの派生形がないので、1行の2分×10にまとめた。
				// 名前には既定の派生形の「スライス」が付くが、書き手が受け入れた（2026-12-13）
				d('drp002', 2, 10),
				b(5),
				h('3rdドロップ③ 実戦形式'),
				d('drp003', 2, 5),
				d('drp003.return', 2, 5),
				b(5),
				h('3rdドロップ③ 実戦形式（サーブから）'),
				d('drp003.serve', 2, 5),
				h('3rdドロップ④ 対戦形式（1対1）'),
				d('gam005.drop', 2, 5),
				// 予定どおりに進まず空いた時間（ドロップの球出しで球拾いに時間がかかり、1面4人で抜ける人がいないので休憩が長くなった。休憩は1回5分。書き手の振り返り 2026-12-13）。
				// 合計が練習の長さ（240分）ちょうどになる分にした
				x('バッファ（球拾い・長めの休憩）', 55),
				x('ゲーム', 40),
				x('片付け', 10),
			],
		},
	},
	{
		date: '2026-12-10',
		hours: 3,
		courts: 3,
		people: 15,
		menu: {
			theme: '守りのディンクで粘って、崩れた形を立て直す',
			// 今回のねらい（練習の場で説明に時間がかかったことを、書き手の振り返りから書いた。2026-12-13）
			aim: [
				'守りのディンクは、相手に打たせずに返し、ラリーを続けるために打つ',
				'ミスをしないこと。浮かせずに、相手のキッチンに確実に落とす',
				'手首や肘を使わず、トップスピンもかけない。ミスしにくい打ち方で返す',
			],
			items: [
				x('設営', 10),
				...UP,
				b(2),
				h('ディンク① 基礎'),
				d('dnk011', 1, 5),
				d('dnk011.bh', 1, 5),
				d('dnk004', 2, 5),
				d('dnk004.bh', 2, 5),
				h('ディンク② 応用'),
				d('dnk009', 2, 5),
				d('dnk006', 2, 5),
				b(2),
				h('ディンク③ 実戦形式'),
				d('dnk012', 2, 5),
				// 実際にやった内容（書き手の指摘 2026-12-13）: ③ のクロスディンクラリー（dnk007）、④ の2本と、そのあとの休憩はやらなかった。
				// 合計を練習の長さちょうどにするため、空いた時間を「バッファ」の行で書く（12/12 と同じ決まり）
				// ゲームは約50分取った。残りの約20分は、ちょっとした球拾いと説明の時間（書き手の振り返り 2026-12-13）
				x('バッファ（球拾い・説明）', 21),
				x('ゲーム', 50),
				x('片付け', 10),
			],
		},
	},
	{
		date: '2026-12-03',
		hours: 3,
		courts: 3,
		people: 15,
		menu: {
			items: [
				...UP,
				b(2),
				h('リターン'),
				d('rtn001', 2, 5),
				d('gam002', 10, 1),
				h('ゲーム形式'),
				d('gam003.kitchen', 15, 1),
				d('gam003', 15, 1),
				d('gam006', 15, 1),
				b(2),
				x('ゲーム', 76),
				x('片付け', 10),
			],
		},
	},
	{
		date: '2026-11-26',
		hours: 3,
		courts: 3,
		people: 15,
		menu: {
			items: [
				...UP,
				b(2),
				h('ドロップでキッチンに上がる'),
				d('drp002', 2, 5),
				d('drp002', 2, 5),
				d('drp002.roll', 2, 5),
				d('drp006', 2, 5),
				d('drp007.drive', 2, 5),
				b(2),
				h('バックハンドリターンでキッチンに上がる'),
				d('drv003', 2, 5),
				d('rtn001.bh', 2, 5),
				d('gam005', 2, 5),
				d('gam002', 2, 5),
				d('gam002.stack', 2, 5),
				b(2),
				h('ゲーム'),
				d('gam006.kitchen', 2, 5),
				x('のこりの時間はゲーム（約50分）'),
			],
		},
	},
	{
		date: '2026-11-23',
		hours: 4,
		courts: 2,
		people: 8,
		menu: {
			items: [
				...UP,
				b(1),
				h('リセット'),
				d('rst001', 1, 5),
				d('rst002', 1, 5),
				d('rst012', 1, 5),
				d('rst004', 2, 5),
				d('rst004.low', 2, 5),
				d('rst004.smash', 2, 5),
				d('rst003', 2, 5),
				d('rst009', 2, 5),
				d('rst008', 2, 5),
				b(1),
				h('スピードアップ・ファイヤーファイト'),
				d('vly001', 2, 5),
				d('spd001', 2, 5),
				d('spd001.bh', 2, 5),
				d('spd002', 2, 5),
				d('spd002.bh', 2, 5),
				d('spd003', 2, 5),
				d('vly013', 2, 5),
				d('spd004', 2, 5),
				d('gam007', 2, 5),
				b(1),
				h('ゲーム'),
				x('のこりの時間はゲーム（約30分）'),
			],
		},
	},
	{
		date: '2026-11-22',
		hours: 4,
		courts: 2,
		people: 9,
		menu: {
			items: [
				...UP,
				b(1),
				h('ドロップ'),
				d('drp001', 2, 5),
				d('drp001.bh', 2, 5),
				d('drp002', 2, 5),
				d('drp002.roll', 2, 10),
				d('drp003.return', 2, 10),
				d('drp003.serve', 2, 5),
				b(1),
				h('ディンク'),
				d('dnk004', 2, 5),
				d('dnk004.bh', 2, 5),
				d('dnk003.slice', 2, 5),
				d('dnk006', 2, 5),
				d('dnk006.hop', 2, 5),
				d('dnk007', 2, 5),
				b(1),
				h('ゲーム'),
				x('のこりの時間はゲーム（約1時間）'),
			],
		},
	},
	{
		date: '2026-11-21',
		part: '後半',
		hours: 2,
		courts: 2,
		people: 10,
		menu: {
			items: [
				h('アップ'),
				d('dnk001', 1, 5),
				h('球出しからの4thショット'),
				d('4th009', 2, 5),
				d('4th010', 2, 5),
				d('4th009.bh', 2, 5),
				d('4th010', 2, 5),
				d('4th010', 2, 5),
				b(1),
				h('ゲーム'),
				x('のこりの時間はゲーム（約1時間）'),
			],
		},
	},
	{
		date: '2026-11-21',
		part: '前半',
		hours: 4,
		courts: 2,
		people: 10,
		menu: {
			items: [
				...UP,
				h('ブロックボレー'),
				d('vly004.bh', 2, 5),
				d('vly004.fh', 2, 5),
				d('vly004', 2, 5),
				d('gam002.stroke', 2, 5),
				d('gam002.stack', 2, 5),
				h('鋭い3rdのクロスドロップを、4thのボレーでクロスに受け流す'),
				d('4th001', 2, 5),
				d('4th002', 2, 5),
				d('4th003', 2, 5),
				d('4th004', 2, 5),
				d('4th005', 2, 5),
				d('gam002', 2, 5),
				h('ゲーム'),
				x('のこりの時間はゲーム（約1時間）'),
			],
		},
	},
	{
		date: '2026-11-17',
		hours: 3,
		courts: 3,
		people: 13,
		menu: {
			theme: '4thで浮かせない🙅‍♂️ 5thで攻めさせない🔥',
			items: [
				...UP,
				b(1),
				h('4thショット'),
				d('4th006', 2, 5),
				d('4th003', 2, 5),
				d('4th010', 2, 5),
				d('4th004', 2, 5),
				d('4th004', 2, 5),
				b(1),
				h('アプローチ'),
				d('gam002', 2, 5),
				d('gam002.stack', 2, 5),
				x('サーブ側1人 対 リターン側2人', 10),
				d('gam006', 10, 1),
				d('gam006', 10, 1),
				b(1),
				h('ゲーム'),
				x('のこりの時間はゲーム（約30分、7点マッチ）'),
			],
		},
	},
	{
		date: '2026-11-07',
		hours: 4,
		courts: 2,
		people: 10,
		menu: {
			items: [
				...UP,
				h('ボレー'),
				d('vly004.bh', 2, 5),
				d('vly007.bh', 2, 5),
				d('vly012', 2, 5),
				d('vly014.bh', 2, 5),
				b(1),
				h('ロブ'),
				d('lob001', 2, 5),
				d('lob003', 2, 5),
				d('lob004', 2, 5),
				d('lob005', 2, 5),
				d('gam009', 2, 5),
				b(1),
				h('ディンク'),
				d('dnk011', 2, 2),
				d('dnk011.bh', 2, 3),
				d('dnk003.slice', 2, 5),
				d('dnk006', 2, 5),
				d('dnk009', 2, 5),
				d('gam012', 2, 5),
				b(1),
				h('ゲーム'),
				x('のこりの時間はゲーム（約40分）'),
			],
		},
	},
	{
		date: '2026-11-05',
		hours: 3,
		courts: 3,
		people: 15,
		menu: {
			items: [
				...UP,
				b(2),
				h('リセット'),
				d('spd001', 2, 5),
				d('rst003', 2, 5),
				d('rst009', 2, 5),
				d('gam007.smash', 2, 5),
				b(2),
				h('スピードアップ'),
				d('spd002', 2, 5),
				d('vly011', 2, 5),
				d('spd003.speedup', 2, 5),
				d('spd004', 2, 5),
				b(2),
				h('アプローチ'),
				d('drp007', 2, 5),
				d('gam005.drop', 2, 5),
				d('gam005.stack', 2, 5),
				d('rst008', 2, 5),
				b(2),
				h('のこり'),
				d('gam003', 2, 5),
				d('gam006', 2, 5),
			],
		},
	},
	{
		date: '2026-11-03',
		part: '後半',
		hours: 2,
		courts: 2,
		people: 5,
		menu: {
			items: [
				h('ディンク'),
				d('spd001', 2, 5),
				d('spd002', 2, 5),
				d('gam008', 2, 5),
				d('dnk007', 2, 5),
				d('gam012', 2, 5),
				b(2),
				h('シングルス'),
				d('gam010', 1, 10),
				d('drp007', 1, 10),
				h('アプローチ'),
				d('gam005.drop', 2, 5),
				d('rst010', 2, 5),
				d('rst008', 2, 5),
				x('時間があまったら 7/11'),
			],
		},
	},
	{
		date: '2026-11-03',
		part: '前半',
		hours: 4,
		courts: 2,
		people: 10,
		menu: {
			items: [
				...UP,
				b(2),
				h('ディンク'),
				d('dnk011', 1, 5),
				d('dnk011.bh', 1, 5),
				d('dnk003.slice', 2, 5),
				d('dnk006', 2, 5),
				d('dnk009', 2, 5),
				d('dnk007', 2, 5),
				d('gam012', 2, 5),
				b(2),
				h('アプローチ'),
				d('rst012', 2, 5),
				d('rst009', 2, 5),
				d('gam005', 2, 5),
				x('ストレートのスキニーシングル', 10),
				d('rst010', 2, 5),
				b(2),
				h('スマッシュとロブ'),
				d('lob001', 2, 5),
				d('lob002', 2, 5),
				d('lob003', 2, 5),
				d('lob004', 2, 5),
				d('gam009', 2, 5),
				b(2),
				h('ゲーム'),
				x('のこりの時間はゲーム'),
			],
		},
	},
	{
		date: '2026-10-29',
		hours: 3,
		courts: 3,
		people: 15,
		menu: {
			items: [
				...UP,
				h('リセット'),
				d('rst001', 1, 5),
				d('rst002', 1, 5),
				d('rst011', 2, 5),
				d('ftw001', 2, 5),
				d('rst011', 2, 5),
				d('rst003', 2, 5),
				h('ディンク'),
				d('dnk002', 2, 5),
				d('dnk005', 2, 5),
				d('dnk009', 2, 5),
				d('dnk007', 2, 5),
				d('gam012', 2, 5),
			],
		},
	},
	{
		date: '2026-10-22',
		hours: 3,
		courts: 3,
		people: 15,
		menu: {
			items: [
				x('設営・準備体操（各自）', 5),
				...UP,
				b(1),
				h('バックハンドストローク'),
				x('フォームの確認：球転がし', 2),
				d('drv003', 2, 4),
				d('ftw001', 2, 1),
				d('drv003', 2, 5),
				d('rtn001.bh', 2, 5),
				b(1),
				h('リセット'),
				d('rst012', 2, 5),
				d('rst004', 2, 5),
				d('rst003', 2, 5),
				d('rst008', 2, 5),
				b(1),
				h('スピードアップ'),
				d('vly001', 1, 5),
				d('vly010', 1, 5),
				d('spd001', 2, 5),
				d('gam008', 2, 5),
				b(1),
				h('ゲーム'),
				x('のこりの時間はゲーム（約30〜40分）'),
			],
		},
	},
];

/** 1回分のメニュー（total に練習の長さを入れたもの） */
export const sessionMenu = (s: PracticeSession): Menu => ({ ...s.menu, total: s.hours * 60 });

/** 同じ日の中の順（前半・part なしが先、後半があと） */
const PART_ORDER = { 前半: 0, 後半: 1 } as const;
const partRank = (s: PracticeSession) => (s.part ? PART_ORDER[s.part] : 0);

/**
 * 回の id（カードの id とページの中のリンク /history/#<id>）を、並びと同じ順に返す。決まりはファイルの先頭。
 * 例: 2026-11-21（前半）、2026-11-21-2（後半）、2026-12-10-mid、2026-12-10-2-adv
 */
export function sessionIds(sessions: PracticeSession[]): string[] {
	return sessions.map((s) => {
		// その日の時間帯（part の違い）を古い順に並べ、何番目かを数える
		const slots = [...new Set(sessions.filter((o) => o.date === s.date).map(partRank))].sort((a, b) => a - b);
		const nth = slots.indexOf(partRank(s)) + 1;
		return [s.date, nth > 1 ? String(nth) : '', s.level?.id ?? ''].filter(Boolean).join('-');
	});
}

/** ドリルの ID → 派生形の一覧（派生形のないドリルは空）。default は図で描いている派生形 */
export type DrillVariants = Map<string, { key: string; default?: boolean }[]>;

/**
 * ビルドのときに確かめる。外れたら Error を投げてビルドを止める。
 * - 全部の回のメニューが、URL にして parseMenu で読み直したときに同じ中身になる
 * - ドリルの ID と派生形が実在する（図で描いている派生形は書かない）
 * - メニューの合計が練習の長さを超えない
 * - 新しい順に並んでいて、回の id が重ならない
 */
export function validateHistory(sessions: PracticeSession[], drills: DrillVariants): void {
	const errors: string[] = [];
	const keys = new Set<string>();
	const ids = sessionIds(sessions);
	sessions.forEach((s, i) => {
		const key = ids[i];
		const where = `練習の記録 ${key}`;
		if (!/^\d{4}-\d{2}-\d{2}$/.test(s.date) || Number.isNaN(Date.parse(s.date))) errors.push(`${where}: 開催日の形が違う`);
		if (s.level && (!/^[a-z][a-z0-9]*$/.test(s.level.id) || !s.level.label)) errors.push(`${where}: level の id は英小文字で始まる英数字、label は空にしない`);
		if (keys.has(key)) errors.push(`${where}: 同じ id の回が2つある（同じ日に2回なら part を、レベルで分けたなら level を付ける）`);
		keys.add(key);
		const prev = sessions[i - 1];
		// 同じ日は後半を上に。同じ時間帯にレベルで分けた回は、どちらも level を付けて並べる
		if (prev && (prev.date < s.date || (prev.date === s.date && !(partRank(prev) > partRank(s) || (partRank(prev) === partRank(s) && prev.level && s.level)))))
			errors.push(`${where}: 新しい順に並んでいない（同じ日は後半を上に）`);
		if (!(s.hours > 0)) errors.push(`${where}: 練習の長さがない`);
		// 今回のねらいは、なぜ → 目標 → 3つ目（打ち方・動き方・判断。aimHow）の3つの文で書く（src/lib/menu.ts の aimLabel）
		if (s.menu.aim && s.menu.aim.length !== 3) errors.push(`${where}: 今回のねらい（aim）は、なぜ・目標・3つ目（打ち方・動き方・判断）の3つの文で書く`);
		const menu = sessionMenu(s);
		const back = parseMenu(`?${menuToQuery(menu)}`);
		// URL は本文のカンマを読点に、前後の空白を削って書くので、データにはその形で書く
		if (JSON.stringify(back) !== JSON.stringify(normalize(menu))) errors.push(`${where}: メニューを URL にして読み直すと中身が変わる`);
		for (const it of menu.items) {
			if (it.kind !== 'drill') continue;
			const v = drills.get(it.id);
			if (!v) errors.push(`${where}: ドリル ${it.id} がない`);
			else if (it.variant) {
				const found = v.find((x) => x.key === it.variant);
				if (!found) errors.push(`${where}: ${it.id} に派生形 ${it.variant} がない`);
				// ビルダーと同じく、図で描いている派生形は書かない（URL を短くし、同じメニューが同じ URL になるように）
				else if (found.default) errors.push(`${where}: ${it.id}.${it.variant} は図で描いている派生形なので、派生形を書かない`);
			}
		}
		const sum = totalMinutes(menu);
		if (sum > s.hours * 60) errors.push(`${where}: メニューの合計 ${sum}分が練習の長さ ${s.hours * 60}分を超える`);
	});
	if (errors.length) throw new Error(errors.join('\n'));
}

/** parseMenu が返す形にそろえる（undefined の項目を落とし、total を数にする） */
function normalize(menu: Menu): Menu {
	return {
		theme: menu.theme || undefined,
		aim: menu.aim?.length ? menu.aim.map((x) => x.trim()) : undefined,
		aimHow: menu.aim?.length && menu.aimHow !== '打ち方' ? menu.aimHow : undefined,
		total: menu.total,
		items: menu.items.map((it) => {
			if (it.kind === 'drill') return { kind: 'drill', id: it.id, variant: it.variant, min: it.min, sets: it.sets };
			if (it.kind === 'note') return { kind: 'note', text: it.text, min: it.min };
			return it;
		}),
	};
}
