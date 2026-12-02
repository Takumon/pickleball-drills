/**
 * 左のサイドバーを開くか閉じるか（Head.astro と Sidebar.astro が使う）。
 * - 画面の幅が 50rem 以上でサイドバーが出るページだけで切り替える。50rem 未満は Starlight のメニューのボタンのまま。
 * - 閉じているときは html に data-sidebar-closed を付ける。見た目は custom.css が決める。
 * - 押した結果はその端末に残す（localStorage）。まだ残っていないときは、幅が 72rem 未満なら閉じ、72rem 以上なら開く。
 */

/** 残しておく所の名前。値は 'open' か 'closed' */
export const SIDEBAR_KEY = 'pickleball-drills:sidebar';

/** まだ残っていないときに、サイドバーを開いておく幅 */
export const SIDEBAR_OPEN_QUERY = '(min-width: 72rem)';

/** 閉じているときに html に付ける属性 */
export const SIDEBAR_CLOSED_ATTR = 'data-sidebar-closed';
