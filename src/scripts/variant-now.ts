/**
 * 「今回の派生形」の1行を出す。ドリルの中身（DrillDetail）にある空の .variant-now に、
 * 選んだ派生形の名前と説明を入れて見せる。選んでいない・見つからないときは出さない。
 * - 練習メニューの画面: 行を開いたときに、メニューで選んだ派生形を渡す
 * - ドリルのページ: URL の ?variant=fh（軸が2つなら ?variant=flick.bh）を読む（メニューの「試合で活かすコツを見る」から渡す）
 */
import { setupCourtAnimations } from './court-anim';
import { comboKey, parseCombo } from '../lib/variants';

/**
 * ドリルのページで、今出している派生形（図で描いている派生形のときは付けない）を書いておく html の属性。
 * ページを描く前に DrillDetail の短いスクリプトが URL の ?variant= から付け、見た目は DrillDetail の CSS が決める
 * （派生形付きで開いたときに、図で描いている派生形が一瞬出てから切り替わらないように。書き手の指摘 2026-12-02）。
 * 切り替えボタンで選び直したら、setupVariantSwitch が付け直す
 */
export const DRILL_VARIANT_ATTR = 'data-drill-variant';

/**
 * DrillDetail の data-variant-axes（軸ごとのキーと default）から、派生形の指定（fh・flick.bh・省いた形）を全部の軸のキーにする。
 * 読み方は src/lib/variants.ts の parseCombo と同じ。読めなければ undefined
 */
function fullKeyOf(root: ParentNode, spec: string | undefined | null): string | undefined {
	const holder = root.querySelector<HTMLElement>('[data-variant-axes]');
	if (!holder || !spec) return undefined;
	const data: { keys: string[]; def: string }[] = JSON.parse(holder.dataset.variantAxes ?? '[]');
	const axes = data.map((a) => ({ options: a.keys.map((k) => ({ key: k, name: k, default: k === a.def })) }));
	const c = parseCombo(axes, spec);
	return c && comboKey(c);
}

/**
 * 選んだ派生形を見せる。spec は URL・メニューの形（軸が1つなら fh、2つなら flick.bh。後ろの軸を省くとその軸の default）
 */
export function showVariant(root: ParentNode, spec: string | undefined | null) {
	const key = fullKeyOf(root, spec);
	// 派生形の切り替えボタンがあるドリルは、ボタンで選んだ形にする（「今回」の1行は出さない。ボタンで分かるため）
	const sw = root.querySelector<HTMLElement>('[data-variant-switch]');
	if (sw) {
		setupVariantSwitch(sw, root, key);
		return;
	}
	const el = root.querySelector<HTMLElement>('.variant-now');
	if (!el || !key) return;
	const variants: Record<string, { name: string; note?: string; default?: boolean }> = JSON.parse(el.dataset.variants ?? '{}');
	const v = variants[key];
	// 図で描いている派生形なら出さない（メニューにも派生形を書かない）
	if (!v || v.default) return;
	el.querySelector('.variant-now-name')!.textContent = `今回：${v.name}`;
	// 図がどの派生形で描いてあるかを添える
	const shown = Object.values(variants).find((x) => x.default);
	const diff = shown ? `（図は${shown.name}で描いています）` : '';
	el.querySelector('.variant-now-note')!.textContent = `${v.note ?? ''}${diff}`;
	el.hidden = false;
}

/**
 * 派生形の切り替え（DrillDetail の .variant-switch）。軸ごとの段のボタンを押すと、選んだ組み合わせの図と文に切り替える。
 * key は全部の軸のキーを点でつないだもの（fullKeyOf）。図は同じ図を使う組み合わせでまとめてあり、.vs-panel の data-v に組み合わせのキーが空白区切りで並ぶ。
 * ドリルのページ（root が document）では、URL の ?variant= も書き換える（そのまま共有すると、相手も同じ派生形で開く）
 */
