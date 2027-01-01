---
paths:
  - "scripts/weekly/**"
  - "scripts/validate-weekly.mjs"
  - ".github/workflows/weekly-report.yml"
  - "src/lib/watch.ts"
  - "src/lib/graph.ts"
  - "src/lib/weekly-html.ts"
  - "src/pages/weekly/**"
  - "src/pages/tags/**"
---
# Weekly Tech Note の自動生成と表示

Weekly の本文は、AI（Cloudflare Workers AI）が外部の情報から生成する。AI に決めさせる範囲を狭くし、残りはスクリプトが決める、という方針で作っている。

- AI には項目 ID と（照合用の）タイトルだけを返させ、リンクはスクリプトが収集した URL から差し込む。タイトルが一致しない参照は捨てる。リリースのステータス（GA / Public Preview など）と OSS の種別は AI ではなくスクリプトが原文の表記から判定する（`lib.mjs`）。Pickup は海外 3 本と国内 2 本の枠。項目をどの技術に振り分けるかも、AI ではなくスクリプトが決める（`sources.mjs` の `techsOf`。OSS のリリースは repo、それ以外は `TECHS` の語がタイトルにあるか、本文に 2 回以上出るとき。本文に 1 回出るだけの項目は振り分けない）
- 関連書籍（広告）も AI には選ばせない。`scripts/weekly/books.mjs` の一覧からスクリプトが選び、発行された URL をそのまま入れる
- SNS で紹介する文（`scripts/weekly/sns.mjs`）は、frontmatter の対象期間と注目ポイントから機械的に組み立てて、PR コメントに添える。投稿は人が行う（自動で投稿しない）
- Weekly の表の見出しは、表示側が読んでいる。`src/lib/weekly-html.ts` は 1 列目の見出し（種別／技術／プロジェクト／ステータス／提供元）で表の体裁を決め、`src/lib/watch.ts` は「技術ウォッチ」（技術 / リリース / 今週の動き）と「OSS リリース」（プロジェクト / 種別 / 主な変更 / 公開日）の見出しで年表を作る。見出しを変えるときは、この 2 つと skill `weekly-tech-report` のテンプレートを合わせて直す
- `src/lib/weekly-html.ts` が HTML に差し込むのは、対応表にある固定の class 名だけにする（本文の文字列を属性に入れない）。Markdown の処理系（Sätteri）が rehype プラグインを使えないので、ページ側（`src/pages/weekly/[...slug].astro`）で `set:html` している
- `src/lib/watch.ts` は、Weekly の表のセルを HTML に変換しない。文字・リンク（`https://` だけ）・コードの並びに分解し、`InlineText` が要素として出す
- Topics の「Connections」の図（`src/lib/graph.ts`）は、Weekly の本文を 1 行ずつ（表の 1 行・箇条書きの 1 行を 1 項目として）読み、同じ項目に出てくる名前の組と、その項目のテーマを数える（「製品・技術 — テーマ — 製品・技術」）。数える名前は `TECHS` と `graph.ts` の製品の一覧で、テーマは `graph.ts` の `THEMES` のキーワードで、項目ごとに 1 つだけ決める（AI は使わない）。テーマの付き方がおかしいときは、`THEMES` のキーワードを直す。「関連書籍」の節は広告なので数えない
- 自動マージの条件と、指摘が出たときの流れ: `docs/RELEASE.md` の「Weekly Tech Note」
