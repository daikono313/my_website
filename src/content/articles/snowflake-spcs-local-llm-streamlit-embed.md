---
title: Snowflake でローカル LLM を動かし、ユーザー発行なしで使ってもらう構成
date: 2026-12-12
description: Snowpark Container Services で llama.cpp と Qwen2.5-Coder 0.5B を動かし、Streamlit の埋め込みと署名付きチケットで、Snowflake ユーザーを 1 人も作らずに社内の参加者へ LLM のアプリを開いてもらう構成。SQL・GAS・Python のコードと、実測した応答時間を載せる。
tags: [Snowflake, Streamlit, 生成AI]
summary:
  - ローカル LLM は、llama.cpp の llama-server と Qwen2.5-Coder 0.5B を 1 つのイメージにまとめ、Snowpark Container Services のサービスとして動かす。CPU_X64_S 1 台で、同時 1 件なら約 8 秒、同時 4 件なら約 29 秒で答えが返った
  - 参加者に Snowflake ユーザーは作らない。Streamlit in Snowflake の埋め込み（2026 年 9 月 15 日に一般提供）を使い、入口ページが REST API で発行した埋め込み URL を iframe で開く
  - 埋め込んだアプリは全員が同じロールで動き、閲覧者を見分けられない。入口ページがユーザー名に HMAC-SHA256 で署名したチケットを URL に付け、アプリが検証してユーザー名を確定する
  - SPCS のロードバランサーは、リクエストごとではなく接続ごとに振り分けていた。接続を使い回すと 30 回中 30 回が同じインスタンスに届いたので、LLM を呼ぶたびに接続を作り直す
faq:
  - q: Snowflake アカウントを持たない人に、Streamlit in Snowflake のアプリを見せられますか？
    a: 見せられます。Streamlit in Snowflake の埋め込みで、専用のサービスユーザーが REST API で発行した埋め込み URL を、自分のページの iframe で開きます。アプリはコンテナランタイムで、Streamlit は 1.53.0 以上が必要です。埋め込み URL の認可コードは 10 分間・1 回だけ有効です。
  - q: 埋め込んだ Streamlit アプリで、誰が開いたかを見分けられますか？
    a: 埋め込みの仕組みだけでは見分けられません。閲覧者は全員、埋め込み URL を発行したロールで動きます。この記事では、入口ページがユーザー名と期限に HMAC-SHA256 で署名したチケットを URL のクエリに付け、アプリが st.query_params で受け取って検証しています。
  - q: SPCS のサービスを複数インスタンスにしても、1 つのインスタンスにしかリクエストが届きません。何を確認すればよいですか？
    a: 呼び出す側が HTTP の接続を使い回していないかを確認します。3 インスタンスで実測したところ、同じ接続を使い回した 30 回はすべて同じインスタンスに届き、毎回つなぎ直した 30 回は 9・11・10 回に分かれました。
  - q: GPU のないコンピュートプールでも LLM は動きますか？
    a: 小さなモデルなら動きます。Qwen2.5-Coder 0.5B Instruct の Q4_K_M（491 MB）を CPU_X64_S（3 vCPU・13 GiB）1 台で動かし、入力 約 1,150 トークン・出力 約 250 トークンの依頼が、同時 1 件で 8.3 秒、同時 4 件で平均 28.7 秒でした。
---

<a href="//af.moshimo.com/af/c/click?a_id=5979133&p_id=7640&pc_id=22095&pl_id=95456" rel="nofollow" referrerpolicy="no-referrer-when-downgrade" attributionsrc><img src="//image.moshimo.com/af-img/7398/000000095456.png" width="728" height="90" style="border:none;"></a><img src="//i.moshimo.com/af/i/impression?a_id=5979133&p_id=7640&pc_id=22095&pl_id=95456" width="1" height="1" style="border:none;" loading="lazy">

Snowflake の中だけで小さな LLM を動かし、Snowflake ユーザーを 1 人も発行せずに、社内の人にその LLM を使うアプリを開いてもらう構成を作りました。LLM は Snowpark Container Services（SPCS）のサービスとして動かし、アプリは Streamlit in Snowflake の埋め込みで見せ、誰が使っているかは署名付きのチケットで渡します。この記事では、構成の全体像と、SQL・Google Apps Script（GAS）・Python のコード、実測した応答時間、作る途中で引っかかった点を載せます。AWS 東京リージョンの Snowflake アカウント（Business Critical）で、入口ページから LLM の呼び出しと記録までが通ることを確認しました（2026 年 12 月 12 日時点）。

