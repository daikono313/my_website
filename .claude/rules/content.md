---
paths:
  - "src/content/**"
---
# コンテンツ（記事と Weekly の Markdown）

- 記事を書く・直すときは skill `seo-aio-article`、Weekly を手で作る・直すときは skill `weekly-tech-report` を使う
- コンテンツの Markdown: `javascript:` などの危険なリンクは書かない。生の HTML は **記事（articles）だけ** 許可し、`<details>` `<kbd>` `<figure>` `<a>` `<img>`（自サイトの画像と、もしものバナー広告）など表示用のものに限る。`<script>` `<iframe>` `<form>` `<style>` `<svg>` など、`on〜` 属性・`style` 属性は禁止（CSP でも動かない。もしものバナー広告のコードに付く `style="border:none;"` だけは `scripts/security-scan.sh` が例外にする）。AI が生成する Weekly は生の HTML を一切禁止（`scripts/security-scan.sh` が検出する）
- 広告（アフィリエイトリンク）は ASP の URL だけを Markdown のリンクにする（もしもアフィリエイトのテキストリンクの `href`。`[商品名](https://af.moshimo.com/af/c/click?...)`）。リンクの前に「PR」ラベルが CSS で自動で付く（`src/styles/global.css` の ASP ドメイン一覧。ステマ規制対応。新しい ASP を使うときはドメインを足し、`scripts/weekly/lib.mjs` の `AD_HOSTS` にも足す。リンク確認で広告リンクにアクセスしないため）。バナー広告（画像）は **もしもアフィリエイトだけ・記事（articles）だけ** で、もしもが発行したコードを 1 文字も変えずに貼る（規約で広告ソースの変更・バナーの加工が禁止。大きさは `.prose img` で本文の幅に収まるだけ）。それ以外の ASP の `<img>`・`<script>` は貼らない（CSP で表示されない）。バナーを載せるとページ表示のたびに閲覧者のブラウザがもしもに接続するので、`/privacy/` の記載と合わせておく。Weekly は末尾の「関連書籍」に 1 冊だけ。AI には選ばせず・書かせず、`scripts/weekly/books.mjs` の一覧からスクリプトが選んで、発行された URL をそのまま入れる（直近 3 号と重ならない本を、その週の内容との関係で決める）。本を足すときは、もしもが発行したリンクを `books.mjs` に書く。書き方は skill `seo-aio-article` の「5.1 広告」
- タグの表記は既存のものに合わせる（`/tags/` で確認できる）。表記がゆれると、Topics のページが分かれる。同じものを指す別の表記は、`src/lib/tags.ts` の `ALIASES` に足す
