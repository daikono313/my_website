# my_website

## 大前提: 無料枠のみ
- **有料プラン・従量課金が発生する機能は使わない**（Cloudflare・GitHub・その他すべて）。提案や実装の前に無料枠で使えるかを確認し、上限（リクエスト数・保存期間など）がある場合はそれも明記する。
- 有料機能が必要になりそうな場合は、実装せずに無料の代替案と一緒にユーザーへ相談する。
- 現在使っている無料枠: Cloudflare Workers Free（静的アセット配信・Workers Previews・`/api/*` の Worker・Workers Logs）、Cloudflare Turnstile、Google Apps Script（MailApp は1日100通まで）、Cloudflare Workers AI（1日 10,000 Neurons。Free プランは超過してもエラーになるだけで課金されない）、Cloudflare Web Analytics、Workers Analytics Engine（書き込み1日10万件・クエリ1日1万回、保持3か月）、GitHub Free（公開リポジトリの Actions・ブランチ保護）、Google Search Console（検索での表示状況の確認。サイトには何も埋め込まない）

## 運用

- GitHub アカウントは daikono313（git/gh とも自動切替済み）。
- **push / PR 作成前に必ず `/prepush-security-review` を実行する**。pre-push hook が `.security-review/<SHA>.md` の `Verdict: PASS` を要求する。PR 作成後はレポートを PR コメントに投稿する。
- **マージは人が行う。例外は Weekly Tech Note の PR だけ**（`weekly/<weekStart>` ブランチで、変更が `src/content/weekly/<weekStart>.md` だけのもの）。内容を確認したうえで、CI が通れば自動でマージしてよい（2026-12-13 にユーザーが決めた方針）。内容の確認（AI）の指摘が出て残っている PR は、Claude が直す → push → 別のエージェントで再確認 → 問題がなければマージ、まで行ってよい（人の承認は不要。2026-12-17 の方針）。
- 依存パッケージの脆弱性: `.github/workflows/audit-fix.yml` が毎日 `npm audit` を調べる。lock ファイルの更新だけで直せるものは、`fix/npm-audit-auto` ブランチで PR を自動で作る（マージは人が行う）。high 以上が自動で直せないときは Issue を作る（この状態では検査が失敗し、デプロイと Weekly が止まる）。そのときは `package.json` の `overrides` で、修正済みの版が入る組み合わせに固定する（例: #44、#55）
- リリースフロー: docs/RELEASE.md

## サイト構成

Astro の静的サイトを Cloudflare Workers（Worker 名 `de`）で配信している。本番は https://de.daisuke-harato.workers.dev

