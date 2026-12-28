// Weekly Tech Note の情報源（自動収集・Claude による手動作成の両方で使う唯一のリスト）
// category: platform（製品リリースノート）/ oss / ai / blog
// region（blog のみ）: global（海外。Pickup の海外枠）/ ja（国内。Pickup の国内枠）
// url の代わりに urls を書くと、複数のフィードを 1 つの収集元としてまとめる
// include: タイトル・本文がこの正規表現に一致する項目だけを残す（データと関係の薄い記事が多い収集元用）

// 企業の技術ブログ向け: データ基盤・分析・ML 基盤に関する記事だけを残す
const DATA_TOPICS = /\bdata\b|pipeline|warehouse|lakehouse|analytics|spark|kafka|flink|iceberg|delta lake|airflow|dbt|etl|elt|streaming|batch|olap|sql|metric|experimentation|feature store|ml platform|machine learning platform/i;

export const SOURCES = [
  // 1. データ基盤製品（公式リリースノート）
  { name: "Snowflake", category: "platform", type: "snowflake-notes", url: "https://docs.snowflake.com/en/release-notes/new-features" },
  { name: "Databricks", category: "platform", type: "feed", url: "https://docs.databricks.com/aws/en/feed.xml" },
  // BigQuery のリリースノートと、Google Cloud ブログのデータ分析カテゴリ（製品発表がブログで出ることが多い）を 1 つにまとめる
  {
    name: "Google Cloud",
    category: "platform",
    type: "feed",
    urls: ["https://cloud.google.com/feeds/bigquery-release-notes.xml", "https://cloudblog.withgoogle.com/products/data-analytics/rss/"],
  },
  {
    name: "AWS",
    category: "platform",
    type: "feed",
    url: "https://aws.amazon.com/about-aws/whats-new/recent/feed/",
    // 分析系だけに絞る
    include: /redshift|glue|athena|emr|s3 tables|lake formation|datazone|sagemaker unified studio|kinesis|msk|quicksight|opensearch|zero-etl|iceberg/i,
  },

  // 2. OSS（GitHub Releases）
  ...[
    "apache/iceberg",
    "apache/iceberg-python",
    "apache/iceberg-rust",
    "apache/polaris", // Iceberg の REST カタログ
    "apache/spark",
    "delta-io/delta",
    "apache/airflow",
    "dagster-io/dagster",
    "dbt-labs/dbt",
    "duckdb/duckdb",
    "pola-rs/polars",
    "trinodb/trino",
    "dlt-hub/dlt",
    "apache/arrow",
  ].map((repo) => ({ name: repo, category: "oss", type: "github-releases", repo })),

  // 3. AI × データ（製品リリースノートの AI 関連は生成時に AI 区分へ振り分ける）
  { name: "modelcontextprotocol/modelcontextprotocol", category: "ai", type: "github-releases", repo: "modelcontextprotocol/modelcontextprotocol" },

  // 4. ブログ・記事（Pickup 記事の候補）。海外は記事ページから本文を補って AI に渡す（フィードの要約は短いため）
  // 4-1. 海外: 製品・OSS の公式ブログ
  ...[
    ["Databricks Blog", "https://www.databricks.com/feed"],
    ["Snowflake Blog", "https://www.snowflake.com/feed/"],
    ["AWS Big Data Blog", "https://aws.amazon.com/blogs/big-data/feed/"],
    ["dbt Labs Blog", "https://www.getdbt.com/blog/rss.xml"],
    ["dbt Developer Blog", "https://docs.getdbt.com/blog/rss.xml"],
    ["dltHub Blog", "https://dlthub.com/blog/rss.xml"],
    ["Apache Polaris Blog", "https://polaris.apache.org/blog/index.xml"],
    ["Apache Airflow Blog", "https://airflow.apache.org/blog/index.xml"],
    ["Dagster Blog", "https://dagster.io/blog/rss.xml"],
    ["DuckDB Blog", "https://duckdb.org/feed.xml"],
    ["MotherDuck Blog", "https://motherduck.com/rss.xml"],
    ["Confluent Blog", "https://www.confluent.io/rss.xml"],
  ].map(([name, url]) => ({ name, category: "blog", region: "global", type: "feed", url })),
  // 4-2. 海外: 企業の技術ブログ（事例）。データ関連の記事に絞る
  ...[
    ["Netflix Tech Blog", "https://netflixtechblog.com/feed"],
    ["Airbnb Engineering", "https://medium.com/feed/airbnb-engineering"],
    ["Pinterest Engineering", "https://medium.com/feed/pinterest-engineering"],
    ["Spotify Engineering", "https://engineering.atspotify.com/feed/"],
    ["Meta Engineering", "https://engineering.fb.com/feed/"],
    ["Analytics at Meta", "https://medium.com/feed/@AnalyticsAtMeta"],
    ["Zalando Engineering", "https://engineering.zalando.com/atom.xml"],
  ].map(([name, url]) => ({ name, category: "blog", region: "global", type: "feed", url, include: DATA_TOPICS })),
  // 4-3. 海外: ニュースレター・個人
  ...[
    ["Data Engineering Weekly", "https://www.dataengineeringweekly.com/feed"],
    ["dbt Roundup", "https://roundup.getdbt.com/feed"],
    ["benn.substack", "https://benn.substack.com/feed"],
    ["Seattle Data Guy", "https://seattledataguy.substack.com/feed"],
  ].map(([name, url]) => ({ name, category: "blog", region: "global", type: "feed", url })),
  // 4-4. 国内
  ...[
    ["Zenn dbt", "https://zenn.dev/topics/dbt/feed"],
    ["Zenn Snowflake", "https://zenn.dev/topics/snowflake/feed"],
    ["Zenn Databricks", "https://zenn.dev/topics/databricks/feed"],
    ["Zenn データエンジニアリング", "https://zenn.dev/topics/dataengineering/feed"],
    ["Zenn Iceberg", "https://zenn.dev/topics/iceberg/feed"],
    ["Zenn dlt", "https://zenn.dev/topics/dlt/feed"],
    ["Zenn DuckDB", "https://zenn.dev/topics/duckdb/feed"],
    ["Qiita dbt", "https://qiita.com/tags/dbt/feed"],
    ["Qiita Iceberg", "https://qiita.com/tags/iceberg/feed"],
    ["Qiita dlt", "https://qiita.com/tags/dlt/feed"],
    ["Qiita Snowflake", "https://qiita.com/tags/snowflake/feed"],
  ].map(([name, url]) => ({ name, category: "blog", region: "ja", type: "feed", url })),
];