## 課題：Snowflake ユーザーを人数分作らずに、LLM のアプリを使ってもらいたい

作ったのは、社内のハッカソンで使う環境です。約 100 人の参加者が、小さな LLM にコードを書かせて問題を解きます。この環境には、次の 3 つの条件がありました。

| 条件 | 理由 |
|---|---|
| LLM は自分たちの Snowflake アカウントの中で動かす | モデルと設定（同時に受ける件数・1 件あたりのトークン数）を自分たちで決めたい。依頼と答えの記録も同じアカウントのテーブルに残したい |
| 参加者に Snowflake ユーザーを発行しない | 約 100 人分のユーザーの作成・ロールの付与・終了後の削除をしたくない。参加者は Snowflake にログインする必要がない |
| 誰の操作かは記録する | 会話と提出を参加者ごとに分けて残し、入り直したときに続きから始めたい |

2 つ目と 3 つ目は、そのままでは両立しません。ユーザーを発行しなければ、Snowflake から見て参加者は全員同じ相手になるからです。

## 解決後：Google ログインだけで、Snowflake の中の LLM アプリが開く

参加者は、会社の Google アカウントで入口ページを開き、ユーザー名を入れて「テスト開始」を押します。押すと、Snowflake の中で動いているアプリがそのページの中に表示されます。Snowflake のログイン画面は出ません。

![参加者が Google Workspace の入口ページ（GAS）にログインし、入口ページが Snowflake の REST API で埋め込み URL を発行して、Snowflake アカウントの中の Streamlit アプリを iframe で表示する。アプリは別のコンピュートプールで動く LLM サービスを呼び、テーブルに記録する構成図](./images/spcs-local-llm-architecture.png)

流れは次の 5 つです。

1. 参加者が入口ページを開く。入口ページは GAS の Web アプリで、社内ドメインの Google アカウントだけが開ける
2. 「テスト開始」が押されると、GAS が Snowflake の REST API を呼び、アプリの埋め込み URL を発行する
3. GAS が、ユーザー名に署名したチケットを埋め込み URL に付けて返し、ブラウザが `<iframe>` でアプリを開く
4. アプリがチケットを検証してユーザー名を確定し、LLM サービスを呼んで、答えを流しながら表示する
5. アプリが、依頼・答え・提出をユーザー名と一緒にテーブルに記録する

使った部品と、それぞれの役割は次のとおりです。

| 部品 | 動く場所 | 役割 |
|---|---|---|
| 入口ページ | Google Apps Script | 社内の人であることを Google に確かめてもらい、埋め込み URL とチケットを発行する |
| Streamlit アプリ | Streamlit in Snowflake（コンテナランタイム） | 画面。チケットを検証し、LLM を呼び、テーブルに記録する。全員が 1 つのコンテナを共有する |
| LLM サービス | SPCS のサービス | llama-server と Qwen2.5-Coder 0.5B。OpenAI 互換の API を、アカウントの中にだけ公開する |
| 埋め込み用のサービスユーザーとロール | Snowflake | 埋め込み URL を発行するためだけのユーザーとロール。人には割り当てない |

Snowflake に作ったユーザーは、埋め込み URL を発行するサービスユーザーだけです。参加者が何人でも増えません。

この記事では、アプリの画面の作りと、提出されたコードの採点は扱いません。LLM を動かす部分と、ユーザーを発行せずに見せる部分に絞ります。

## ローカル LLM を SPCS のサービスとして動かす

Snowpark Container Services（SPCS）とは、Snowflake のアカウントの中でコンテナを動かす機能のことです。コンピュートプールとは、そのコンテナを載せる仮想マシンの集まりのことです。LLM は、SPCS のサービス（動き続けるコンテナ）として動かしました。

### llama-server とモデルを 1 つのイメージにまとめる

