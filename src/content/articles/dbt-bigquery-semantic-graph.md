---
title: BigQuery Graph のメジャーを dbt で定義するパッケージを作った
date: 2027-01-01
description: BigQuery Graph のプロパティグラフとメジャーを、dbt のモデルとして YAML で書ける dbt パッケージ dbt-bigquery-semantic-graph を作った。書き方、BigQuery が遅れて知らせる定義の誤りを dbt で先に検出する仕組み、公開データセットでの数値の検証、主キーの宣言で読む量が減った実測を載せる。
tags: [dbt, BigQuery, Google Cloud]
summary:
  - dbt-bigquery-semantic-graph は、BigQuery Graph のプロパティグラフとメジャーを、materialized='property_graph' の dbt モデルとして YAML で書ける dbt パッケージ。ref を使うので、グラフは参照先のテーブルのあとに作られる
  - BigQuery は、グラフの定義の誤りを「グラフを作るとき」か「グラフを読むとき」のどちらかで知らせる。パッケージは両方を BigQuery に送る前に dbt の中で調べ、問題をまとめて報告する
  - 公開データセット thelook_ecommerce（注文明細 約 18 万件・5 テーブル）で、グラフ経由で読んだ値は、正しい粒度で書いた SQL の値と 26 カテゴリ・9 メジャーのすべてで一致した
  - エッジの先のテーブルに主キー（NOT ENFORCED）を宣言すると、売上の合計だけを読むクエリで、読む量の見積もりが 8.68 MB から 2.78 MB に減った
faq:
  - q: BigQuery Graph のメジャーを dbt から作れますか？
    a: dbt-bigquery-semantic-graph を入れると作れます。materialized='property_graph' のモデルの本文に、ノード・エッジ・メジャーを YAML で書きます。パッケージがない場合は、グラフを作る文を手で書いて run-operation で実行する必要がありました。対応しているのは dbt v2 と BigQuery です。
  - q: BigQuery Graph のメジャーで COUNT(*) や COUNTIF は使えますか？
    a: 使えません。メジャーで使える集計は SUM・AVG・COUNT・MIN・MAX だけです。COUNT(*) は COUNT(order_id) のように列を数える形にし、COUNTIF(cond) は SUM(IF(cond, 1, 0)) と書きます。
  - q: GRAPH_EXPAND でエッジが無視されるのはなぜですか？
    a: エッジが、つなぐ先のノードのキーを指していないと、GRAPH_EXPAND はそのエッジをエラーなしで無視します。dbt-bigquery-semantic-graph は、エッジの on がつなぐ先のノードのキーに対応しているかを、グラフを作る前に調べます。
  - q: dbt-bigquery-semantic-graph が対応している dbt のバージョンは？
    a: dbt v2（2.0.20 以上 3.0.0 未満。2.0.21 でテスト）と BigQuery です。dbt v1 には対応していません。
---

<a href="//af.moshimo.com/af/c/click?a_id=5979133&p_id=7640&pc_id=22095&pl_id=95456" rel="nofollow" referrerpolicy="no-referrer-when-downgrade" attributionsrc><img src="//image.moshimo.com/af-img/7398/000000095456.png" width="728" height="90" style="border:none;"></a><img src="//i.moshimo.com/af/i/impression?a_id=5979133&p_id=7640&pc_id=22095&pl_id=95456" width="1" height="1" style="border:none;" loading="lazy">

