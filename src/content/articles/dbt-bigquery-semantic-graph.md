---
title: BigQuery Graph のメジャーを dbt で定義するパッケージを作った
date: 2027-01-01
description: BigQuery Graph のグラフとメジャー（指標の計算式）を、dbt のモデルとして YAML で書ける dbt パッケージ dbt-bigquery-semantic-graph を作った。書き方、定義の誤りを BigQuery に送る前に見つける検査、公開データセットでの数値の検証、主キーの宣言で読む量が減った実測を載せる。
tags: [dbt, BigQuery, Google Cloud]
summary:
  - dbt-bigquery-semantic-graph は、BigQuery Graph のグラフとメジャー（指標の計算式）を、dbt のモデルとして YAML で書ける dbt パッケージ。グラフは、参照するテーブルのあとに作られる
  - BigQuery Graph には、グラフを作るときには通り、読むときに初めて問題になる定義の誤りがある。パッケージは、BigQuery に送る前に dbt の中で検査し、問題をまとめて表示する
  - 公開データセット thelook_ecommerce（注文明細 約 18 万件）で、グラフ経由で読んだ値は、正しい粒度で書いた SQL の値と 26 カテゴリ・9 メジャーのすべてで一致した
  - エッジの先のテーブルに主キーを宣言すると、売上の合計だけを読むクエリで、読む量の見積もりが 8.68 MB から 2.78 MB に減った
faq:
  - q: BigQuery Graph のメジャーを dbt から作れますか？
    a: dbt-bigquery-semantic-graph を入れると作れます。materialized='property_graph' のモデルに、ノード・エッジ・メジャーを YAML で書きます。対応しているのは dbt v2 と BigQuery です。
  - q: BigQuery Graph のメジャーで COUNT(*) や COUNTIF は使えますか？
    a: 使えません。使える集計は SUM・AVG・COUNT・MIN・MAX だけです。COUNT(*) は COUNT(order_id) のように列を数え、COUNTIF(cond) は SUM(IF(cond, 1, 0)) と書きます。
  - q: GRAPH_EXPAND でエッジが無視されるのはなぜですか？
    a: エッジが、つなぐ先のノードのキーを指していないからです。GRAPH_EXPAND は、そのエッジをエラーなしで無視します。dbt-bigquery-semantic-graph は、グラフを作る前にこの誤りを検査します。
  - q: dbt-bigquery-semantic-graph が対応している dbt のバージョンは？
    a: dbt v2（2.0.20 以上 3.0.0 未満。2.0.21 でテスト）と BigQuery です。dbt v1 には対応していません。
---

<a href="//af.moshimo.com/af/c/click?a_id=5979133&p_id=7640&pc_id=22095&pl_id=95456" rel="nofollow" referrerpolicy="no-referrer-when-downgrade" attributionsrc><img src="//image.moshimo.com/af-img/7398/000000095456.png" width="728" height="90" style="border:none;"></a><img src="//i.moshimo.com/af/i/impression?a_id=5979133&p_id=7640&pc_id=22095&pl_id=95456" width="1" height="1" style="border:none;" loading="lazy">

