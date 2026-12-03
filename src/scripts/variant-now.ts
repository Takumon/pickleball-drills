/**
 * 「今回の派生形」の1行を出す。ドリルの中身（DrillDetail）にある空の .variant-now に、
 * 選んだ派生形の名前と説明を入れて見せる。選んでいない・見つからないときは出さない。
 * - 練習メニューの画面: 行を開いたときに、メニューで選んだ派生形を渡す
 * - ドリルのページ: URL の ?variant=fh を読む（メニューの「試合で活かすコツを見る」から渡す）
 */
import { setupCourtAnimations } from './court-anim';

/**
 * ドリルのページで、今出している派生形（図で描いている派生形のときは付けない）を書いておく html の属性。
 * ページを描く前に DrillDetail の短いスクリプトが URL の ?variant= から付け、見た目は DrillDetail の CSS が決める
 * （派生形付きで開いたときに、図で描いている派生形が一瞬出てから切り替わらないように。書き手の指摘 2026-12-02）。
 * 切り替えボタンで選び直したら、setupVariantSwitch が付け直す
 */
export const DRILL_VARIANT_ATTR = 'data-drill-variant';

export function showVariant(root: ParentNode, key: string | undefined | null) {
	// 派生形の切り替えボタンがあるドリルは、ボタンで選んだ形にする（「今回」の1行は出さない。ボタンで分かるため）
	const sw = root.querySelector<HTMLElement>('[data-variant-switch]');
	if (sw) {
		setupVariantSwitch(sw, root, key);
		return;
	}
	const el = root.querySelector<HTMLElement>('.variant-now');
	if (!el || !key) return;
	const variants: Record<string, { name: string; note?: string; default?: boolean }> = JSON.parse(el.dataset.variants ?? '{}');
	const v = variants[key.toLowerCase()];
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
 * 派生形の切り替え（DrillDetail の .variant-switch）。ボタンを押すと、その派生形の図と球出しの文に切り替える。
 * ドリルのページ（root が document）では、URL の ?variant= も書き換える（そのまま共有すると、相手も同じ派生形で開く）
 */
function setupVariantSwitch(sw: HTMLElement, root: ParentNode, key: string | undefined | null) {
	const tabs = [...sw.querySelectorAll<HTMLButtonElement>('.vs-tabs [data-v]')];
	const panels = [...sw.querySelectorAll<HTMLElement>('.vs-panel')];
	const feedEl = root.querySelector<HTMLElement>('[data-variant-feed]');
	const feeds: Record<string, string> = feedEl ? JSON.parse(feedEl.dataset.variantFeed ?? '{}') : {};
	// 練習のコツも、派生形ごとのコツに差し替える（共通のコツ＋打ち方ごとのコツ。書き手と決めた）
	const pointsEl = root.querySelector<HTMLElement>('[data-variant-points]');
	const pointsBy: Record<string, string[]> = pointsEl ? JSON.parse(pointsEl.dataset.variantPoints ?? '{}') : {};
	const thumb = sw.querySelector<HTMLElement>('.vs-thumb');
	const tabRow = sw.querySelector<HTMLElement>('.vs-tabs');
	/** ボタンの並びが出ているか（並べる前の見た目の決まりだけで分かる。練習メニューの開く中身では出さない） */
	const tabsShown = () => !!tabRow && getComputedStyle(tabRow).display !== 'none';
	const animOf = (p: HTMLElement) => p.querySelector<HTMLElement>('[data-court-anim]');
	const pauseHidden = () => panels.forEach((p) => p.classList.contains('off') && animOf(p)?.dispatchEvent(new Event('court-anim:pause')));
	// 色の面を、選んでいるボタンの下へ動かす（instant: 最初に置くときは滑らせない）
	const moveThumb = (instant: boolean) => {
		const on = tabs.find((t) => t.getAttribute('aria-selected') === 'true');
		// 見えていない（閉じた欄の中など）ときは測れないので、動かさない。見えたときに ResizeObserver が合わせ直す。
		// ボタンの並びを出さないとき（練習メニューの開く中身）は、幅を測る前にやめる（測ると、ブラウザが中身を全部並べてから答えるので、開くのが遅くなる）
		if (!thumb || !on || !tabsShown()) return;
		if (on.offsetWidth === 0) return;
		thumb.classList.toggle('instant', instant);
		thumb.style.width = `${on.offsetWidth}px`;
		thumb.style.transform = `translateX(${on.offsetLeft}px)`;
		if (instant) {
			// 位置を書いた直後に一度描き直させてから、滑る動きを戻す（そうしないと、最初に左端から滑って見えた。コードレビューの指摘）
			void thumb.offsetWidth;
			thumb.classList.remove('instant');
		}
	};
	const choose = (k: string, updateUrl: boolean, instant = false) => {
		if (!tabs.some((t) => t.dataset.v === k)) return;
		tabs.forEach((t) => t.setAttribute('aria-selected', String(t.dataset.v === k)));
		moveThumb(instant);
		panels.forEach((p) => p.classList.toggle('off', p.dataset.v !== k));
		// ドリルのページでは、球出し・練習のコツの出し分けと、ページを描く前に付けた属性を、選んだ派生形に合わせる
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
		tabs.forEach((t) =>
			t.addEventListener('click', () => {
				// 選んでいるボタンを押し直したときは何もしない（図が最初の手に戻らないように）
				if (t.getAttribute('aria-selected') === 'true') return;
				choose(t.dataset.v!, true);
				pauseHidden();
				const on = panels.find((p) => !p.classList.contains('off'));
				if (on) animOf(on)?.dispatchEvent(new Event('court-anim:restart'));
			}),
		);
		// ボタンの大きさが変わったら（画面の幅が変わった、閉じていた欄が開いた）、色の面の位置と幅を合わせ直す
		const tabsEl = sw.querySelector<HTMLElement>('.vs-tabs');
		if (tabsEl && 'ResizeObserver' in window) new ResizeObserver(() => moveThumb(true)).observe(tabsEl);
		else window.addEventListener('resize', () => moveThumb(true));
	}
	// ない打ち方の名前（古いリンク、ほかのドリルの名前）のときは、初めの打ち方のまま色の面を置く（コードレビューの指摘）
	const k0 = key?.toLowerCase();
	if (k0 && tabs.some((t) => t.dataset.v === k0)) choose(k0, false, true);
	else moveThumb(true);
	// 図のアニメーションは、見えている派生形の図だけ動かす（隠れた図は止めておき、選んだときに最初の手から動かす）。
	// 止める・動かす合図を受け取れるよう、この中の図を用意する（court-anim.ts。用意済みの図には何もしない）。
	// 派生形を選んでから用意する: 見えていない派生形の図は、選ばれて動かす合図を受けるまで準備を後に回すので（DrillDetail.astro の data-court-defer）、
	// 選ぶ前に用意すると、見せない図（最初に出ている派生形の図）の準備までしてしまう
	setupCourtAnimations(sw);
	pauseHidden();
	// 見えている図は動かす（前に隠れて止めた図でも。動いている図には何もしない）
	const on = panels.find((p) => !p.classList.contains('off'));
	if (on) animOf(on)?.dispatchEvent(new Event('court-anim:play'));
}
