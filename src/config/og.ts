/**
 * 共有のプレビュー画像（src/pages/og/）の大きさ・余白・枠の形（単位は px）。
 * ドリルごとの画像の CSS（src/pages/og/[id].astro）と、ビルダーのカードで右の図の枠だけを切り抜くところ（src/components/builder/Builder.tsx）が、どちらもここから読む。
 */
export const ogLayout = {
	width: 1200,
	height: 630,
	/**
	 * 画像の外側の余白。LINE はカードの形に合わせて左右を少し切る（1200px 幅で片側40px ほど）。
	 * X は上下を少し切ることがある。タイルが切れないように、余白をそれより広く取る。
	 */
	padX: 64,
	padY: 36,
	/** ドリルごとの画像の、右の列（図の枠）の幅 */
	diagramW: 400,
	/** 枠（タイル）の角の丸み */
	radius: 28,
};

/** ドリルごとの画像の、右の図の枠（タイル）の位置と大きさ（画像の左上から） */
export const ogDiagramTile = {
	x: ogLayout.width - ogLayout.padX - ogLayout.diagramW,
	y: ogLayout.padY,
	w: ogLayout.diagramW,
	h: ogLayout.height - ogLayout.padY * 2,
	r: ogLayout.radius,
};

/**
 * 共有のプレビュー画像の配色と、CSS に渡す余白（define:vars で --padX・--padY になる）。サイトの画面の配色とは別に持つ。
 * 深い緑（練馬ピックルのロゴの緑）を主役に、生成りとライムを合わせる（6割・3割・1割）。
 */
export const og = {
	bg: '#123521',
	tile: '#1b4a2f',
	green: '#23663f',
	green2: '#2e7a4c',
	paper: '#f4f1e6',
	ink: '#10241a',
	lime: '#c6df4a',
	padX: `${ogLayout.padX}px`,
	padY: `${ogLayout.padY}px`,
};
