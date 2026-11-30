/**
 * コマのバーの案を見比べる仕組み（書き手が選ぶまでの仮のもの。2026-11-30）。
 * 決まったら、このファイルと styles/slider-pick.css を消し、Court.astro の読み込み（import と setupSliderPick()）を外す。
 * 選ばれた案が案1でなければ、その案の形を court.css へ移す。
 *
 * - URL に ?slider=pick を付けたときだけ、ページの最初の動く図（トップページではカルーセル）の上にセレクトボックスを出す。
 * - 選んだ案は <html data-slider="N"> に書き、そのページのすべての図（メイン・もしもの場面・派生形・カルーセル）の操作を切り替える。
 *   形は CSS（styles/slider-pick.css）だけで変える。押す・なぞる動きはどの案も同じ（court-anim.ts）。
 * - 選んだ案は localStorage に覚える（使えない端末では覚えない）。?slider=pick のないふつうの表示では何もしない（案1のまま）
 */
export const SLIDER_PLANS: readonly [string, string][] = [
	['1', '案1 区切ったバー'],
	['2', '案2 つまみのバー'],
	['3', '案3 点'],
	['4', '案4 線と印'],
];
const KEY = 'pickleball-drills:slider-plan';

export function setupSliderPick() {
	if (new URLSearchParams(location.search).get('slider') !== 'pick') return;
	if (document.querySelector('[data-slider-pick]')) return;
	const anchor = document.querySelector('[data-carousel]') ?? document.querySelector('[data-court-anim]')?.closest('figure');
	if (!anchor) return;
	let plan = '1';
	try {
		plan = localStorage.getItem(KEY) ?? '1';
	} catch {
		/* 覚えられない端末では案1から */
	}
	if (!SLIDER_PLANS.some(([k]) => k === plan)) plan = '1';
	document.documentElement.dataset.slider = plan;

	const box = document.createElement('label');
	box.className = 'slider-pick';
	box.dataset.sliderPick = '';
	const text = document.createElement('span');
	text.textContent = 'スライダーの案';
	const select = document.createElement('select');
	for (const [k, name] of SLIDER_PLANS) {
		const o = document.createElement('option');
		o.value = k;
		o.textContent = name;
		o.selected = k === plan;
		select.append(o);
	}
	select.addEventListener('change', () => {
		document.documentElement.dataset.slider = select.value;
		try {
			localStorage.setItem(KEY, select.value);
		} catch {
			/* 覚えられなくても、このページでは切り替わる */
		}
	});
	box.append(text, select);
	anchor.before(box);
}
