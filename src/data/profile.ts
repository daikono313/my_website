// サイトに表示する自己紹介データ。ここを編集すればページに反映されます。
// TODO の箇所はご自身の情報に置き換えてください。

export const profile = {
  name: "Daisuke Harato",
  nameJa: "", // TODO: 非表示
  title: "Data Engineer",
  titleJa: "データエンジニア", // 検索結果のタイトル・構造化データに使う
  // サイトで扱っている分野（トップのタイトル・description と構造化データの knowsAbout に使う）
  topics: ["データ基盤", "データエンジニアリング"],
  githubUser: "daikono313",
  summary:
    "データ基盤の設計・構築・運用を専門とするエンジニア。",
  links: [
    { label: "GitHub", href: "https://github.com/daikono313" },
    { label: "LinkedIn", href: "https://www.linkedin.com/in/harato-daisuke-3543411a6/" },
    // { label: "X", href: "https://x.com/..." },
    // { label: "Zenn", href: "https://zenn.dev/..." },
  ],
};

export const skills: { category: string; items: string[] }[] = [
  { category: "Languages", items: ["Python", "SQL", "TypeScript", "Java"] },
  { category: "Data", items: ["Snowflake", "Databricks", "BigQuery", "dbt", "Airflow", "Dagster"] },
  { category: "Cloud / Infra", items: ["AWS", "GCP", "Terraform", "Docker"] },
  { category: "AI", items: ["LLM Agents", "Claude"] },
];

// GitHub の pinned 相当として強調表示するリポジトリ名（空なら最近更新順に自動表示）
export const featuredRepos: string[] = ["dbt-bigquery-semantic-graph", "auto_create_ontology", "agentic-data-platform"];

// リポジトリの解説記事（リポジトリ名 → 記事の slug）。トップの Projects のカードの下に、記事へのリンクを出す
export const repoArticles: Record<string, string> = {
  "dbt-bigquery-semantic-graph": "dbt-bigquery-semantic-graph",
};

// 問い合わせで受け付けている内容（トップと Contact に出す）
export const contactTopics: string[] = [
  "データ基盤の設計・構築・運用に関するお仕事のご相談",
  "記事や Weekly Tech Note の内容についての質問、誤りのご指摘",
  "公開している OSS（dbt-bigquery-semantic-graph など）についての質問",
];
