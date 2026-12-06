// 全部のドリルのアニメーションを、決まりどおりか自動で確かめる（Claude in Chrome の javascript_tool に、このファイルの中身をそのまま貼って実行する）。
// 開発サーバーのどのページから実行してもよい。ドリルの一覧（/drills/ のページのリンク）を集め、
// 各ドリルを画面の上に並べた小さな枠（iframe）で開き、アニメーションを1周（最後の手のあと最初の手に戻るまで）見ながら測る。
// 調べたいドリルだけにするときは、最後の行の引数に ID を並べる（例: ['spd002', 'drp006']）。
// 派生形（図を切り替えるもの）を測るときは、ID のあとに ?variant=キーを付ける（例: ['drv/drv001?variant=fh', 'vly001?variant=bh']。
// カテゴリの付いたパスでも、ID だけでもよい）。?variant=* はそのドリルの全部の派生形。
// 2つ目の引数に { variants: true } を渡すと、測るドリルの派生形をすべて測る（最初の図のほかに、ほかの派生形も1つずつ）。
//
// 測ること（docs/diagrams.md「アニメーション」「横から見た図」の決まり）:
// 1. つながり: 1こま（約16ms）の動きが、ボール・人・パドルの先で 1.5ft、横から見た図の手・ひじで 1.2ft を超えない（スマッシュのパドルの先は1こまで約1.3ft 動く）。
//    新しい球を出す手に切り替わる瞬間、ループで消したボールを出し直すときは数えない。
// 2. 打つ瞬間（横から見た図のボールが動き出したこま）: 打つ人のパドルの面の真ん中が、ボールから 0.7ft 以内にある。
// 3. 打つ瞬間の面の向き: 面に垂直な向きと、ボールが飛び出す向きの差が 25° 以内。面の向きは、動き出す前と動き出したこまの面を、打つ瞬間の時刻に合わせて補って測る。
//    素手の人（パドルを持たない。横から見た人に data-bare。手で投げる球）は面がないので、面の向きは測らない。2 は手のひら（手のひらに乗った球の真ん中を
//    通る、見えない面の線 .side-paddle）で測る。手で投げる球は、手に乗せて運んでいた球が動き出したこま（受けた形から下がり始めたこま）で測る（2026-12-01）。
// 時計: 測る図の時計（performance.now・requestAnimationFrame・setTimeout）を、測る側が進める時計に差し替え、1こまをいつもちょうど 1/60 秒にして、
// 最初の手から動かし直して測る（2026-11-30）。前は本当の時計で測っていたので、ブラウザが重いとこまの間がのび（いくつも同時に測るときなど）、
// 跳びや面の向きが測るたびに変わった（gam005 の派生形は3つ同時のときだけ「1こまで 3ft 跳んだ」、drv001 のフォアは 13° の面が 26° と出た）。
// 今は何度測っても、同時にいくつ測っても同じ結果になる。2つ目の引数の speed（既定 4）は、画面の1こまのあいだに進める図のこまの数（大きいほど速く終わる）。
// 2つ目の引数に angles: true を渡すと、外れていない打つ瞬間の面の向きの差も「（参考）」として出す。
// 結果は、外れたドリルと場所の一覧。全部合っていれば「全部 OK」。
(async (only = [], opts = {}) => {
	const base = location.pathname.split('/drills/')[0].replace(/\/$/, '').replace(/\/(legend|builder|menu).*$/, '');
	const root = base.includes('/pickleball-drills') ? '/pickleball-drills' : base;
	// ドリルの一覧: ドリル一覧のページ（/drills/）のリンクから集める
	const ids = new Set();
	const res = await fetch(`${root}/drills/`).catch(() => undefined);
	const html = res?.ok ? await res.text() : '';
	for (const m of html.matchAll(/\/drills\/([a-z0-9]{3})\/([a-z0-9]{3}\d{3})\//g)) ids.add(`${m[1]}/${m[2]}`);
	// 測るもの: 'cat/id' か 'cat/id?variant=キー'
	const wants = only.map((s) => {
		const [p, q = ''] = s.split('?');
		return { id: p.split('/').pop(), variant: new URLSearchParams(q).get('variant') ?? '' };
	});
	// ドリルの派生形のキー（図を切り替えるドリルだけ。最初に出る派生形を除く）
	const variantsOf = async (p) => {
		const h = await fetch(`${root}/drills/${p}/`).then((r) => (r.ok ? r.text() : ''), () => '');
		const sw = h.match(/data-variant-switch[^>]*data-default="([^"]*)"/);
		if (!sw) return [];
		const keys = [...new Set([...h.matchAll(/role="tab" data-v="([^"]+)"/g)].map((m) => m[1]))];
		return keys.filter((k) => k !== sw[1]);
	};
	const list = [];
	for (const p of [...ids].sort()) {
		const ws = wants.filter((w) => w.id === p.split('/')[1]);
		if (only.length > 0 && ws.length === 0) continue;
		const vs = only.length === 0 ? [''] : ws.map((w) => w.variant);
		for (const v of vs) {
			if (v === '*' || (v === '' && opts.variants)) {
				list.push(p);
				for (const k of await variantsOf(p)) list.push(`${p}?variant=${k}`);
			} else list.push(v ? `${p}?variant=${v}` : p);
		}
	}
	if (list.length === 0) return 'ドリルが見つからない';

	const SPEED = Math.max(1, opts.speed ?? 4);
	/**
	 * 図（iframe）の時計を、測る側が進める時計に差し替える。step() で 1/60 秒進め、そのあいだに時刻が来た setTimeout と、
	 * 予約された requestAnimationFrame を呼ぶ。差し替える前に予約されたもの（本当の時計の番号）は、本当の取り消しに回す
	 */
	const virtualClock = (win) => {
		const real = { raf: win.requestAnimationFrame.bind(win), caf: win.cancelAnimationFrame.bind(win), st: win.setTimeout.bind(win), ct: win.clearTimeout.bind(win) };
		let vt = win.performance.now();
		let id = 1e9;
		let rafs = new Map();
		const timers = new Map();
		win.performance.now = () => vt;
		win.requestAnimationFrame = (cb) => (rafs.set(++id, cb), id);
		win.cancelAnimationFrame = (i) => void (rafs.delete(i) || real.caf(i));
		win.setTimeout = (cb, ms, ...args) => {
			if (typeof cb !== 'function') return real.st(cb, ms);
			timers.set(++id, { at: vt + Math.max(0, Number(ms) || 0), cb, args });
			return id;
		};
		win.clearTimeout = (i) => void (timers.delete(i) || real.ct(i));
		return {
			now: () => vt,
			realRaf: real.raf,
			step() {
				vt += 1000 / 60;
				// 時刻が来た setTimeout を、時刻の順（同じなら予約の順）に呼ぶ。呼んだ中で予約された 0ms のものも、このこまで呼ぶ
				for (;;) {
					let next;
					for (const e of timers) if (e[1].at <= vt && (!next || e[1].at < next[1].at)) next = e;
					if (!next) break;
					timers.delete(next[0]);
					next[1].cb(...next[1].args);
				}
				const cbs = [...rafs.values()];
				rafs = new Map();
				for (const cb of cbs) cb(vt);
				return vt;
			},
		};
	};
	// 1つのドリルを測る（iframe の中で）
	const measure = (win) =>
		new Promise((resolve) => {
			const doc = win.document;
			// 見えている図（派生形を切り替えるドリルは、選んでいる派生形の図。ほかの派生形の図は visibility: hidden で重ねてある）
			const anim = [...doc.querySelectorAll('[data-court-anim]')].find((a) => a.offsetParent !== null && win.getComputedStyle(a).visibility !== 'hidden');
			if (!anim) return resolve(['アニメーションの図がない']);
			anim.scrollIntoView({ block: 'start' });
			// 図の時計を差し替える: 先に止め（本当の時計で予約した次のこまを取り消す）、時計を差し替えてから、最初の手から動かし直す。
			// ほかの図（ほかの派生形・もしもの場面）は止めておく（測る図だけを動かす）
			for (const a of doc.querySelectorAll('[data-court-anim]')) a.dispatchEvent(new Event('court-anim:pause'));
			const clock = virtualClock(win);
			anim.dispatchEvent(new Event('court-anim:restart'));
			const frames = [...anim.querySelectorAll('svg.frame')];
			const issues = [];
			const worst = {};
			const last = {};
			const ballPrev = {};
			// 打つ瞬間の面の向きを、次のこまで測るために覚えておく（ボールごと）
			const pending = {};
			let prevFaces = {};
			let prevFrameForBalls = -1;
			let prevFrame = -1;
			let prevT = clock.now();
			const t0 = prevT;
			let seenLast = false;
			let doneAt = Infinity;
			// 図の座標（その手の svg の座標）での点。transform（人ごと・手・パドル）をすべて含める
			const pt = (svg, el, x, y) => {
				const m = svg.getScreenCTM()?.inverse().multiply(el.getScreenCTM());
				if (!m) return undefined;
				return [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f];
			};
			const num = (el, a) => Number(el.getAttribute(a));
			const note = (key, d, limit, where) => {
				if (d > limit && d > (worst[key] ?? 0)) worst[key] = d, (worst[`${key}@`] = where);
			};
			const tick = (now) => {
				const dt = now - prevT;
				prevT = now;
				const fi = frames.findIndex((f) => f.style.display !== 'none');
				const svg = frames[fi];
				if (!svg) return resolve(['表示中の手がない']), false;
				const fresh = fi !== prevFrame && !!svg.querySelector('path[data-kind="ball"][data-fresh]');
				const where = `${fi + 1}手目`;
				if (fi === frames.length - 1) seenLast = true;
				if (seenLast && fi === 0 && doneAt === Infinity) doneAt = now + 1500;
				prevFrame = fi;
				// 手が切り替わったこまでは、球が2つ以上あると球の番号が入れ替わる（受けた人が打つ球を、その手の最初に並べるため）。
				// 見た目のつながりは「どれかの球の前の位置」から測る
				const switched = fi !== prevFrameForBalls;
				const lastBalls = (side) => Object.entries(last).filter(([k]) => (side ? k.startsWith('横のボール') : k.startsWith('ボール'))).map(([, v]) => v);
				const put = (k, p, limit, skip) => {
					if (!p) return;
					if (last[k] && !skip && dt < 40) {
						let d = Math.hypot(p[0] - last[k][0], p[1] - last[k][1]);
						if (switched && /ボール/.test(k)) d = Math.min(d, ...lastBalls(k.startsWith('横')).map((q) => Math.hypot(p[0] - q[0], p[1] - q[1])));
						// 1こま（16.7ms）あたりに直す（いくつも同時に測ると、こまの間がのびることがあるため）
						note(k, (d * 16.7) / Math.max(16.7, dt), limit, where);
					}
					next[k] = p;
				};
				const next = {};
				// 前の手の球の続き（startAt。path[data-kind="tail"]）のボールは、その手の球（data-kind="ball"）のあとの番号（data-k）。
				// 新しい球を出す手（fresh）でも、手の切れ目で前の手の球から続いているかを測る（コードレビューの指摘 2026-12-06）
				const ownBalls = svg.querySelectorAll('path[data-kind="ball"]').length;
				const isTail = (k) => Number(k) >= ownBalls && !!svg.querySelector('path[data-kind="tail"]');
				// 球の続きを次の手へ渡す手で、打った人が構えに戻るまで手が終わらず、球がネットの所で止まる（court-anim.ts の data-cut-late）
				if (svg.dataset.cutLate) issues.push(`${where}: 打った人が構えに戻り終えるのが、球がネットを越えるより ${svg.dataset.cutLate}ms 遅い（球がネットの所で止まる）`);
				// ボール（上から見た図）と人
				for (const ball of svg.querySelectorAll('.ball')) {
					const k = ball.dataset.k ?? '0';
					const hidden = ball.style.opacity === '0' || /translate\(-10 -10\)/.test(ball.getAttribute('transform') ?? '');
					if (hidden) delete last[`ボール${k}`];
					else put(`ボール${k}`, pt(svg, ball, 0, 0), 1.5, fresh && !isTail(k));
				}
				for (const g of svg.querySelectorAll('[data-player-id]')) {
					const c = g.querySelector('circle.body');
					put(`人 ${g.dataset.playerId}`, pt(svg, c, num(c, 'cx'), num(c, 'cy')), 1.5, false);
				}
				// 横から見た図の人: 手・ひじ・パドルの先
				for (const g of svg.querySelectorAll('[data-side-player]')) {
					const id = g.dataset.sidePlayer;
					const hand = g.querySelector('.side-hand');
					const elbow = g.querySelector('.side-elbow');
					const pad = g.querySelector('.side-paddle');
					if (hand) put(`横の${id}の手`, pt(svg, hand, num(hand, 'cx'), num(hand, 'cy')), 1.2, false);
					if (elbow) put(`横の${id}のひじ`, pt(svg, elbow, num(elbow, 'cx'), num(elbow, 'cy')), 1.2, false);
					if (pad) put(`横の${id}のパドルの先`, pt(svg, pad, num(pad, 'x2'), num(pad, 'y2')), 1.5, false);
				}
				// 横から見た図のボール: 前後（コートの奥行き）に止まっていたボールが、打つ高さ（data-h の最初）から前後に動き出したこまを、打つ瞬間とみなす
				// （ループで戻る・新しい球を出し直すときの動き出しは、打つ高さからではないので数えない）。
				// 上下の動きだけでは打つ瞬間にしない: 打つ前に弾ませる球（球出し・トラップ。data-pre）は、パドルの所で手から落とし（手の高さ 3ft）、
				// 弾んで打つ高さまで上がってから前へ飛ぶ。前は、手から落とし始めたこまを打つ瞬間とみなすことがあり（ボレーの打つ高さ 3.2ft が手の高さに近いため）、
				// 真下へ落ちる球と面の向きを比べて「57° ずれている」と出ていた（2026-11-30。drv001・vly002 の球出し）。今は弾んで上がった球を打つ瞬間を測る。
				// 面の位置は、動き出す前のこまと動き出したこまの、球に近いほうで測る（1こまのあいだにもパドルは進むため）。面の向きは、2つのこまを打つ瞬間の時刻で補う
				const paths = [...svg.querySelectorAll('path[data-kind="ball"]')];
				const faces = {};
				for (const g of svg.querySelectorAll('[data-side-player]')) {
					const pad = g.querySelector('.side-paddle');
					if (pad) faces[g.dataset.sidePlayer] = [pt(svg, pad, num(pad, 'x1'), num(pad, 'y1')), pt(svg, pad, num(pad, 'x2'), num(pad, 'y2'))];
				}
				for (const sb of svg.querySelectorAll('.side-ball')) {
					const k = sb.dataset.k ?? '0';
					const key = `${fi}:${k}`;
					// 上から見た図の同じボールが隠れている間（ループで消して出し直すとき）は測らない
					const top = [...svg.querySelectorAll('.ball')].find((b) => (b.dataset.k ?? '0') === k);
					const topHidden = !top || top.style.opacity === '0' || /translate\(-10 -10\)/.test(top.getAttribute('transform') ?? '');
					const p = num(sb, 'cx') < -5 || sb.style.opacity === '0' || topHidden ? undefined : pt(svg, sb, num(sb, 'cx'), num(sb, 'cy'));
					if (!p) {
						delete ballPrev[key];
						delete pending[key];
						delete last[`横のボール${k}`];
						continue;
					}
					put(`横のボール${k}`, p, 1.5, fresh && !isTail(k));
					const prev = ballPrev[key];
					const moving = prev && Math.hypot(p[0] - prev.p[0], p[1] - prev.p[1]) > 0.01;
					// 前後に動いたか（横から見た図の縦の向きが、コートの前後）
					const movingD = prev && Math.abs(p[1] - prev.p[1]) > 0.01;
					if (prev && movingD && prev.still >= 2 && !prev.checked) {
						prev.checked = true;
						const path = paths[Number(k)];
						const hitter = path?.dataset.hitter;
						const g = hitter ? svg.querySelector(`[data-side-player="${hitter}"]`) : undefined;
						const input = g ? JSON.parse(g.dataset.poseInput ?? '{}') : {};
						const h0 = Number(path?.dataset.h?.split(',')[0]);
						const fromHit = g && Number.isFinite(h0) && Math.abs(prev.p[0] - (input.x0 + h0 * input.k)) < 0.3 && Math.abs(prev.p[1] - input.faceY) < 1;
						const cands = [faces[hitter], prevFaces[hitter]].filter(Boolean);
						if (fromHit && cands.length) {
							const midOf = ([a, b]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
							const [a, b] = cands.reduce((x, y) => (Math.hypot(...midOf(x).map((v, i) => v - prev.p[i])) <= Math.hypot(...midOf(y).map((v, i) => v - prev.p[i])) ? x : y));
							const mid = midOf([a, b]);
							const miss = Math.hypot(prev.p[0] - mid[0], prev.p[1] - mid[1]);
							if (miss > 0.7) issues.push(`${where} ${hitter}（${path.dataset.type ?? ''}）: 打つ瞬間の面が球から ${miss.toFixed(1)}ft 離れている`);
							// 面の向き: 面の線に垂直な向きと、ボールの飛び出す向きの差（向きの表裏は問わない）。
							// 打つ瞬間は、動き出す前のこまと動き出したこまの間にある。速い振り（サーブは打つ所で1こまに約25°回る）では、
							// 2つのこまの面をただ平均すると、打つ瞬間がどちらのこまに近いかで最大 ±12° ほどずれる（2026-11-29。gam002 のサーブは
							// 打つ瞬間に 20° なのに、平均すると 27〜29° になって外れていた）。そこで次のこまのボールの速さから、
							// 動き出したこまが打つ瞬間の何 ms 後かを求め、2つのこまの面の向きを、打つ瞬間の時刻に合わせて補う（次のこまで測る）
							const angleOf = (f) => (f ? Math.atan2(f[1][1] - f[0][1], f[1][0] - f[0][0]) : undefined);
							pending[key] = {
								where,
								hitter,
								type: path.dataset.type ?? '',
								lateral: path.dataset.lateral !== undefined,
								bare: g.dataset.bare !== undefined,
								p0: prev.p,
								p1: p,
								dt1: dt,
								lines: [angleOf(prevFaces[hitter]), angleOf(faces[hitter])],
							};
						}
					} else if (pending[key] && moving) {
						// 動き出したこまの次のこまで、打つ瞬間の面の向きを測る
						const q = pending[key];
						delete pending[key];
						const dir = Math.atan2(q.p1[1] - q.p0[1], q.p1[0] - q.p0[0]);
						const [l0, l1] = q.lines;
						let line = l1 ?? l0;
						if (l0 !== undefined && l1 !== undefined) {
							// 面の線は向きの表裏がないので、180° の範囲で近い回り方にする
							let d = l1 - l0;
							d -= Math.PI * Math.round(d / Math.PI);
							// 打つ瞬間から動き出したこままでの時間 = 動き出したこまでボールが進んだ量 ÷ 次のこまのボールの速さ
							// （ボールは打った直後がいちばん速く、ゆっくり遅くなるので、2こまの速さはほぼ同じ）。こまが飛んだときは真ん中とみなす
							const v = Math.hypot(p[0] - q.p1[0], p[1] - q.p1[1]) / Math.max(1, dt);
							const since = v > 0 ? Math.hypot(q.p1[0] - q.p0[0], q.p1[1] - q.p0[1]) / v : 0;
							const u = dt < 40 && q.dt1 < 40 ? Math.max(0, Math.min(1, 1 - since / Math.max(1, q.dt1))) : 0.5;
							line = l0 + d * u;
							q.dbg = `（こまの間の面の回り ${((d * 180) / Math.PI).toFixed(1)}°、u ${u.toFixed(2)}、こま ${q.dt1.toFixed(0)}ms/${dt.toFixed(0)}ms）`;
						}
						let diff = Math.abs(((dir - line) * 180) / Math.PI) % 180;
						diff = Math.abs(90 - diff);
						// 3次元で動かす打ち方（data-lateral。フリック）は、横から見た線がパドルの軸（面の幅は描かない）なので、面の向きは測らない（2026-11-28）
						if (opts.angles && !q.lateral && !q.bare) issues.push(`（参考）${q.where} ${q.hitter}（${q.type}）: 面の向きの差 ${diff.toFixed(1)}°${q.dbg ?? ''}`);
						if (diff > 25 && !q.lateral && !q.bare) issues.push(`${q.where} ${q.hitter}（${q.type}）: 打つ瞬間の面の向きが、球の飛ぶ向きと ${diff.toFixed(0)}° ずれている`);
					}
					ballPrev[key] = { p, still: movingD ? 0 : (prev?.still ?? 0) + 1, checked: movingD ? (prev?.checked ?? false) : false };
				}
				prevFaces = faces;
				for (const k of Object.keys(next)) last[k] = next[k];
				prevFrameForBalls = fi;
				if (now < doneAt && now - t0 < 60000) return true;
				for (const k of Object.keys(worst)) if (!k.endsWith('@')) issues.push(`${worst[`${k}@`]} ${k}: 1こまで ${worst[k].toFixed(2)}ft 跳んだ`);
				resolve([...new Set(issues)]);
				return false;
			};
			// 画面の1こまごとに、図の時計を speed こま進め、こまごとに測る（図が動いたあとに測る）
			const pump = () => {
				for (let n = 0; n < SPEED; n++) if (!tick(clock.step())) return;
				clock.realRaf(pump);
			};
			clock.realRaf(pump);
		});

	// 画面の上に枠を並べて、いくつかずつ同時に測る（画面に見えていないとアニメーションが止まるため、見える所に置く）
	const box = document.createElement('div');
	box.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#111;display:grid;grid-template-columns:repeat(3,1fr);gap:2px;overflow:hidden';
	document.body.appendChild(box);
	const one = (p) =>
		new Promise((resolve) => {
			const f = document.createElement('iframe');
			f.style.cssText = 'width:400px;height:700px;border:0;transform:scale(0.45);transform-origin:0 0';
			const cell = document.createElement('div');
			cell.style.cssText = 'overflow:hidden;height:320px';
			cell.appendChild(f);
			box.appendChild(cell);
			f.onload = () => setTimeout(() => measure(f.contentWindow).then((r) => (cell.remove(), resolve([p, r]))), 800);
			const [path, q] = p.split('?');
			f.src = `${root}/drills/${path}/${q ? `?${q}` : ''}`;
		});
	const results = [];
	// 同時に測る数。多いとこまの間がのびて、跳びや向きを正しく測れないことがある
	const PAR = 3;
	for (let i = 0; i < list.length; i += PAR) results.push(...(await Promise.all(list.slice(i, i + PAR).map(one))));
	// 外れたドリルは、1つずつ測り直す（同時に測ると、ブラウザが重いときにこまの間がのびて、外れて見えることがあるため）。
	// 測り直しても外れたものだけを出す
	for (const r of results) if (r[1].length > 0) r[1] = (await one(r[0]))[1];
	box.remove();
	const bad = results.map(([p, r]) => [p.split('/')[1], r]).filter(([, r]) => r.length > 0);
	if (bad.length === 0) return `${results.length} 図: 全部 OK`;
	return `${results.length} 図中 ${bad.length} で外れ:\n` + bad.map(([id, r]) => `${id}\n  ${r.join('\n  ')}`).join('\n');
})();
