import type { PostKind } from "./posts";

// OGP 画像（共有したときに出る画像）の大きさとパス。画像そのものは src/lib/og.ts が作り、src/pages/og/ が出力する
export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;

/** 種類も題もないページ（トップ・一覧・問い合わせなど）に使う画像 */
export const DEFAULT_OG_PATH = "/og/default.png";

/** 記事・ウィークリーの詳細ページの画像 */
export const ogPath = (kind: PostKind, id: string) => `/og/${kind}/${id}.png`;