BigQuery Graph のプロパティグラフとメジャーを、dbt のモデルとして YAML で書ける dbt パッケージ [dbt-bigquery-semantic-graph](https://github.com/daikono313/dbt-bigquery-semantic-graph) を作りました。グラフは `ref` でつながる 1 つのモデルになり、定義の誤りは BigQuery に送る前に dbt が報告します。この記事では、書き方、BigQuery が遅れて知らせる誤りの一覧、公開データセットで数値を確かめた結果、主キーの宣言でクエリが読む量が減った実測を載せます。対象は dbt v2 と BigQuery で、パッケージのバージョンは v0.2.3 です（2026 年 12 月時点）。

## 課題：BigQuery Graph のメジャーを dbt から作る方法がなかった

BigQuery Graph のメジャーとは、指標の計算式を、プロパティグラフの定義の中に `MEASURE(SUM(amount))` のように書いておく機能です。2026 年 11 月に一般提供（GA）になりました。

メジャーを読むときは、`GRAPH_EXPAND` でグラフを 1 つの表に展開し、`AGG()` で集計します。メジャーは集計する粒度が決まっているので、テーブルを結合しても数値が膨らみません。

一方で、メジャーを持つグラフを dbt から作る方法はありませんでした。

| データウェアハウス | dbt から指標の定義を作る方法 |
|---|---|
| Snowflake | `dbt_semantic_view` がある |
| Databricks | `metric_view` がある |
| BigQuery | なかった。グラフを作る文を手で書き、`run-operation` で実行する |

BigQuery では、データの変換は dbt の中にあり、指標の定義は dbt の外にある、という状態になります。指標の定義が、参照するテーブルと同じ依存関係の中で管理できません。

## 解決後：グラフを dbt のモデルとして YAML で書ける

dbt-bigquery-semantic-graph を入れると、グラフを `materialized='property_graph'` のモデルとして書けます。モデルの本文は YAML です。

### 1. パッケージを入れる

`packages.yml` に次を書きます。

```yaml
packages:
  - git: "https://github.com/daikono313/dbt-bigquery-semantic-graph.git"
    revision: v0.2.3
```

### 2. グラフを置くフォルダの設定を書く

`dbt_project.yml` で、グラフのモデルを置くフォルダに `property_graph` を指定します。

```yaml
models:
  my_project:
    graphs:
      +materialized: property_graph
      +static_analysis: "off"
```

`static_analysis: "off"` は、dbt が YAML を SQL として読まないようにする設定です。付けないと、dbt が `SyntaxInvalid (dbt0101): mismatched input 'nodes'` という警告を出します。グラフを読む側のモデルには要りません。

### 3. ノード・エッジ・メジャーを YAML で書く

`models/graphs/g_orders.sql` に、グラフの定義を書きます。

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

テーブルを `ref` で指定するので、グラフは `fct_orders` と `dim_customers` が作られたあとに作られます。

ファイルの拡張子は `.sql` ですが、中身は YAML です。dbt は `.sql` のファイルだけをモデルとして読むためで、Databricks の `metric_view` も同じ方法を取っています。

### 4. 別のモデルからメジャーを読む

メジャーを読むモデルは、次のように書きます。

```sql
select
  Customers_segment as segment,
  AGG(Orders_total_amount) as total_amount
from {{ dbt_bigquery_semantic_graph.graph_expand(ref('g_orders')) }}
group by segment
```

`graph_expand` は、`GRAPH_EXPAND` の呼び出しを組み立てるマクロです。`GRAPH_EXPAND` が返す列の名前は、`Customers_segment` のように「ノードの別名 + プロパティの名前」になります。メジャーは `AGG()` で包んで読みます。

## BigQuery が遅れて知らせる定義の誤りを、dbt で先に検出する

パッケージを作るうえで、いちばん時間がかかったのはこの部分です。BigQuery がグラフの定義の誤りを知らせるタイミングは、2 つあります。

### グラフを作るときに拒否される定義

次の定義は、グラフを作る文を実行した時点でエラーになります。

| 定義 | BigQuery の扱い |
|---|---|
| `SUM`・`AVG`・`COUNT`・`MIN`・`MAX` 以外の集計 | `COUNTIF` や `ANY_VALUE` は拒否される |
| `COUNT(*)` | 拒否される。列を数える必要がある |
| プロパティに挙げていない列を使うメジャー | 拒否される。メジャーが使えるのは、プロパティとして挙げた列だけ |
| プロパティと同じ名前のメジャー | 拒否される。グラフのどのノードのプロパティとも、名前が重なってはいけない |
| 引用符なしの予約語（`Order`、`group` など）を名前に使う | 構文エラーになる |

### グラフは作れるが、読むときに問題になる定義

次の定義は、グラフを作る時点では受け付けられます。問題になるのは、`GRAPH_EXPAND` でグラフを読むときです。

| 定義 | 読むときに起きること |
|---|---|
| エッジが循環している | `GRAPH_EXPAND` が失敗する |
| エッジが、つなぐ先のノードのキーを指していない | そのエッジが無視される。エラーは出ない |
| 2 つのエッジが同じノードにつながっている | そのノードの列の名前が `<エッジ>_<ノード>_<プロパティ>` に変わる |

読むときに問題になる定義で困るのは、グラフを作った人ではありません。あとからグラフにクエリを書く人で、その相手は AI エージェントかもしれません。

### dbt が、両方の誤りをまとめて報告する

dbt-bigquery-semantic-graph は、2 つのグループの両方を、BigQuery に何も送らないうちに dbt の中で調べます。見つかった問題は 1 件ずつではなく、まとめて報告します。

```text
property_graph g_orders: 2 problem(s) in the graph definition
  - node `Orders`, measure `n`: `COUNT(*)` and `COUNT(<literal>)` are not allowed in a measure. Count a column instead, for example `COUNT(order_id)`.
  - edge `Orders_Customers`: `on` must map to the key of node `Customers` (customer_id), but maps to (segment). GRAPH_EXPAND ignores an edge that does not reach the key of its target.
```

モデルの本文を `validated()` で囲むと、同じ検査が `dbt compile` の時点で動きます。`dbt compile` はデータウェアハウスに接続しないので、接続なしで定義を確かめられます。

```yaml
{% call dbt_bigquery_semantic_graph.validated() %}
nodes:
  ...
{% endcall %}
```

なお、予約語については、パッケージがグラフを作る文の中で名前を引用符で囲むので、`Order` のような別名もそのまま使えます。列が実際にあるかどうかと、キーが一意かどうかは、パッケージは調べません。

## 検証：グラフ経由の値は、正しい粒度で書いた SQL と一致した

メジャーの利点は、集計する粒度が固定されていることです。公開データセット `thelook_ecommerce`（注文明細 約 18 万件・5 テーブル）で確かめました。グラフは注文明細を起点にし、注文・ユーザー・商品・配送センターをつないでいます。

商品カテゴリごとに注文数とユーザー数を数えると、グラフ経由の値と、単純に結合して数えた値が異なりました。

| 商品カテゴリ | 指標 | グラフ経由 | 単純な結合 |
|---|---|---|---|
| Outerwear & Coats | 注文数 | 8,939 | 9,128 |
| Outerwear & Coats | ユーザー数 | 8,606 | 9,128 |
| Jeans | 注文数 | 12,280 | 12,655 |
| Jeans | ユーザー数 | 11,702 | 12,655 |

グラフ経由で読んだ値は、正しい粒度で書いた SQL の値と、26 カテゴリ・9 メジャーのすべてで一致しました。

グラフを使う人は、結局この比較を自分で書くことになります。そこで、パッケージに比較用の generic test `measures_match` を入れました。`measures_match` は、`GRAPH_EXPAND` 経由で読んだメジャーと、別のテーブルやモデルを集計した式を比べ、値が違う行を返します。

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

`GRAPH_EXPAND` は、グラフに入っているすべてのテーブルを結合します。クエリが使っていないテーブルも結合の対象です。エッジの先のテーブルに、主キーを `NOT ENFORCED` で宣言しておくと、BigQuery は必要のない結合を省きます。

同じ公開データセットを自分のデータセットにコピーし、注文明細以外の 4 テーブルに主キーを宣言する前と後で、読む量の見積もりを比べました。

| クエリ | 主キーなし | 主キーあり |
|---|---|---|
| 売上の合計だけ | 8.68 MB | 2.78 MB |
| カテゴリ別の売上 | 9.02 MB | 4.73 MB |
| 国別のユーザー数 | 6.85 MB | 5.01 MB |
| 4 つのディメンションをすべて使う | 10.93 MB | 10.93 MB |

クエリの結果は、宣言の前後で同じでした。クエリが使うディメンションが少ないほど、減る量が大きくなります。

注意点が 1 つあります。BigQuery は、`NOT ENFORCED` の制約が実際に守られているかを確かめません。一意でない列に主キーを宣言すると、結果が誤ることがあります。主キーにする列は、dbt の `unique` と `not_null` のテストで確かめてください。

## まとめ：指標の定義も、dbt の依存関係の中に置く

- **指標の定義を、変換と同じ場所で管理する**。グラフを dbt のモデルにすると、参照するテーブルのあとに作られ、定義の変更も同じプルリクエストで確認できる
- **あとから分かる誤りは、作る前に調べる**。BigQuery Graph には、グラフを作る時点では通り、読むときに初めて問題になる定義がある。エッジが無視されてもエラーは出ないので、検査はグラフを作る側に置く
- **数値は、正しい粒度の SQL と比べて確かめる**。メジャーを定義したら、`measures_match` のようなテストで、グラフ経由の値と別の方法で集計した値を比べる
- **主キーの宣言は、読む量を減らすが、BigQuery は中身を確かめない**。宣言する列は `unique` と `not_null` でテストする

dbt-bigquery-semantic-graph は [dbt Hub への登録を申請中](https://github.com/dbt-labs/hubcap/pull/493)です（2027 年 1 月 1 日時点で未マージ）。登録されると、git の URL を書かずにインストールできるようになります。

## 参考にしたドキュメントとリポジトリ

- [dbt-bigquery-semantic-graph のリポジトリ](https://github.com/daikono313/dbt-bigquery-semantic-graph)（使い方の全体は `docs/usage.md`）
- [BigQuery Graph の概要](https://docs.cloud.google.com/bigquery/docs/graph-overview)
- [BigQuery Graph のメジャー](https://docs.cloud.google.com/bigquery/docs/graph-measures)