### ページ（上部バー: 左にタブ Home / Articles / Weekly Tech Note / Stats / Contact、右に常設の検索欄 → `/search/?q=`）
| URL | ファイル | 内容 |
|---|---|---|
| `/` | `src/pages/index.astro` | Profile（名前・紹介文・リンク）→ Skills → Projects → GitHub 統計 → Popular（直近 30 日によく読まれた 3 件。集計を取得できないときは出さない）→ Articles（最新3件）→ Weekly Tech Note（最新3件）→ Contact（受け付けている内容と、フォームへのリンク） |
| `/contact/` | `src/pages/contact/index.astro` + `src/client/contact.ts` | 問い合わせフォーム（概要・メールアドレス・内容。3つすべて入力するまで送信不可）。送信先のアドレスはサイトに一切出さない |
| `/privacy/` | `src/pages/privacy.astro` | プライバシーポリシー・免責事項（問い合わせ・アクセス解析・広告の扱い）。フッターからリンク。アクセス記録・フォーム・広告の仕組みを変えたらここも直す |
| `/api/contact` | `src/worker.ts` | フォームの受付。Origin 確認 → 入力検証 → Turnstile 検証 → Google Apps Script に転送（Apps Script が Gmail で送る） |
| `/articles/` `/articles/<slug>/` | `src/pages/articles/` + `src/client/article.ts` | 手書きの技術記事の一覧と詳細。詳細には、読了時間の目安、目次（1400px 以上の画面では本文の右に固定。読んでいる節に印が付く）、コードブロックの「コピー」ボタン |
| `/weekly/` `/weekly/<weekStart>/` | `src/pages/weekly/` | Weekly Tech Note の一覧と詳細（注目ポイント・節へのリンク・前後の週へのリンク・AI 生成の注記）。本文は 今週のアクション → トレンド → 技術ウォッチ → OSS リリース → リリースノート（製品別）→ AI × データ → Pickup 記事 → 関連書籍（広告）|
| `/api/pv` | `src/worker.ts` + `src/client/pv.ts` | ページ表示の記録（本番のみ）→ Workers Analytics Engine。SQL での分析方法は docs/analytics.md（`npm run pv -- "<SQL>"`。直近 7 日の要約は `npm run pv:report`） |
| `/stats/` | `src/pages/stats.astro` + `src/lib/analytics.ts` + `src/client/tooltip.ts` | アクセス状況（Stats タブ）。ビルド時に Workers Analytics Engine を集計して埋め込む（毎朝の定期ビルドで更新。noindex）。数字のタイル・日別の棒グラフ（SVG）・よく見られたページ・流入元・端末。公開するのは集計値だけで、国別は出さない。パスは実在するページだけ、流入元は決まった名前だけを出す（docs/analytics.md） |
| `/search/` | `src/pages/search.astro` + `src/client/search.ts` | キーワード・種類・タグによる検索。`?q=` `?kind=` `?tag=` で条件を共有できる |
| `/tags/` `/tags/<slug>/` | `src/pages/tags/` + `src/lib/tags.ts` + `src/lib/watch.ts` | 画面上の名前は「Topics」（製品・技術ごとの動きと記事。URL は `/tags/` のまま）。Weekly 一覧の「製品・技術ごとに見る」ボタンとフッターから開く。タグ別の一覧（静的なページなので検索エンジンに載る）。記事と Weekly を分けて並べる。毎週追っている技術（`scripts/weekly/sources.mjs` の `TECHS`）のページには、Weekly の「技術ウォッチ」と「OSS リリース」の表から作った年表（Timeline）を出す。`/tags/` の上には「技術 × 週」の濃淡の表（Tech watch）を出す。投稿が 1 件だけで年表もないタグは noindex で、サイトマップにも載せない。表記ゆれ（Airflow と Apache Airflow など）は `tags.ts` の `ALIASES` で 1 つにまとめる |
| `/search-index.json` | `src/pages/search-index.json.ts` | 検索インデックス（ビルド時に生成） |
| `/og/default.png` `/og/articles/<slug>.png` `/og/weekly/<weekStart>.png` | `src/pages/og/[...path].png.ts` + `src/lib/og.ts` | 共有したときに出る画像（OGP 画像。1200×630 の PNG）。ビルド時に sharp で作る静的ファイルで、配信に Worker は使わない。記事・Weekly は題とタグ入りの 1 枚ずつ、それ以外のページは共通の 1 枚。文字は `src/og/` に置いたフォント（BIZ UDPGothic。SIL Open Font License）だけで描く |
| `/googlee0144773869e051b.html` | `public/` + `src/worker.ts` | Google Search Console の所有確認ファイル（消すと確認が外れる）。静的配信は `/〜.html` を `/〜` に転送するので、このパスだけ Worker が転送なしで返す |
| `/sitemap.xml` `/robots.txt` `/llms.txt` `/llms-full.txt` `/rss.xml` | `src/pages/*.ts` | 検索エンジン・AI 向けのサイトマップ・クロール許可・サイト案内・記事全文・RSS（ビルド時に生成。404・検索は noindex で除外） |

### コンテンツとデータ
| 置き場所 | 内容 | 追加方法 |
|---|---|---|
| `src/content/articles/*.md` | 技術記事。frontmatter の `summary`（要点）・`faq`・`updated` は任意で、要点ボックス・よくある質問・構造化データになる | 手で書いて PR。書き方は skill `seo-aio-article`（SEO・AIO） |
| `src/content/weekly/<weekStart>.md` | Weekly Tech Note | 毎週月曜に GitHub Actions + Workers AI が自動生成して PR → 内容の確認（AI）で指摘がなく CI が通れば自動でマージしてデプロイ。指摘があるとき・確認できなかったときは PR を残し、Claude（または人）が直して再確認してからマージ。手動で作り直すときは skill `weekly-tech-report` |
| `src/content.config.ts` | 上記2つの frontmatter スキーマ | |
| `src/data/profile.ts` | プロフィール・スキル・強調するリポジトリ | 手で編集 |
| `src/lib/github.ts` | GitHub 統計（ビルド時に API から取得。公開リポジトリのみ） | |

