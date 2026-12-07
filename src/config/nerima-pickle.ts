/**
 * 練馬ピックルの紹介ページ（/nerima-pickle/）の言葉のうち、ページと共有の画像（src/pages/og/nerima-pickle.astro）の両方で使うもの。
 * 言い方を変えるときは、ここだけを直す（画像の指紋 scripts/og-images.mjs もこのファイルを読むので、直したら npm run og）。
 */

/**
 * 見出し（書き手が候補から選んだ 2026-12-08）。外の配列が行、中の配列が行の中で折り返してよい所の切れ目。
 * 行の中は、この切れ目のほかでは折り返さない（狭い幅でも「毎回テーマを／1つ決めて、」「基礎練習から／対戦形式まで、」でだけ切れる）。
 * 「対戦形式」は4段目の名前。前は「試合形式」と書いていたが、ページのほかの所に出てこず、4段目かゲームかが分からなかったので、段の名前にそろえた（書き手が選んだ 2026-12-08）。
 */
export const NP_HEADLINE_LINES: readonly (readonly string[])[] = [
	['毎回テーマを', '1つ決めて、'],
	['基礎練習から', '対戦形式まで、'],
	['順に練習します。'],
];
/** 見出しの中で、ライムにする言葉（空なら何も包まない。今の見出しでは置かない） */
export const NP_HEADLINE_EM: string = '';
/** 見出しの1つの文（ページの説明・共有のプレビューの説明） */
export const NP_HEADLINE = NP_HEADLINE_LINES.map((l) => l.join('')).join('');

/** 1回の練習会の4つの段の名前（書き手が決めた 2026-12-08。順もこのまま）。中の配列は、狭い幅で折り返してよい所の切れ目（実戦／形式） */
const STAGE_PARTS: readonly (readonly string[])[] = [['基礎'], ['応用'], ['実戦', '形式'], ['対戦', '形式']];
export const NP_STAGE_LABELS = STAGE_PARTS.map((p) => p.join(''));

/** 切れ目の配列を、切れ目に <wbr> を入れた HTML にする（使う所は word-break: keep-all にして、ほかの所では折り返さない） */
export const wbrHtml = (parts: readonly string[]) => parts.join('<wbr>');
/** 段の名前を、折り返してよい所に <wbr> を入れた HTML にする */
export const npStageLabelHtml = (label: string) => wbrHtml(STAGE_PARTS.find((p) => p.join('') === label) ?? [label]);

/** 見出しの1行を、切れ目に <wbr> を入れ、ライムにする言葉（NP_HEADLINE_EM）を <em> で包んだ HTML にする */
export const npHeadlineLineHtml = (line: readonly string[]) =>
	wbrHtml(NP_HEADLINE_EM ? line.map((p) => p.replace(NP_HEADLINE_EM, `<em>${NP_HEADLINE_EM}</em>`)) : line);

/**
 * 帯の小さな数字3つ（書き手と決めた 2026-12-07。言い方を変えない）。pre・num・post をつなぐと元の言葉になる。num は太く大きく見せる。
 * ページの帯（Hero.astro）と共有の画像の両方で使う。
 *
 * 言葉の決まり（書き手が決めた 2026-12-08）: 1つの言葉は1つのものだけを指す。
 * - 「基礎」「基礎練習」は、4つの段の1段目だけを指す。
 * - 4つの段（基礎・応用・実戦形式・対戦形式）をまとめた時間は「ドリル練習」と呼ぶ。
 * - 最後の自由な試合は「ゲーム」と呼ぶ。
 * - ほかの所（ページの中・外）を指すときは、どこの何かが分かる名前で指す（「上の条件」ではなく「テニスベアの練馬ピックルのサークル紹介にある入会の条件」。書き手の指摘 2026-12-08）。
 * - このサイトを指すときは「このサイト」と書かず、名前「ピックルボール ドリル集」で指す（書き手の指摘 2026-12-08）。
 * - 読む人（ビジター）とその知り合いを指す言葉は、ていねいに書く（「その人」ではなく「お知り合いのメンバー」、「伝えてください」ではなく「お伝えください」など。書き手の指摘 2026-12-08）。
 */
export const NP_FACTS = {
	court: { pre: '1面', num: '5', post: '人以下' },
	balls: { pre: '練習球', num: '120', post: '球' }, // 「練習球」は、何の数か分かるように足した（書き手が選んだ 2026-12-08。レビューの指摘: 120球が何の数か分からない）
	time: { pre: '4時間のうち', num: '3時間20分', post: 'がドリル練習' },
} as const;
/** 4時間（240分）のうちドリル練習の時間（200分）の割合。「4時間のうち3時間20分がドリル練習」を塗った帯で見せる */
export const NP_BASIC_SHARE = 200 / 240;
