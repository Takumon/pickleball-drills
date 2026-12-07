/**
 * 練馬ピックルの紹介ページ（/nerima-pickle/）の言葉のうち、ページと共有の画像（src/pages/og/nerima-pickle.astro）の両方で使うもの。
 * 言い方を変えるときは、ここだけを直す（画像の指紋 scripts/og-images.mjs もこのファイルを読むので、直したら npm run og）。
 */

/**
 * 見出し（書き手が決めた 2026-12-08）。外の配列が行、中の配列が行の中で折り返してよい所の切れ目。
 * 行の中は、この切れ目のほかでは折り返さない（2行目は狭い幅でも「基礎から／対戦形式まで、」でだけ切れる）。
 */
export const NP_HEADLINE_LINES: readonly (readonly string[])[] = [['1回1テーマ。'], ['基礎から', '対戦形式まで、'], ['4段で上がる。']];
/** 見出しの中で、ライムにする言葉 */
export const NP_HEADLINE_EM = '4段';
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
export const npHeadlineLineHtml = (line: readonly string[]) => wbrHtml(line.map((p) => p.replace(NP_HEADLINE_EM, `<em>${NP_HEADLINE_EM}</em>`)));