LLM のサーバーには llama.cpp の llama-server を使いました。llama-server は、GGUF 形式のモデルを読み込み、OpenAI 互換の API（`/v1/chat/completions`）を返すサーバーです。モデルは [Qwen2.5-Coder-0.5B-Instruct の GGUF](https://huggingface.co/Qwen/Qwen2.5-Coder-0.5B-Instruct-GGUF) の Q4_K_M（491 MB、Apache-2.0）です。

```dockerfile
FROM ghcr.io/ggml-org/llama.cpp:server
COPY models/model.gguf /models/model.gguf
EXPOSE 8080
CMD ["-m", "/models/model.gguf", "--host", "0.0.0.0", "--port", "8080", "--threads", "3", "--ctx-size", "16384", "--parallel", "4", "--jinja"]
```

実際の Dockerfile では、元のイメージをタグではなくダイジェスト（`@sha256:…`）で固定しています。

設定の意味は次のとおりです。

| 引数 | 値 | 意味 |
|---|---|---|
| `--threads` | 3 | 生成に使う CPU のスレッド数。CPU_X64_S の 3 vCPU に合わせた |
| `--parallel` | 4 | 同時に受け付ける件数（スロットの数） |
| `--ctx-size` | 16384 | コンテキストの大きさ。4 つのスロットで分けるので、1 件あたり 4,096 トークン（入力と出力の合計） |

モデルをイメージに同梱したので、コンテナが起動時にモデルをダウンロードする必要がありません。SPCS のコンテナは、既定ではインターネットに出られません。出るには External Access Integration が要ります（[Service networking](https://docs.snowflake.com/en/developer-guide/snowpark-container-services/service-network-communications)）。同梱しておけば、その設定を作らずに済みます。

イメージは `linux/amd64` でビルドし、Snowflake のイメージリポジトリに送ります。

```bash
docker buildx build --platform linux/amd64 -t <リポジトリの URL>/llm:latest --load infra/llm
snow spcs image-registry login
docker push <リポジトリの URL>/llm:latest
```

### サービス仕様では、エンドポイントを外部に公開しない

サービス仕様（YAML）は次のとおりです。`public: false` にしたエンドポイントは、同じアカウントの中のサービスやアプリからだけ呼べます。

```yaml
spec:
  containers:
    - name: llm
      image: /hack_db/core/images/llm:latest
      resources: {requests: {cpu: 2, memory: 4G}, limits: {cpu: 3, memory: 8G}}
      readinessProbe: {port: 8080, path: /health}
  endpoints:
    - {name: api, port: 8080, public: false}
```

`readinessProbe` に llama-server の `/health` を指定したので、モデルの読み込みが終わるまで、サービスは READY になりません。

コンピュートプールとサービスは、次の SQL で作ります。CPU_X64_S は、AWS では 3 vCPU・メモリ 13 GiB のインスタンスです（[AWS のインスタンスファミリー](https://docs.snowflake.com/en/developer-guide/snowpark-container-services/instance-families-aws)）。GPU は使っていません。

```sql
CREATE COMPUTE POOL IF NOT EXISTS LLM_POOL
  MIN_NODES = 1 MAX_NODES = 1 INSTANCE_FAMILY = CPU_X64_S
  AUTO_RESUME = FALSE AUTO_SUSPEND_SECS = 600;

CREATE SERVICE IF NOT EXISTS HACK_DB.CORE.LLM_SERVICE IN COMPUTE POOL LLM_POOL
  FROM @HACK_DB.CORE.SPECS SPECIFICATION_FILE = 'llm_service.yaml'
  MIN_INSTANCES = 1 MAX_INSTANCES = 1;
```

プールを作ってからサービスが READY になるまでは、159 秒でした。

### アプリからは、サービスの DNS 名を調べて openai SDK で呼ぶ

SPCS のサービスには、`サービス名.固有の ID.svc.spcs.internal` という形の DNS 名が付きます。固有の ID はスキーマごとに決まり、データベースを作り直すと変わりました。そのため、アプリの設定ファイルに DNS 名を書かず、アプリが `SHOW SERVICES` でその場で調べます。

```python
@st.cache_resource
def llm_base_url():
    row = session.sql("SHOW SERVICES LIKE 'LLM_SERVICE' IN SCHEMA HACK_DB.CORE").collect()[0]
    return f"http://{row['dns_name']}:8080/v1"
```

llama-server は OpenAI 互換なので、呼び出しには openai SDK がそのまま使えます。API キーは確かめられないので、何を入れても構いません。

```python
import httpx2
import openai


def stream(base_url, messages):
    """答えを少しずつ返す。呼ぶたびに接続を作り直す"""
    http = httpx2.Client(limits=httpx2.Limits(max_keepalive_connections=0))
    client = openai.OpenAI(base_url=base_url, api_key="dummy", timeout=300, max_retries=1, http_client=http)
    try:
        chunks = client.chat.completions.create(
            model="local", messages=messages, stream=True, max_tokens=600, temperature=0.2)
        for chunk in chunks:
            if chunk.choices and chunk.choices[0].delta.content:
                yield chunk.choices[0].delta.content
    finally:
        http.close()
```

1 件あたり 4,096 トークンに収めるため、LLM に送るのは、指示・今のコード・直近 3 往復の会話・今回の依頼だけにしました。出力は最大 600 トークンです。

### 計測：CPU_X64_S 1 台で、同時 4 件までなら約 30 秒で返る

SPCS の上で、同時に送る件数を変えて応答時間を測りました（2026 年 12 月 7 日）。条件は、CPU_X64_S 1 台・`--threads 3 --parallel 4`・入力 約 1,150 トークン・出力 約 250 トークン（素因数分解のコードを書かせる依頼）です。

| 同時に送る件数 | 1 件の平均 | 1 件の最大 | 全体の処理量 |
|---|---|---|---|
| 1 | 8.3 秒 | 8.3 秒 | 7.2 件/分 |
| 2 | 20.4 秒 | 21.2 秒 | 5.7 件/分 |
| 4 | 28.7 秒 | 28.8 秒 | 8.3 件/分 |
| 8 | 30.7 秒 | 43.5 秒 | 11.0 件/分 |

応答を 20 秒以内にしたいなら 1 台で同時 2 件まで、30 秒まで許すなら同時 4 件まで、という目安になりました。同時 2 件のときに処理量が 1 件のときより下がった原因は、まだ調べていません。約 100 人が同時に使う状態での計測もこれからで、当日の台数はその計測で決めます。

### ハマり①：SPCS のロードバランサーは、接続ごとに振り分ける

台数を増やせば、サービスのインスタンスも増やせます。インスタンスが複数あると、DNS 名に送ったリクエストはロードバランサーがどれかのインスタンスに振り分けます。振り分け方を、CPU_X64_S 3 台・3 インスタンスで実測しました（2026 年 12 月 8 日）。

| 送り方 | インスタンスごとの処理件数 |
|---|---|
| 1 件ずつ 30 回。毎回つなぎ直す | 9 / 11 / 10 |
| 20 件を一気に送る | 10 / 2 / 8 |
| 同じ接続を使い回して 30 回 | 30 / 0 / 0 |

ロードバランサーは、リクエストごとではなく、接続ごとに振り分けていました。HTTP クライアントは、既定では接続を使い回します（keep-alive）。使い回すと、インスタンスを何台に増やしても、1 つのアプリからのリクエストは 1 つのインスタンスに集まります。

対処は、上のコードの `max_keepalive_connections=0` です。LLM を呼ぶたびに接続を作り直すと、ほぼ均等に分かれました。一気に送ると偏る点は残っています。この振り分け方は、公式ドキュメントには見つけられませんでした。実測の結果なので、今後変わる可能性があります。

### 0.5B のモデルには tool calling をさせず、答えのコードブロックを抜き出す

tool calling とは、LLM が「コードを実行する」などの道具を、決まった書式で自分から呼び出す仕組みのことです。Qwen2.5-Coder 0.5B で試したところ、道具を 10 回中 0 回しか呼べませんでした。指示を英語にしても、呼び出しを強制しても同じでした。1.5B のモデルなら、英語の指示で 10 回中 9 回呼べました。

0.5B のまま使うと決めたので、tool calling は使っていません。システムプロンプトで「コード全体を 1 つのコードブロックにまとめる」と指示し、答えの中の最後のコードブロックを正規表現で抜き出します。

```python
def extract_code(answer):
    """答えの中の最後のコードブロックを返す。なければ None"""
    blocks = re.findall(r"```(?:python|py)?[ \t]*\n(.*?)```", answer, re.DOTALL)
    return blocks[-1].strip() if blocks else None
```

## Snowflake ユーザーを作らずにアプリを見せる：Streamlit の埋め込み

Streamlit in Snowflake の埋め込みとは、Snowflake の中の Streamlit アプリを、自分で用意したページの `<iframe>` に表示する機能のことです。2026 年 9 月 15 日に一般提供になりました（[リリースノート](https://docs.snowflake.com/en/release-notes/2026/other/2026-09-15-sis-embedding-ga)）。閲覧者の扱いは 2 通りあり、この記事で使うのは「Snowflake アカウントを持たない閲覧者」向けの方法です（[Embed a Streamlit in Snowflake app for viewers without a Snowflake account](https://docs.snowflake.com/en/developer-guide/streamlit/features/embedding/external-users)）。

公式ドキュメントに書かれている前提と性質は、次のとおりです。

| 項目 | 内容 |
|---|---|
| アプリ | コンテナランタイムで動いていること。Streamlit は 1.53.0 以上 |
| 埋め込み URL | 自分のサーバーが REST API で発行する。認可コードは 10 分間有効で、1 回使うと無効になる |
| 発行するユーザー | 専用のサービスユーザー（`TYPE = SERVICE`）と、権限を絞った専用のロール |
| 閲覧者 | Snowflake にログインしない。全員が、発行したロールの権限でアプリを見る |
| 置けるページ | アカウントのパラメータ `STREAMLIT_EMBEDDING_CONTROLS` に登録した origin だけ |
| リージョン | 商用リージョン。政府向けと中国のリージョンは対象外 |

### アプリをコンテナランタイムで作る

アプリは、コンテナランタイムを指定して作ります。確認した環境は、Python 3.11 のコンテナランタイムと Streamlit 1.68.0 です。

```sql
CREATE COMPUTE POOL IF NOT EXISTS APP_POOL
  MIN_NODES = 1 MAX_NODES = 2 INSTANCE_FAMILY = CPU_X64_XS
  AUTO_RESUME = TRUE AUTO_SUSPEND_SECS = 600;

CREATE OR REPLACE STREAMLIT HACK_DB.APP.CODING_APP
  FROM '@HACK_DB.APP.APP_STAGE/app' MAIN_FILE = 'app.py'
  RUNTIME_NAME = 'SYSTEM$ST_CONTAINER_RUNTIME_PY3_11'
  COMPUTE_POOL = APP_POOL QUERY_WAREHOUSE = HACK_WH;
```

コンテナランタイムのアプリは、開いた人ごとではなく、全員で 1 つのコンテナを共有します。アプリを `CREATE OR REPLACE` で作り直すと、新旧のコンテナが一時的に重なるので、プールの上限は 2 台にしました。

### 埋め込み URL を発行するためだけのロールとサービスユーザーを作る

埋め込み URL を発行するロールには、アプリの `USAGE` と `EMBED` が要ります。`EMBED` は `USAGE` とは別の権限で、アプリの所有者にも自動では付きません。閲覧者は全員このロールの権限でアプリを見るので、ほかの権限は付けません。

```sql
CREATE ROLE IF NOT EXISTS EMBED_ROLE;
GRANT USAGE ON DATABASE HACK_DB TO ROLE EMBED_ROLE;
GRANT USAGE ON SCHEMA HACK_DB.APP TO ROLE EMBED_ROLE;
GRANT USAGE ON STREAMLIT HACK_DB.APP.CODING_APP TO ROLE EMBED_ROLE;
GRANT EMBED ON STREAMLIT HACK_DB.APP.CODING_APP TO ROLE EMBED_ROLE;

CREATE USER IF NOT EXISTS EMBED_SVC TYPE = SERVICE DEFAULT_ROLE = EMBED_ROLE;
ALTER USER EMBED_SVC SET RSA_PUBLIC_KEY = '<公開鍵の本文>';
GRANT ROLE EMBED_ROLE TO USER EMBED_SVC;
```

アプリを `CREATE OR REPLACE` で作り直すと、アプリへの `USAGE` と `EMBED` は消えました。作り直すたびに付け直しています。

サービスユーザーはキーペア認証にしました。秘密鍵と、JWT に入れる公開鍵のフィンガープリントは、次のコマンドで作ります。

```bash
openssl genrsa 2048 | openssl pkcs8 -topk8 -nocrypt -out embed_svc.p8
openssl rsa -in embed_svc.p8 -pubout > embed_svc.pub
echo "SHA256:$(openssl rsa -in embed_svc.p8 -pubout -outform DER | openssl dgst -sha256 -binary | openssl base64)"
```

最後に、`<iframe>` を置いてよいページの origin を登録します。`ACCOUNTADMIN` か、`ALTER ACCOUNT` の権限を持つロールが要ります。origin は `https://` で始まる完全な形で書き、ワイルドカードは使えません。開発用に `http://localhost` は登録できます。

```sql
ALTER ACCOUNT SET STREAMLIT_EMBEDDING_CONTROLS = $$
allowed_embedding_domains:
  - https://script.google.com
  - https://<スクリプトごとの文字列>-script.googleusercontent.com
  - http://localhost:8765
$$;
```

### 入口ページ（GAS）が REST API で埋め込み URL を発行する

入口ページは GAS の Web アプリにしました。`appsscript.json` で、開ける人を社内ドメインに限り、スクリプトはデプロイした人の権限で動かします。

```json
{
  "webapp": {
    "executeAs": "USER_DEPLOYING",
    "access": "DOMAIN"
  }
}
```

埋め込み URL は、`POST /api/v2/databases/{database}/schemas/{schema}/streamlits/{name}:generate-embed-url` で発行します。GAS は、スクリプト プロパティに入れた秘密鍵で JWT に署名し、この API を呼びます。

```javascript
// スクリプト プロパティ: SNOWFLAKE_PRIVATE_KEY / SNOWFLAKE_KEY_FP / TICKET_SECRET
const ACCOUNT_USER = '<組織名>-<アカウント名>.EMBED_SVC'; // 大文字で書く
const MINT_URL = 'https://<組織名>-<アカウント名>.snowflakecomputing.com' +
    '/api/v2/databases/HACK_DB/schemas/APP/streamlits/CODING_APP:generate-embed-url';

function mintEmbedUrl_(parentOrigin) {
  const now = Math.floor(Date.now() / 1000);
  const jwt = b64json_({ alg: 'RS256', typ: 'JWT' }) + '.' +
      b64json_({ iss: ACCOUNT_USER + '.' + prop_('SNOWFLAKE_KEY_FP'), sub: ACCOUNT_USER, iat: now, exp: now + 3600 });
  const res = UrlFetchApp.fetch(MINT_URL, {
    method: 'post',
    contentType: 'application/json',
    headers: {
      'Authorization': 'Bearer ' + jwt + '.' + b64url_(Utilities.computeRsaSha256Signature(jwt, prop_('SNOWFLAKE_PRIVATE_KEY'))),
      'X-Snowflake-Authorization-Token-Type': 'KEYPAIR_JWT',
      'X-Snowflake-Role': 'EMBED_ROLE',
      'Accept': 'application/json',
    },
    payload: JSON.stringify({ parent_origin: parentOrigin }),
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() !== 200) {
    // 応答の本文は実行ログにだけ残し、ブラウザにはステータスコードだけを返す
    console.error('generate-embed-url: ' + res.getResponseCode() + ' ' + res.getContentText());
    throw new Error('埋め込み URL の発行に失敗しました（' + res.getResponseCode() + '）');
  }
  return JSON.parse(res.getContentText()).embed_url;
}

function b64json_(obj) {
  return b64url_(Utilities.newBlob(JSON.stringify(obj)).getBytes());
}

function b64url_(bytes) {
  return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, '');
}

function prop_(key) {
  const value = PropertiesService.getScriptProperties().getProperty(key);
  if (!value) throw new Error('スクリプト プロパティ ' + key + ' が設定されていません');
  return value;
}
```

押さえる点は 3 つです。

- **`X-Snowflake-Role` は必須**。ユーザーの既定のロールは使われず、ヘッダーがないと 400 になる
- **`parent_origin` には、`<iframe>` を置くページの origin を渡す**。登録していない origin を渡すと 403 になる
- **発行にウェアハウスは要らない**。埋め込み URL の発行は SQL のセッションを開かないので、入口ページが開かれてもウェアハウスは動かない

ブラウザ側は、GAS の関数を呼び、返ってきた URL を `<iframe>` の `src` に入れるだけです。

```html
<iframe id="app" allow="clipboard-write"></iframe>
<script>
  document.getElementById('start').addEventListener('click', () => {
    const name = document.getElementById('name').value.trim();
    if (!name) return;
    google.script.run
      .withSuccessHandler((url) => { document.getElementById('app').src = url; })
      .withFailureHandler((e) => { document.getElementById('error').textContent = e.message; })
      .startTest(name, window.location.origin);
  });
</script>
```

### ハマり②：GAS のページは iframe が 2 段なので、origin を 2 つ登録する

GAS の Web アプリは、`https://script.google.com` のページの中に、`https://<スクリプトごとの文字列>-script.googleusercontent.com` の `<iframe>` を作り、自分の HTML をその中に表示します。Streamlit アプリの `<iframe>` から見ると、親が 2 段あります。

内側の origin だけを `STREAMLIT_EMBEDDING_CONTROLS` に登録したところ、ブラウザが表示を拒否しました。外側の `https://script.google.com` も登録すると、表示されました。`parent_origin` に渡すのは内側の origin（ブラウザ側の `window.location.origin`）です。

GAS 側でも、渡された origin が想定した形かを確かめてから発行しています。

```javascript
const ALLOWED_PARENT_ORIGIN = /^https:\/\/[a-z0-9-]+-script\.googleusercontent\.com$/;
if (!ALLOWED_PARENT_ORIGIN.test(parentOrigin)) throw new Error('想定していないページから呼ばれました');
```

親が 2 段のときの扱いは、公式ドキュメントには見つけられませんでした。GAS 以外でも、`<iframe>` の中にさらに埋め込む構成では、同じことが起きると考えられます。

## 誰が使っているかを、署名付きチケットで渡す

埋め込んだアプリは、全員が同じロールの権限で動きます。公式ドキュメントも、アカウントを持たない閲覧者には「全員に同じデータが見える」と書いています。アプリの側から、開いた人を見分ける方法は用意されていません。

そこで、入口ページがチケットを発行することにしました。チケットとは、ユーザー名と期限を JSON にし、HMAC-SHA256 で署名したものです。署名鍵は、入口ページ（GAS）とアプリだけが持ちます。

### 署名鍵は Snowflake の中で作り、SQL の文に値を出さない

署名鍵は、Snowflake の中で乱数から作り、アプリの所有ロールだけが読めるテーブルに入れました。値が SQL の文に現れないので、クエリの履歴にも、コマンドの引数にも残りません。

```sql
CREATE TABLE IF NOT EXISTS HACK_DB.APP.APP_CONFIG (KEY VARCHAR PRIMARY KEY, VALUE VARCHAR);
INSERT INTO HACK_DB.APP.APP_CONFIG (KEY, VALUE)
  SELECT 'TICKET_SECRET', SHA2(UUID_STRING() || UUID_STRING() || UUID_STRING() || UUID_STRING(), 256)
  WHERE NOT EXISTS (SELECT 1 FROM HACK_DB.APP.APP_CONFIG WHERE KEY = 'TICKET_SECRET');
```

アプリはこのテーブルから署名鍵を読みます。GAS には、同じ値をスクリプト プロパティに入れます。`EMBED_ROLE` には、このテーブルの権限を付けません。

### GAS がチケットを作り、埋め込み URL に付ける

```javascript
function startTest(userName, parentOrigin) {
  const name = String(userName || '').trim();
  if (name.length < 1 || name.length > 40) throw new Error('ユーザー名は 1〜40 文字で入れてください');
  if (!ALLOWED_PARENT_ORIGIN.test(parentOrigin)) throw new Error('想定していないページから呼ばれました');
  const payload = b64json_({ u: name, exp: Math.floor(Date.now() / 1000) + 600 });
  const ticket = payload + '.' + b64url_(Utilities.computeHmacSha256Signature(payload, prop_('TICKET_SECRET')));
  // 認可コードは末尾の #code=... にあるので、チケットは # より前に入れる
  const url = mintEmbedUrl_(parentOrigin);
  const i = url.includes('#') ? url.indexOf('#') : url.length;
  const base = url.slice(0, i);
  return base + (base.includes('?') ? '&' : '?') + 'ticket=' + encodeURIComponent(ticket) + url.slice(i);
}
```

### ハマり③：チケットは `#code=` より前のクエリに入れる

埋め込み URL は、認可コードを末尾の `#code=…` に持っていました。チケットを URL の末尾に足すと、認可コードの一部として読まれ、アプリは「Unable to load app」になりました。チケットは `#` より前のクエリに入れます。上のコードで URL を `#` の位置で分けているのは、そのためです。

### アプリがチケットを検証して、ユーザー名を確定する

入口ページが付けたクエリは、アプリの `st.query_params` で受け取れました。アプリは、署名が合っていて期限内のときだけ、ユーザー名を採用します。

```python
import base64
import hashlib
import hmac
import json
import time


def _b64(data):
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def verify(ticket, secret, now=None):
    """正しく署名され、期限内ならユーザー名を返す。そうでなければ None"""
    try:
        payload, signature = ticket.split(".")
        expected = _b64(hmac.new(secret.encode(), payload.encode(), hashlib.sha256).digest())
        data = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
        if hmac.compare_digest(expected, signature.rstrip("=")) and data["exp"] >= (now or time.time()):
            return str(data["u"])
    except Exception:
        pass
    return None
```

```python
if "user" not in st.session_state:
    name = verify(st.query_params.get("ticket", ""), ticket_secret())
    if name is None:
        st.error("入口ページのチケットが確かめられませんでした。入口ページから入り直してください。")
        st.stop()
    st.session_state["user"] = name
```

確定したユーザー名は、LLM への依頼・答え・提出を記録する行に入れます。同じユーザー名で入り直すと、アプリはその名前の一番新しい会話とコードをテーブルから読み戻します。

### チケットで確かめられること、確かめられないこと

| | 内容 |
|---|---|
| 確かめられる | アプリを開いた人が、社内ドメインの Google アカウントで入口ページを通ったこと |
| 確かめられる | ユーザー名が、入口ページを出たあとに書き換えられていないこと |
| 確かめられない | ユーザー名が本人のものであること。ユーザー名は自己申告なので、ほかの人の名前を入れれば、その人の会話とコードが読み戻される |

今回は社内の催しなので、自己申告のままにしました。本人であることまで確かめたいときは、GAS の `Session.getActiveUser().getEmail()` で取ったメールアドレスをチケットに入れる方法が考えられます（今回は試していません）。

ほかに、次の点に気を付けています。

- **入口ページを、認証なしで公開しない**。公式ドキュメントは、埋め込み URL を発行する窓口を、公開したり認証なしで置いたりしないように求めている。入口ページを開ける人が、アプリを開ける人になる
- **埋め込み URL を、ログに書いたり保存したりしない**。公式ドキュメントは、埋め込み URL を「持っているだけで使える認証情報」として扱うように書いている
- **GAS の編集者を絞る**。編集者は、スクリプト プロパティに入っている秘密鍵と署名鍵を読める
- **アプリが使うロールを絞る**。アプリのクエリは、アプリを所有するロールの権限で動く。閲覧者は SQL を直接打てないが、アプリにできることは閲覧者にもできる

## 使っていないときは、コンピュートプールを止める

コンピュートプールは、動いている間ずっと課金されます。使っていないときは止め、アプリが開かれたときに起動するようにしました。

- **起動**: アプリを開いたときに LLM サービスが止まっていれば、アプリが `ALTER COMPUTE POOL … RESUME` と `ALTER SERVICE … RESUME` を実行し、READY になるまで待つ。待ち時間は 1〜3 分
- **停止**: 10 分おきに動くタスクが、最後の操作（記録テーブルの一番新しい行）から 30 分たっていれば、プールを止める

サービスの自動停止（`AUTO_SUSPEND_SECS`）は、Streamlit アプリからの内部の通信を「使われている」と数えなかったので、使いませんでした。

タスクで止める方法にも、引っかかった点があります。タスクを所有するロールに `EXECUTE TASK` の権限がなく、タスクは作成してから 1 度も成功していませんでした。プロシージャを手で呼ぶ確認しかしていなかったので気付かず、3 台のプールが約 3 時間 25 分動き続けました。自動停止は、スケジュールでの実行が成功したことをタスクの履歴で確かめてから頼るようにしています。

```sql
GRANT EXECUTE TASK ON ACCOUNT TO ROLE <タスクを所有するロール>;
GRANT EXECUTE MANAGED TASK ON ACCOUNT TO ROLE <タスクを所有するロール>;
```

## まとめ：部品ごとに、Snowflake の中と外の境目を決める

- **LLM は外に出さず、アプリからだけ呼ぶ**。エンドポイントを `public: false` にし、モデルをイメージに同梱すれば、LLM のコンテナは外部と通信しない。小さなモデルなら GPU なしで動くが、tool calling ができるかどうかはモデルの大きさで変わるので、先に試す
- **人の認証は、すでにある仕組みに任せる**。「社内の人か」は Google Workspace に、「アプリを見てよいか」は埋め込み URL に任せると、Snowflake ユーザーは増えない。その代わり、アプリから見て閲覧者は全員同じになる
- **見分けたい情報は、署名して自分で運ぶ**。ユーザー名のように、アプリが信じてよい値だけをチケットに入れる。何を確かめられて、何を確かめられないかを、先に表にしておく
- **実測しないと分からない挙動がある**。ロードバランサーが接続ごとに振り分けること、GAS では origin が 2 つ要ること、`#code=` の前にクエリを入れることは、どれも動かして分かった

## 参考にした公式ドキュメント

- [Embedding Streamlit in Snowflake apps in external pages](https://docs.snowflake.com/en/developer-guide/streamlit/features/embedding/overview)（埋め込みの概要と、2 つの方式の違い）
- [Embed a Streamlit in Snowflake app for viewers without a Snowflake account](https://docs.snowflake.com/en/developer-guide/streamlit/features/embedding/external-users)（この記事で使った方式の手順）
- [Troubleshoot embedded Streamlit in Snowflake apps](https://docs.snowflake.com/en/developer-guide/streamlit/features/embedding/troubleshooting)（400・401・403 の原因）
- [Snowpark Container Services のサービス仕様のリファレンス](https://docs.snowflake.com/en/developer-guide/snowpark-container-services/specification-reference)
- [llama.cpp の llama-server の README](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md)