function setupVariantSwitch(sw: HTMLElement, root: ParentNode, key: string | undefined) {
	const rows = [...sw.querySelectorAll<HTMLElement>('.vs-axis')];
	const tabsOf = (row: HTMLElement) => [...row.querySelectorAll<HTMLButtonElement>('.vs-tabs [data-k]')];
	const panels = [...sw.querySelectorAll<HTMLElement>('.vs-panel')];
	const panelOf = (k: string) => panels.find((p) => (p.dataset.v ?? '').split(' ').includes(k));
	const feedEl = root.querySelector<HTMLElement>('[data-variant-feed]');
	const feeds: Record<string, string> = feedEl ? JSON.parse(feedEl.dataset.variantFeed ?? '{}') : {};
	// 練習のコツも、派生形ごとのコツに差し替える（共通のコツ＋打ち方ごとのコツ。書き手と決めた）
	const pointsEl = root.querySelector<HTMLElement>('[data-variant-points]');
	const pointsBy: Record<string, string[]> = pointsEl ? JSON.parse(pointsEl.dataset.variantPoints ?? '{}') : {};
	// 図のアニメーションは、見えている図だけ動かす（隠れた図は止めておき、選んだときに最初の手から動かす）。
	// 止める・動かす合図を受け取れるよう、先にこの中の図を用意する（court-anim.ts。用意済みの図には何もしない）
	setupCourtAnimations(sw);
	const animOf = (p: HTMLElement) => p.querySelector<HTMLElement>('[data-court-anim]');
	const pauseHidden = () => panels.forEach((p) => p.classList.contains('off') && animOf(p)?.dispatchEvent(new Event('court-anim:pause')));
	/** 今選んでいる組み合わせ（全部の軸のキーを点でつないだもの） */
	const current = () => rows.map((r) => tabsOf(r).find((t) => t.getAttribute('aria-selected') === 'true')?.dataset.k ?? '').join('.');
	// 色の面を、段ごとに選んでいるボタンの下へ動かす（instant: 最初に置くときは滑らせない）
	const moveThumb = (instant: boolean) => {
		for (const row of rows) {
			const thumb = row.querySelector<HTMLElement>('.vs-thumb');
			const on = tabsOf(row).find((t) => t.getAttribute('aria-selected') === 'true');
			// 見えていない（閉じた欄の中など）ときは測れないので、動かさない。見えたときに ResizeObserver が合わせ直す
			if (!thumb || !on || on.offsetWidth === 0) continue;
			thumb.classList.toggle('instant', instant);
			thumb.style.width = `${on.offsetWidth}px`;
			thumb.style.transform = `translateX(${on.offsetLeft}px)`;
			if (instant) {
				// 位置を書いた直後に一度描き直させてから、滑る動きを戻す（そうしないと、最初に左端から滑って見えた。コードレビューの指摘）
				void thumb.offsetWidth;
				thumb.classList.remove('instant');
			}
		}
	};
	const choose = (k: string, updateUrl: boolean, instant = false) => {
		const parts = k.split('.');
		if (parts.length !== rows.length || !panelOf(k)) return;
		rows.forEach((r, i) => tabsOf(r).forEach((t) => t.setAttribute('aria-selected', String(t.dataset.k === parts[i]))));
		moveThumb(instant);
		const shown = panelOf(k);
		panels.forEach((p) => p.classList.toggle('off', p !== shown));
		// ドリルのページでは、文の出し分けと、ページを描く前に付けた属性を、選んだ組み合わせに合わせる
		if (root === document) {
			if (k === sw.dataset.default) document.documentElement.removeAttribute(DRILL_VARIANT_ATTR);
			else document.documentElement.setAttribute(DRILL_VARIANT_ATTR, k);
		}
		if (feedEl && feeds[k]) feedEl.textContent = feeds[k];
		if (pointsEl && pointsBy[k]) {
			pointsEl.replaceChildren(
				...pointsBy[k].map((t) => {
					const li = document.createElement('li');
					li.textContent = t;
					return li;
				}),
			);
		}
		if (updateUrl && root === document) {
			const u = new URL(location.href);
			if (k === sw.dataset.default) u.searchParams.delete('variant');
			else u.searchParams.set('variant', k);
			history.replaceState(null, '', u);
		}
	};
	if (!sw.dataset.ready) {
		sw.dataset.ready = '';
		rows.forEach((row, i) =>
			tabsOf(row).forEach((t) =>
				t.addEventListener('click', () => {
					// 選んでいるボタンを押し直したときは何もしない（図が最初の手に戻らないように）
					if (t.getAttribute('aria-selected') === 'true') return;
					const parts = current().split('.');
					parts[i] = t.dataset.k!;
					choose(parts.join('.'), true);
					pauseHidden();
					// 図は、同じ図のままでも最初の手から動かし直す（選び直したことが分かるように）
					const on = panels.find((p) => !p.classList.contains('off'));
					if (on) animOf(on)?.dispatchEvent(new Event('court-anim:restart'));
				}),
			),
		);
		// ボタンの大きさが変わったら（画面の幅が変わった、閉じていた欄が開いた）、色の面の位置と幅を合わせ直す
		const tabsEls = sw.querySelectorAll<HTMLElement>('.vs-tabs');
		if (typeof ResizeObserver === 'function') {
			const ro = new ResizeObserver(() => moveThumb(true));
			tabsEls.forEach((el) => ro.observe(el));
		} else addEventListener('resize', () => moveThumb(true));
	}
	// ない打ち方の名前（古いリンク、ほかのドリルの名前）のときは、初めの打ち方のまま色の面を置く（コードレビューの指摘）
	if (key && panelOf(key)) choose(key, false, true);
	else moveThumb(true);
	pauseHidden();
	// 見えている図は動かす（前に隠れて止めた図でも。動いている図には何もしない）
	const on = panels.find((p) => !p.classList.contains('off'));
	if (on) animOf(on)?.dispatchEvent(new Event('court-anim:play'));
}
