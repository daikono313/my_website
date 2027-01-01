---
title: BigQuery Graph のメジャーを dbt で定義するパッケージを作った
date: 2027-01-01
description: BigQuery Graph のグラフとメジャー（指標の計算式）を、dbt のモデルとして YAML で定義できる dbt パッケージ dbt-bigquery-semantic-graph を作った。使い方と、定義の誤りを BigQuery で実行する前にエラーで返す仕組み、公開データセットでの検証結果を紹介する。
tags: [dbt, BigQuery, Google Cloud]
summary:
  - dbt-bigquery-semantic-graph は、BigQuery Graph のグラフとメジャー（指標の計算式）を、dbt のモデルとして YAML で定義できる dbt パッケージ
  - 定義の誤りは、BigQuery で実行する前に dbt がエラーで返す。BigQuery ではグラフを利用するまで気づけない誤りも、作成前に分かる
  - 対応しているのは dbt v2 と BigQuery。この記事はパッケージの v0.2.3 をもとに書いている
faq:
  - q: BigQuery Graph のメジャーを dbt から作れますか？
    a: dbt-bigquery-semantic-graph を使うと作れます。materialized='property_graph' のモデルに、ノード・エッジ・メジャーを YAML で定義します。対応しているのは dbt v2 と BigQuery です。
  - q: BigQuery Graph のメジャーで COUNT(*) や COUNTIF は使えますか？
    a: 使えません。使える集計は SUM・AVG・COUNT・MIN・MAX だけです。COUNT(*) は COUNT(order_id) のように列を指定し、COUNTIF(cond) は SUM(IF(cond, 1, 0)) に書き換えます。
  - q: GRAPH_EXPAND でエッジが無視されるのはなぜですか？
    a: エッジが、接続先のノードのキーを指していないためです。この場合、GRAPH_EXPAND はエラーを出さずにそのエッジを無視します。dbt-bigquery-semantic-graph を使うと、グラフの作成前にエラーとして分かります。
  - q: dbt-bigquery-semantic-graph が対応している dbt のバージョンは？
    a: dbt v2（2.0.20 以上 3.0.0 未満。2.0.21 でテスト）と BigQuery です。dbt v1 には対応していません。
---

<a href="//af.moshimo.com/af/c/click?a_id=5979133&p_id=7640&pc_id=22095&pl_id=95456" rel="nofollow" referrerpolicy="no-referrer-when-downgrade" attributionsrc><img src="//image.moshimo.com/af-img/7398/000000095456.png" width="728" height="90" style="border:none;"></a><img src="//i.moshimo.com/af/i/impression?a_id=5979133&p_id=7640&pc_id=22095&pl_id=95456" width="1" height="1" style="border:none;" loading="lazy">

