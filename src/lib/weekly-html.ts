// Weekly Tech Note の本文（Markdown から Astro が作った HTML）に、見た目のための class を付ける（ビルド時に動く）
// Weekly の Markdown は生の HTML を禁止しているので、class はここで付ける。
// - ステータスや種別（`GA` のようにコードの記法で書かれたもの）を、色付きのバッジにする
// - 表に、1 列目の見出しに応じた class を付ける（列の幅や、スマホ幅での並べ方を表ごとに変えるため）
// 入力は Astro が出力した HTML で、差し込むのは下の対応表にある固定の class 名だけ（本文の文字列を属性に入れない）

// ラベル → バッジの色（global.css の .badge-*）。ラベルは scripts/weekly/lib.mjs の STATUS_ORDER・releaseKind と、generate.mjs の kindOf に合わせる
const BADGES: Record<string, string> = {
  "非推奨・廃止": "danger",
  今後の変更: "warn",
  変更: "warn",
  GA: "ok",
  "Public Preview": "info",
  "Private Preview": "info",
  Beta: "info",
  "Other News": "plain",
  メジャー: "warn",
  マイナー: "ok",
  パッチ: "plain",
  プレリリース: "info",
  リリース: "plain",
  OSS: "plain",
  記事: "plain",
};

/** ラベル（GA・メジャーなど）に対応するバッジの class。対応表にないラベルは無色 */
export const badgeClass = (label: string) => `badge badge-${Object.hasOwn(BADGES, label) ? BADGES[label] : "plain"}`;

// 1 列目の見出し → 表の class
const TABLES: Record<string, string> = { 種別: "wk-actions", 技術: "wk-tech", プロジェクト: "wk-oss", ステータス: "wk-status", 提供元: "wk-ai" };

export function decorateWeeklyHtml(html: string): string {
  return html
    .replace(/<code>([^<]{1,20})<\/code>/g, (m, label: string) => (Object.hasOwn(BADGES, label) ? `<span class="badge badge-${BADGES[label]}">${label}</span>` : m))
    .replace(/<table>([\s\S]*?)<\/table>/g, (_, inner: string) => {
      const headers = [...inner.matchAll(/<th[^>]*>([^<]*)<\/th>/g)].map((m) => m[1].trim());
      const first = headers[0] ?? "";
      // 以前の形式の OSS の表（最後の列が「主な変更」）には、列ごとの体裁を当てない
      const known = Object.hasOwn(TABLES, first) && !(first === "プロジェクト" && headers.at(-1) !== "公開日");
      const cls = known ? ` ${TABLES[first]}` : "";
      return `<table class="wk-table${cls}">${inner}</table>`;
    });
}