### コード構成
- `src/worker.ts`: Worker のエントリ。`wrangler.jsonc` の `run_worker_first` で `/api/*`（と Search Console の所有確認ファイル）だけを処理し、それ以外は静的ファイルをそのまま返す（Worker の実行回数を使わない）
- `src/layouts/Base.astro`: 全ページ共通（head、タブ、フッター、本番だけ Web Analytics と `/api/pv` への記録）。head に canonical（常に本番 URL）・OGP（画像は `image` で渡したパス。既定は `/og/default.png`）・JSON-LD を出す
- `src/lib/seo.ts`: 構造化データ（JSON-LD。トップは ProfilePage、一覧は CollectionPage、詳細は TechArticle、パンくずは BreadcrumbList）の組み立てと、`<script type="application/ld+json">` に安全に埋め込むためのエスケープ（`jsonLd()`）
- `src/components/`: `SiteNav`（タブ）、`PageHeader`（見出し）、`PostCards`（トップのカード）、`PostList`（一覧）、`RankedBars`（順位つきの横棒。Stats で使う）、`TagList`（タグ → タグ別の一覧 `/tags/<slug>/` へのリンク）
- `src/lib/posts.ts`: 記事とウィークリーを共通の `Post` 型で扱う（一覧・トップ・検索で共用）
- `src/lib/tags.ts`: タグの URL 用の文字列（`tagSlug`）、タグごとのまとめ（`groupByTag`）、タグの重なりで選ぶ関連リンク（`relatedByTags`。記事の詳細に「関連する Weekly Tech Note」、Weekly の詳細に「関連する記事」を出す。重なるものがなければ出さない）
- `src/styles/global.css`: スタイルはこの1ファイル。色は `:root` の変数で、ダークモードに対応
- `scripts/weekly/`: Weekly Tech Note の自動生成（`sources.mjs` 情報源と、毎週かならず追う主要な技術 `TECHS`（dbt・dlt・Apache Iceberg など。「技術ウォッチ」の表の行） / `collect.mjs` 収集 / `generate.mjs` Workers AI で生成・描画 / `review.mjs` 生成した文を出典と照らす内容の確認（自動マージしてよいかの判定） / `auto-review.sh` 自動診断レポート / `sns.mjs` SNS（LinkedIn など）で紹介する文。frontmatter の対象期間と注目ポイントから機械的に組み立てて PR コメントに添える。投稿は人が行う）。AI には項目 ID と（照合用の）タイトルだけを返させ、リンクはスクリプトが収集した URL から差し込む。タイトルが一致しない参照は捨てる。リリースのステータス（GA / Public Preview など）と OSS の種別は AI ではなくスクリプトが原文の表記から判定する（`lib.mjs`）。Pickup は海外 3 本と国内 2 本の枠。項目をどの技術に振り分けるかも、AI ではなくスクリプトが決める（`sources.mjs` の `techsOf`。OSS のリリースは repo、それ以外は `TECHS` の語がタイトルにあるか、本文に 2 回以上出るとき。本文に 1 回出るだけの項目は振り分けない）
- `src/lib/watch.ts`: Weekly の本文（Markdown）の表を、技術ごと・週ごとの年表にまとめ直す。セルの Markdown は HTML に変換せず、文字・リンク（https だけ）・コードの並びに分解して、`InlineText` が要素として出す（`set:html` を使わない）。Weekly の表の見出し（技術 / リリース / 今週の動き、プロジェクト / 種別 / 主な変更 / 公開日）を変えたら、ここも合わせる
- `src/lib/weekly-html.ts`: Weekly の本文の HTML に、ビルド時に class を付ける（`` `GA` `` などのステータスを色付きのバッジに、表を `wk-table` に）。差し込むのは対応表にある固定の class 名だけ。Markdown の処理系（Sätteri）は rehype プラグインを使えないので、ページ側（`src/pages/weekly/[...slug].astro`）で `set:html` する