BigQuery Graph のグラフとメジャーを、dbt のモデルとして YAML で定義できる dbt パッケージ [dbt-bigquery-semantic-graph](https://github.com/daikono313/dbt-bigquery-semantic-graph) を作りました。定義の誤りは、BigQuery で実行する前に dbt がエラーで返します。この記事では、使い方、エラーチェックの内容、公開データセットでの検証結果の順に紹介します。対象は dbt v2 と BigQuery、パッケージは v0.2.3 です（2026 年 12 月時点）。

## 前提：BigQuery Graph のメジャーとは

BigQuery Graph のグラフ（プロパティグラフ）は、テーブルを点、テーブル同士の関係を線として定義したものです。この記事に出てくる用語は次の 4 つです。

| 用語 | 意味 | 例 |
|---|---|---|
| ノード | グラフに含めるテーブル | 注文、顧客 |
| エッジ | ノード同士の関係 | 注文の `customer_id` が、顧客の `customer_id` を指す |
| プロパティ | ノードの列のうち、グラフで公開するもの | `order_date`、`amount` |
| メジャー | ノードに定義しておく、指標の計算式 | `SUM(amount)` |

メジャーは 2026 年 11 月に一般提供（GA）になった機能です。利用するときは、`GRAPH_EXPAND` でグラフを 1 つの表に展開し、`AGG()` で集計します。

メジャーは集計の粒度が決まっているので、テーブルを結合しても数値が膨らみません。これがメジャーを使う一番の理由です。

## 課題：メジャー付きのグラフを dbt で管理できなかった

Snowflake や Databricks には、指標の定義を dbt から作成する方法があります。一方、BigQuery にはありませんでした。

| データウェアハウス | dbt から指標の定義を作成する方法 |
|---|---|
| Snowflake | `dbt_semantic_view` |
| Databricks | `metric_view` |
| BigQuery | なし。グラフを作成する文を手で書き、`run-operation` で実行する |

そのため BigQuery では、データの変換は dbt、指標の定義は dbt の外、と管理する場所が分かれていました。

## 解決後：グラフを dbt のモデルとして YAML で定義できる

dbt-bigquery-semantic-graph を使うと、グラフを dbt のモデルとして管理できます。使い方は次の 4 ステップです。

### 1. パッケージをインストールする

`packages.yml` に追加します。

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

`static_analysis: "off"` は、dbt が YAML を SQL として解析しないようにするための設定です。指定しないと、`SyntaxInvalid (dbt0101): mismatched input 'nodes'` という警告が出ます。

### 3. グラフを YAML で定義する

`models/graphs/g_orders.sql` に、ノード・エッジ・メジャーを定義します。次の例では、注文（`Orders`）と顧客（`Customers`）をつなぎ、注文に 3 つのメジャーを定義しています。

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

テーブルを `ref` で指定しているので、グラフは `fct_orders` と `dim_customers` の後に作成されます。

なお、拡張子は `.sql` ですが中身は YAML です。dbt がモデルとして読み込むのは `.sql` のファイルだけだからで、Databricks の `metric_view` も同じ方法を採っています。

### 4. 別のモデルからメジャーを利用する

```sql
select
  Customers_segment as segment,
  AGG(Orders_total_amount) as total_amount
from {{ dbt_bigquery_semantic_graph.graph_expand(ref('g_orders')) }}
group by segment
```

`graph_expand` は、`GRAPH_EXPAND` の呼び出しを組み立てるマクロです。列名は `Customers_segment` のように「ノードの別名_プロパティ名」になり、メジャーは `AGG()` で囲んで集計します。

## 定義の誤りは、BigQuery で実行する前に dbt がエラーで返す

ここからは、このパッケージで一番時間をかけたエラーチェックの話です。

BigQuery Graph では、定義の誤りが分かるタイミングが 2 つあります。グラフの作成時と、作成後の利用時です。厄介なのは後者で、グラフは問題なく作成できてしまいます。

### グラフ作成時にエラーとなる定義

次の定義は、グラフを作成する時点で BigQuery がエラーを返します。

| 定義 | BigQuery の挙動 |
|---|---|
| `SUM`・`AVG`・`COUNT`・`MIN`・`MAX` 以外の集計 | エラー。`COUNTIF` や `ANY_VALUE` は使えない |
| `COUNT(*)` | エラー。列を指定する必要がある |
| プロパティに含めていない列を使うメジャー | エラー |
| プロパティと同じ名前のメジャー | エラー。グラフ内のどのプロパティとも重複できない |
| 引用符なしの予約語（`Order`、`group` など）を名前に使う | 構文エラー |

### グラフ作成後、利用時に問題となる定義

次の定義は、グラフの作成は成功します。問題が表に出るのは、`GRAPH_EXPAND` でグラフを利用するときです。

| 定義 | 利用時の挙動 |
|---|---|
| エッジが循環している | `GRAPH_EXPAND` がエラーになる |
| エッジが、接続先のノードのキーを指していない | そのエッジが無視される。エラーは出ない |
| 2 つのエッジが同じノードに接続している | そのノードの列名が `<エッジ>_<ノード>_<プロパティ>` に変わる |

この場合に困るのは、グラフを作成した本人ではありません。後からそのグラフにクエリを書く人で、それは AI エージェントかもしれません。

### パッケージを使うと、どちらも作成前にエラーで分かる

そこでこのパッケージでは、上の 2 つの表にある誤りを、どちらも dbt 側でチェックするようにしました。チェックは BigQuery に文を送る前に行い、見つかった誤りをまとめて表示します。

たとえば、メジャーに `COUNT(*)` を書き、さらにエッジの接続先をキーではない `segment` にしてしまった場合、次のように 2 件まとめて表示されます。

```text
property_graph g_orders: 2 problem(s) in the graph definition
  - node `Orders`, measure `n`: `COUNT(*)` and `COUNT(<literal>)` are not allowed in a measure. Count a column instead, for example `COUNT(order_id)`.
  - edge `Orders_Customers`: `on` must map to the key of node `Customers` (customer_id), but maps to (segment). GRAPH_EXPAND ignores an edge that does not reach the key of its target.
```

1 件目は作成時にエラーとなる定義、2 件目は利用時にエッジが無視される定義です。2 件目は BigQuery がエラーを出さないので、気づきにくい誤りです。

このチェックが動くのは、通常はモデルをビルドするとき（`dbt run` など）です。もっと早い段階で知りたい場合は、モデルの本文を `validated()` で囲みます。すると、BigQuery に接続しない `dbt compile` の時点で同じエラーが返ります。

```yaml
{% call dbt_bigquery_semantic_graph.validated() %}
nodes:
  ...
{% endcall %}
```

補足が 2 点あります。予約語は、パッケージが名前を引用符で囲むので、`Order` のような別名もそのまま使えます。また、列が実在するかどうかと、キーが一意かどうかはチェックの対象外です。

## 検証：メジャーの値は、正しい粒度で書いた SQL と一致した

次に、メジャーが本当に正しい値を返すのかを確認しました。使ったのは公開データセット `thelook_ecommerce`（注文明細 約 18 万件・5 テーブル）です。注文明細を起点に、注文・ユーザー・商品・配送センターをつないだグラフを作成しています。

商品カテゴリ別に注文数とユーザー数を集計すると、グラフ経由の値と、単純に結合して集計した値に差が出ました。

| 商品カテゴリ | 指標 | グラフ経由 | 単純な結合 |
|---|---|---|---|
| Outerwear & Coats | 注文数 | 8,939 | 9,128 |
| Outerwear & Coats | ユーザー数 | 8,606 | 9,128 |
| Jeans | 注文数 | 12,280 | 12,655 |
| Jeans | ユーザー数 | 11,702 | 12,655 |

正しかったのはグラフ経由の値です。正しい粒度で書いた SQL の結果と、26 カテゴリ・9 メジャーのすべてで一致しました。

この比較は、グラフを使う人なら誰でも一度は書くことになります。そこで、比較用のテスト `measures_match` をパッケージに含めました。グラフ経由のメジャーと、別のモデルを集計した値を比較し、差がある行を返すテストです。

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

## 主キーを宣言すると、クエリのスキャン量が減る

最後に、グラフを利用するときのスキャン量についてです。

`GRAPH_EXPAND` は、クエリで使わないテーブルも含めて、グラフ内のすべてのテーブルを結合します。ただし、エッジの接続先のテーブルに主キーを `NOT ENFORCED` で宣言しておくと、BigQuery が不要な結合を省いてくれます。

同じ公開データセットを自分のデータセットにコピーし、注文明細以外の 4 テーブルに主キーを宣言して、スキャン量の見積もりを比較しました。

| クエリ | 主キーなし | 主キーあり |
|---|---|---|
| 売上の合計だけ | 8.68 MB | 2.78 MB |
| カテゴリ別の売上 | 9.02 MB | 4.73 MB |
| 国別のユーザー数 | 6.85 MB | 5.01 MB |
| 4 つのディメンションをすべて使う | 10.93 MB | 10.93 MB |

クエリの結果は、宣言の前後で変わりません。使うディメンションが少ないクエリほど、スキャン量が大きく減りました。

1 つ注意があります。BigQuery は、`NOT ENFORCED` の主キーが本当に一意かどうかをチェックしません。一意でない列に宣言すると、結果が誤る可能性があります。主キーにする列は、dbt の `unique` と `not_null` でテストしておいてください。

## まとめ

- BigQuery Graph のグラフとメジャーを、dbt のモデルとして YAML で定義できるようにした
- 定義の誤りは、BigQuery で実行する前に dbt がエラーで返す。利用時まで気づけない誤りも、作成前に分かる
- メジャーの値は、正しい粒度で書いた SQL と一致した。比較には `measures_match` が使える
- 接続先のテーブルに主キーを宣言すると、スキャン量が減る。ただし、一意かどうかは自分でテストする

dbt-bigquery-semantic-graph は、[dbt Hub への登録を申請中](https://github.com/dbt-labs/hubcap/pull/493)です（2027 年 1 月 1 日時点で未マージ）。登録されれば、git の URL を指定せずにインストールできるようになります。

## 参考にしたドキュメントとリポジトリ

- [dbt-bigquery-semantic-graph のリポジトリ](https://github.com/daikono313/dbt-bigquery-semantic-graph)（使い方の詳細は `docs/usage.md`）
- [BigQuery Graph の概要](https://docs.cloud.google.com/bigquery/docs/graph-overview)
- [BigQuery Graph のメジャー](https://docs.cloud.google.com/bigquery/docs/graph-measures)