BigQuery Graph のグラフとメジャーを、dbt のモデルとして YAML で書ける dbt パッケージ [dbt-bigquery-semantic-graph](https://github.com/daikono313/dbt-bigquery-semantic-graph) を作りました。定義の誤りは、BigQuery に送る前に dbt が検査します。この記事では、書き方、検査の内容、数値を確かめた結果を載せます。対象は dbt v2 と BigQuery、パッケージは v0.2.3 です（2026 年 12 月時点）。

## 前提：BigQuery Graph のメジャーとは

BigQuery Graph のグラフ（プロパティグラフ）とは、テーブルを点、テーブルどうしのつながりを線として定義したものです。この記事では、次の 4 つの言葉を使います。

| 言葉 | 意味 | 例 |
|---|---|---|
| ノード | グラフに入れるテーブル | 注文、顧客 |
| エッジ | ノードどうしのつながり | 注文の `customer_id` が、顧客の `customer_id` を指す |
| プロパティ | ノードの列のうち、グラフから見せるもの | `order_date`、`amount` |
| メジャー | ノードに書いておく、指標の計算式 | `SUM(amount)` |

メジャーは、2026 年 11 月に一般提供（GA）になりました。読むときは、`GRAPH_EXPAND` でグラフを 1 つの表に展開し、`AGG()` で集計します。

メジャーの利点は、集計する粒度が決まっていることです。テーブルを結合しても、数値が膨らみません。

## 課題：メジャー付きのグラフを dbt から作れなかった

Snowflake と Databricks には、指標の定義を dbt から作る方法があります。BigQuery にはありませんでした。

| データウェアハウス | dbt から指標の定義を作る方法 |
|---|---|
| Snowflake | `dbt_semantic_view` |
| Databricks | `metric_view` |
| BigQuery | なし。グラフを作る文を手で書き、`run-operation` で実行する |

BigQuery では、データの変換は dbt の中に、指標の定義は dbt の外に分かれていました。

## 解決後：グラフを dbt のモデルとして YAML で書ける

dbt-bigquery-semantic-graph を入れると、グラフが dbt のモデルになります。手順は 4 つです。

### 1. パッケージを入れる

`packages.yml` に書きます。

```yaml
packages:
  - git: "https://github.com/daikono313/dbt-bigquery-semantic-graph.git"
    revision: v0.2.3
```

### 2. グラフ用のフォルダを設定する

`dbt_project.yml` で、グラフを置くフォルダに `property_graph` を指定します。

```yaml
models:
  my_project:
    graphs:
      +materialized: property_graph
      +static_analysis: "off"
```

`static_analysis: "off"` は、dbt が YAML を SQL として読まないようにする設定です。付けないと、`SyntaxInvalid (dbt0101): mismatched input 'nodes'` という警告が出ます。

### 3. グラフを YAML で書く

`models/graphs/g_orders.sql` に、ノード・エッジ・メジャーを書きます。次の例は、注文（`Orders`）と顧客（`Customers`）をつなぎ、注文に 3 つのメジャーを持たせています。

```yaml
nodes:
  - table: "{{ ref('fct_orders') }}"
    alias: Orders
    key: order_id
    properties: [order_id, order_date, customer_id, amount]
    measures:
      - name: total_amount
        expr: SUM(amount)
        synonyms: [sales, revenue]
      - name: order_count
        expr: COUNT(DISTINCT order_id)
      - name: avg_order_value
        expr: SAFE_DIVIDE(AGG(total_amount), NULLIF(AGG(order_count), 0))
  - table: "{{ ref('dim_customers') }}"
    alias: Customers
    key: customer_id
    properties: [customer_id, customer_name, segment]
edges:
  - from: Orders
    to: Customers
    on: { customer_id: customer_id }
```

テーブルは `ref` で指定します。そのため、グラフは `fct_orders` と `dim_customers` のあとに作られます。

拡張子は `.sql` ですが、中身は YAML です。dbt が `.sql` のファイルだけをモデルとして読むためです。Databricks の `metric_view` も同じ方法です。

### 4. 別のモデルからメジャーを読む

```sql
select
  Customers_segment as segment,
  AGG(Orders_total_amount) as total_amount
from {{ dbt_bigquery_semantic_graph.graph_expand(ref('g_orders')) }}
group by segment
```

`graph_expand` は、`GRAPH_EXPAND` の呼び出しを組み立てるマクロです。列の名前は、`Customers_segment` のように「ノードの別名_プロパティ名」になります。メジャーは `AGG()` で包みます。

## 定義の誤りを、BigQuery に送る前に dbt で見つける

BigQuery Graph の定義の誤りは、分かるタイミングで 2 種類に分かれます。パッケージを作るうえで、いちばん時間がかかったのがこの部分です。

| 種類 | 誤りが分かるタイミング | 困る人 |
|---|---|---|
| 1 | グラフを作るとき。エラーになる | グラフを作った人 |
| 2 | グラフを読むとき。作る時点では通る | あとからクエリを書く人。AI エージェントのこともある |

### 種類 1：グラフを作るときにエラーになる定義

| 定義 | BigQuery の扱い |
|---|---|
| `SUM`・`AVG`・`COUNT`・`MIN`・`MAX` 以外の集計 | エラー。`COUNTIF` や `ANY_VALUE` は使えない |
| `COUNT(*)` | エラー。列を数える必要がある |
| プロパティに挙げていない列を使うメジャー | エラー |
| プロパティと同じ名前のメジャー | エラー。グラフのどのプロパティとも重なってはいけない |
| 引用符なしの予約語（`Order`、`group` など）を名前に使う | 構文エラー |

### 種類 2：グラフは作れて、読むときに問題になる定義

| 定義 | `GRAPH_EXPAND` で読むときに起きること |
|---|---|
| エッジが循環している | 失敗する |
| エッジが、つなぐ先のノードのキーを指していない | そのエッジが無視される。エラーは出ない |
| 2 つのエッジが同じノードにつながっている | そのノードの列の名前が `<エッジ>_<ノード>_<プロパティ>` に変わる |

### パッケージは 2 種類とも、グラフを作る前にまとめて表示する

パッケージは、dbt がモデルをビルドするときに、種類 1 と種類 2 の両方を検査します。検査は BigQuery に文を送る前に行い、見つかった問題を 1 度にすべて表示します。

次は、2 つの誤りがある定義をビルドしたときの表示です。1 行目は、メジャーに `COUNT(*)` を書いた誤り（種類 1）です。2 行目は、エッジが顧客のキー（`customer_id`）ではなく `segment` を指している誤り（種類 2）です。

```text
property_graph g_orders: 2 problem(s) in the graph definition
  - node `Orders`, measure `n`: `COUNT(*)` and `COUNT(<literal>)` are not allowed in a measure. Count a column instead, for example `COUNT(order_id)`.
  - edge `Orders_Customers`: `on` must map to the key of node `Customers` (customer_id), but maps to (segment). GRAPH_EXPAND ignores an edge that does not reach the key of its target.
```

予約語は、パッケージが名前を引用符で囲むので、`Order` のような別名もそのまま使えます。列が実際にあるかと、キーが一意かは、パッケージは検査しません。

### 接続なしで検査するには、本文を validated() で囲む

モデルの本文を `validated()` で囲むと、同じ検査が `dbt compile` でも動きます。`dbt compile` は BigQuery に接続しません。

```yaml
{% call dbt_bigquery_semantic_graph.validated() %}
nodes:
  ...
{% endcall %}
```

## 検証：グラフ経由の値は、正しい粒度で書いた SQL と一致した

公開データセット `thelook_ecommerce`（注文明細 約 18 万件・5 テーブル）で、メジャーの値を確かめました。グラフは注文明細を起点に、注文・ユーザー・商品・配送センターをつないでいます。

商品カテゴリごとの注文数とユーザー数は、グラフ経由と単純な結合とで、値が違いました。

| 商品カテゴリ | 指標 | グラフ経由 | 単純な結合 |
|---|---|---|---|
| Outerwear & Coats | 注文数 | 8,939 | 9,128 |
| Outerwear & Coats | ユーザー数 | 8,606 | 9,128 |
| Jeans | 注文数 | 12,280 | 12,655 |
| Jeans | ユーザー数 | 11,702 | 12,655 |

グラフ経由の値は、正しい粒度で書いた SQL の値と、26 カテゴリ・9 メジャーのすべてで一致しました。

この比較は、グラフを使う人が結局自分で書くことになります。そこで、比較用のテスト `measures_match` をパッケージに入れました。`measures_match` は、グラフ経由で読んだメジャーと、別のモデルを集計した値を比べ、違う行を返します。

```yaml
models:
  - name: g_orders
    data_tests:
      - dbt_bigquery_semantic_graph.measures_match:
          arguments:
            compare_to: ref('orders_with_customers')
            dimensions:
              Customers_segment: segment
            measures:
              Orders_total_amount: sum(amount)
```

## 主キーを宣言すると、クエリが読む量が減る

`GRAPH_EXPAND` は、クエリが使わないテーブルも含めて、グラフのすべてのテーブルを結合します。エッジの先のテーブルに、主キーを `NOT ENFORCED` で宣言すると、BigQuery は不要な結合を省きます。

同じ公開データセットを自分のデータセットにコピーし、注文明細以外の 4 テーブルに主キーを宣言して、読む量の見積もりを比べました。

| クエリ | 主キーなし | 主キーあり |
|---|---|---|
| 売上の合計だけ | 8.68 MB | 2.78 MB |
| カテゴリ別の売上 | 9.02 MB | 4.73 MB |
| 国別のユーザー数 | 6.85 MB | 5.01 MB |
| 4 つのディメンションをすべて使う | 10.93 MB | 10.93 MB |

クエリの結果は、宣言の前後で同じでした。使うディメンションが少ないクエリほど、読む量が大きく減ります。

注意点が 1 つあります。BigQuery は、`NOT ENFORCED` の主キーが本当に一意かを確かめません。一意でない列に宣言すると、結果が誤ることがあります。主キーにする列は、dbt の `unique` と `not_null` でテストしてください。

## まとめ：指標の定義を dbt の中に置き、誤りは作る前に見つける

- **指標の定義も dbt のモデルにする**。グラフは参照するテーブルのあとに作られ、変換と同じ場所で管理できる
- **読むときに初めて分かる誤りは、作る前に検査する**。エッジが無視されてもエラーは出ない
- **メジャーの値は、正しい粒度の SQL と比べて確かめる**。`measures_match` が使える
- **主キーの宣言は読む量を減らすが、一意かどうかは自分でテストする**

dbt-bigquery-semantic-graph は、[dbt Hub への登録を申請中](https://github.com/dbt-labs/hubcap/pull/493)です（2027 年 1 月 1 日時点で未マージ）。登録されると、git の URL なしでインストールできます。

## 参考にしたドキュメントとリポジトリ

- [dbt-bigquery-semantic-graph のリポジトリ](https://github.com/daikono313/dbt-bigquery-semantic-graph)（使い方の全体は `docs/usage.md`）
- [BigQuery Graph の概要](https://docs.cloud.google.com/bigquery/docs/graph-overview)
- [BigQuery Graph のメジャー](https://docs.cloud.google.com/bigquery/docs/graph-measures)
