// Weekly Tech Note の末尾「関連書籍」に載せる本（広告。もしもアフィリエイトの、楽天市場のテキストリンク）
// AI には選ばせない・書かせない。generate.mjs が、この一覧から毎週 1 冊を選んで入れる（pickBook）
// 本を足すとき:
// - url は、もしもが発行したテキストリンクの href をそのまま書く（先頭が // なら https: を付ける）。ID やコードを自分で組み立てない
// - desc は、書名・出版社の紹介から分かる事実だけ（読んでいない本の感想・効果を約束する表現を書かない）
// - match は、その週の内容と関係が深いかを見るための語（選んだ項目のタイトルと照らす）
// リンクの前の「PR」ラベルは、CSS が自動で付ける（src/styles/global.css）。本文に PR と書かない
export const BOOKS = [
  {
    title: "実践的データ基盤への処方箋（ゆずたそ ほか）",
    url: "https://af.moshimo.com/af/c/click?a_id=5923774&p_id=54&pc_id=54&pl_id=616&url=https%3A%2F%2Fitem.rakuten.co.jp%2Fbook%2F16916741%2F",
    shop: "楽天市場",
    desc: "データ整備、データ基盤システムの構築、データ分析組織の立ち上げのノウハウを扱う書籍。",
    match: /governance|catalog|data quality|lineage|data platform|データ基盤|ガバナンス|カタログ|品質/i,
  },
  {
    title: "データ指向アプリケーションデザイン 第2版（Martin Kleppmann）",
    url: "https://af.moshimo.com/af/c/click?a_id=5923774&p_id=54&pc_id=54&pl_id=616&url=https%3A%2F%2Fitem.rakuten.co.jp%2Fbook%2F18805310%2F",
    shop: "楽天市場",
    desc: "信頼性・拡張性・保守性の高い分散システム設計の原理を扱う書籍。",
    match: /iceberg|delta|lakehouse|transaction|replication|consisten|storage|分散|トランザクション/i,
  },
  {
    title: "[増補改訂]ビッグデータを支える技術（西田圭介）",
    url: "https://af.moshimo.com/af/c/click?a_id=5923774&p_id=54&pc_id=54&pl_id=616&url=https%3A%2F%2Fitem.rakuten.co.jp%2Fbook%2F16601726%2F",
    shop: "楽天市場",
    desc: "ラップトップ 1 台でデータ基盤のしくみを学べる書籍。",
    match: /spark|kafka|streaming|batch|airflow|workflow|ストリーミング|バッチ|ワークフロー/i,
  },
  {
    title: "データエンジニアリングの基礎（Joe Reis ほか）",
    url: "https://af.moshimo.com/af/c/click?a_id=5923774&p_id=54&pc_id=54&pl_id=616&url=https%3A%2F%2Fitem.rakuten.co.jp%2Fbook%2F17781645%2F",
    shop: "楽天市場",
    desc: "データエンジニアリングのライフサイクルを軸に、データプロジェクトで失敗しないための考え方を扱う書籍。",
    match: /pipeline|ingest|\\betl\\b|\\belt\\b|orchestrat|\\bdbt\\b|\\bdlt\\b|dagster|パイプライン/i,
  },
  {
    title: "達人に学ぶDB設計徹底指南書 第2版（ミック）",
    url: "https://af.moshimo.com/af/c/click?a_id=5923774&p_id=54&pc_id=54&pl_id=616&url=https%3A%2F%2Fitem.rakuten.co.jp%2Fbook%2F17928840%2F",
    shop: "楽天市場",
    desc: "データベースの論理設計と物理設計を扱う書籍。",
    match: /schema|modeling|constraint|index|clustering|\\bsql\\b|スキーマ|モデリング|設計/i,
  },
  {
    title: "大規模言語モデル入門（山田育矢 ほか）",
    url: "https://af.moshimo.com/af/c/click?a_id=5923774&p_id=54&pc_id=54&pl_id=616&url=https%3A%2F%2Fitem.rakuten.co.jp%2Fbook%2F17537882%2F",
    shop: "楽天市場",
    desc: "大規模言語モデルの理論と、transformers を使った実装を扱う入門書。",
    match: /\\bllm\\b|language model|transformer|embedding|fine-tun|言語モデル|埋め込み/i,
  },
  {
    title: "生成AIのためのデータ基盤設計 AIエージェントとRAGを支えるデータ準備、品質管理、ガバナンス（Navnit Shukla）",
    url: "https://af.moshimo.com/af/c/click?a_id=5923774&p_id=54&pc_id=54&pl_id=616&url=https%3A%2F%2Fitem.rakuten.co.jp%2Fbook%2F18892766%2F",
    shop: "楽天市場",
    desc: "AI エージェントと RAG のためのデータ準備・品質管理・ガバナンスを扱う書籍。",
    match: /agent|\\brag\\b|\\bmcp\\b|genai|generative|semantic|エージェント|生成ai/i,
  },
];

const DAY = 86400 * 1000;

// その週に載せる 1 冊を決める（同じ入力なら、いつも同じ本になる）
// - 直近の号（recentUrls）に載せた本は外す
// - その週に選んだ項目のタイトル（texts）と関係が深い本を優先する
// - 同点のときは、週ごとに先頭をずらした順（一覧の順を週番号で回す）で決める
export function pickBook({ weekStart, texts = [], recentUrls = [] }) {
  const recent = new Set(recentUrls);
  const pool = BOOKS.filter((b) => !recent.has(b.url));
  const candidates = pool.length ? pool : BOOKS;
  const offset = Math.floor(Date.parse(`${weekStart}T00:00:00Z`) / (7 * DAY)) % BOOKS.length;
  const order = (b) => (BOOKS.indexOf(b) - offset + BOOKS.length) % BOOKS.length;
  const score = (b) => texts.filter((t) => b.match.test(t)).length;
  return candidates.toSorted((a, b) => score(b) - score(a) || order(a) - order(b))[0];
}

// Markdown の 1 行（リンクの URL は、発行されたものを変えずに入れる）
export const bookLine = (b, safeText) => `- [${safeText(b.title)}](${b.url})（${b.shop}）: ${safeText(b.desc)}`;