### 守ること
- **CSP**（`public/_headers`）: インラインのスクリプト・スタイルは使わない（`style="..."` も不可）。スクリプトは `src/client/` に置き、Astro に外部ファイルとして出力させる。例外は実行されない構造化データ（`type="application/ld+json"`）だけで、必ず `jsonLd()` を通して出力する。外部の画像は `img-src` で許可したもしもアフィリエイトのバナー（`image.moshimo.com`・`i.moshimo.com`）だけ
- クライアント JS で DOM を組み立てるときは `textContent` を使い、`innerHTML` は使わない
- コンテンツの Markdown: `javascript:` などの危険なリンクは書かない。生の HTML は **記事（articles）だけ** 許可し、`<details>` `<kbd>` `<figure>` `<a>` `<img>`（自サイトの画像と、もしものバナー広告）など表示用のものに限る。`<script>` `<iframe>` `<form>` `<style>` `<svg>` など、`on〜` 属性・`style` 属性は禁止（CSP でも動かない。もしものバナー広告のコードに付く `style="border:none;"` だけは `scripts/security-scan.sh` が例外にする）。AI が生成する Weekly は生の HTML を一切禁止（`scripts/security-scan.sh` が検出する）
- 広告（アフィリエイトリンク）は ASP の URL だけを Markdown のリンクにする（もしもアフィリエイトのテキストリンクの `href`。`[商品名](https://af.moshimo.com/af/c/click?...)`）。リンクの前に「PR」ラベルが CSS で自動で付く（`src/styles/global.css` の ASP ドメイン一覧。ステマ規制対応。新しい ASP を使うときはドメインを足し、`scripts/weekly/lib.mjs` の `AD_HOSTS` にも足す。リンク確認で広告リンクにアクセスしないため）。バナー広告（画像）は **もしもアフィリエイトだけ・記事（articles）だけ** で、もしもが発行したコードを 1 文字も変えずに貼る（規約で広告ソースの変更・バナーの加工が禁止。大きさは `.prose img` で本文の幅に収まるだけ）。それ以外の ASP の `<img>`・`<script>` は貼らない（CSP で表示されない）。バナーを載せるとページ表示のたびに閲覧者のブラウザがもしもに接続するので、`/privacy/` の記載と合わせておく。Weekly は末尾の「関連書籍」に 1 冊だけ。AI には選ばせず・書かせず、`scripts/weekly/books.mjs` の一覧からスクリプトが選んで、発行された URL をそのまま入れる（直近 3 号と重ならない本を、その週の内容との関係で決める）。本を足すときは、もしもが発行したリンクを `books.mjs` に書く。書き方は skill `seo-aio-article` の「5.1 広告」
- アクセス記録に IP・UA 全文・リファラーの URL 全体・Cookie を保存しない（docs/analytics.md）
- アクセス記録のパスと流入元は、誰でも `/api/pv` に送れる値。公開するページ（Stats）にそのまま出さない（実在するページ・決まった名前に当たるものだけを出す）。グラフは SVG の属性と CSS の class で描き、インラインの style を使わない
- 問い合わせの送信先アドレスは Apps Script のスクリプトプロパティにだけ置く。リポジトリ・Worker・ページに書かない

## Cloudflare の設定確認（cf CLI）
- `npx cf ...`（devDependency の公式 CLI、技術プレビュー版をバージョン固定）で Cloudflare の設定を確認できる
- 認証は **読み取り専用トークン**（テンプレート「Read all resources」）。direnv が macOS キーチェーン（`cloudflare-readonly-my_website` / `cloudflare-account-id-my_website`）から `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` に読み込む。値を表示・出力・コミットしない
- **確認だけに使う**。設定の変更は Cloudflare ダッシュボードか、リポジトリの設定（`wrangler.jsonc`、`public/_headers`）を変えて PR → CI デプロイで行う
- コマンドは `npx cf cli search "<やりたいこと>"` で探す（検索語にドメイン・ID・トークンなどを入れない）。例:
  - `npx cf auth whoami` / `npx cf workers scripts search` / `npx cf workers deployments list <script>`
  - `npx cf workers-builds workers previews list` / `npx cf rum site-info get`