// 毎週かならず追う主要な技術（「技術ウォッチ」の表の行。この順に並ぶ）
// repos: その技術のリリースとして表に並べる OSS（SOURCES の github-releases の repo）
// match: この正規表現が、タイトルに一致するか、本文に 2 回以上一致する項目を、その技術の「関連する動き」の候補にする（製品リリースノート・ブログも対象）
//        本文に 1 回出るだけの項目は候補にしない（対応エンジンの列挙や、例として名前が出ただけの記事を拾わないため。techsOf を参照）
// not: match に一致しても、これに一致する項目は候補から外す（同じ略語の別物を除く）
export const TECHS = [
  { name: "dbt", repos: ["dbt-labs/dbt"], match: /\bdbt\b/i },
  // 「DLT」は Databricks の Delta Live Tables の略でもあるので、Databricks の文脈のものは外す
  { name: "dlt", repos: ["dlt-hub/dlt"], match: /\bdlt\b|dlthub|dlt-hub/i, not: /delta live tables|databricks|lakeflow/i },
  { name: "Apache Iceberg", repos: ["apache/iceberg", "apache/iceberg-python", "apache/iceberg-rust", "apache/polaris"], match: /iceberg|\bpolaris\b|\bs3 tables\b/i },
  { name: "Delta Lake", repos: ["delta-io/delta"], match: /delta lake|delta table|delta sharing|delta-io/i },
  { name: "DuckDB", repos: ["duckdb/duckdb"], match: /duckdb|motherduck|ducklake/i },
  { name: "Apache Spark", repos: ["apache/spark"], match: /\bspark\b|pyspark/i },
  { name: "Apache Airflow", repos: ["apache/airflow"], match: /\bairflow\b/i },
  { name: "Dagster", repos: ["dagster-io/dagster"], match: /\bdagster\b/i },
  { name: "Trino", repos: ["trinodb/trino"], match: /\btrino\b/i },
  { name: "Polars", repos: ["pola-rs/polars"], match: /\bpolars\b/i },
  { name: "Apache Arrow", repos: ["apache/arrow"], match: /apache arrow|\barrow flight\b|pyarrow|\badbc\b/i },
];

// 項目ごとに、関係する主要技術（TECHS の name）を決める。AI には振り分けさせない
// - OSS のリリース: repo で決める
// - それ以外: 技術の語が、タイトルにあるか、本文に 2 回以上出るとき。本文に 1 回出るだけでは振り分けない
const MIN_TEXT_MENTIONS = 2;
const count = (re, s) => (s.match(new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`)) ?? []).length;
export function techsOf(it) {
  const title = it.title ?? "";
  const text = it.text ?? "";
  return TECHS.filter((t) => {
    if (it.category === "oss") return t.repos.includes(it.source);
    if (t.not?.test(`${title} ${text}`)) return false;
    return t.match.test(title) || count(t.match, text) >= MIN_TEXT_MENTIONS;
  }).map((t) => t.name);
}
