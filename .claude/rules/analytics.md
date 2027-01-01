---
paths:
  - "src/worker.ts"
  - "src/client/pv.ts"
  - "src/lib/analytics.ts"
  - "src/pages/stats.astro"
  - "src/pages/index.astro"
  - "scripts/analytics/**"
  - "docs/analytics.md"
---
# アクセス記録と Stats

- アクセス記録に、IP・User-Agent の全文・リファラーの URL 全体・Cookie を保存しない（`docs/analytics.md`）
- 記録されるパスと流入元は、誰でも `/api/pv` に送れる値。公開するページ（Stats、トップの Popular）や Markdown の出力にそのまま出すと、好きな文字列を載せられてしまう。パスはサイトに実在するページに一致するものだけを数え、表示名とリンク先はサイト側の一覧から取る。流入元は `src/lib/analytics.ts` の `RULES` に当たるものだけ名前を出し、それ以外は「その他」にまとめる
- 公開するのは集計値だけ。国別は出さず、2 件未満の流入元は「その他」にまとめる（件数が少ないと、1 件のアクセスがだれのものかを推測する手がかりになるため）
- 集計はビルド時に行い、静的なページに埋め込む（表示のたびに Worker を動かさない）。トークンがないとき・取得に失敗したときは、ビルドを止めずに、その部分を出さない
- 集計に使うのは、Account Analytics: Read だけの読み取り専用トークン（GitHub Secrets の `CF_ANALYTICS_READ_TOKEN`）。デプロイ用のトークンは、ビルドのステップに渡さない
- 記録する項目・公開する項目を変えたら、`/privacy/` と `docs/analytics.md` を直す
