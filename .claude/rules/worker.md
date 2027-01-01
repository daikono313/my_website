---
paths:
  - "src/worker.ts"
  - "wrangler.jsonc"
  - "public/_headers"
  - "public/google*.html"
---
# Worker と配信の設定

- Worker（`src/worker.ts`）を通すのは、`wrangler.jsonc` の `run_worker_first` に書いたパスだけにする。それ以外は静的ファイルをそのまま返す（Worker の実行回数は無料枠で 1 日 10 万回。上限を超えても、記録と問い合わせが止まるだけで、ページの表示は止まらない作りにしてある）
- `public/googlee0144773869e051b.html` は Google Search Console の所有確認ファイル。消すと確認が外れる。静的配信は `/〜.html` を `/〜` に転送するので、このパスだけ Worker が転送なしで返している
- Worker の Secrets（`TURNSTILE_SECRET_KEY`・`CONTACT_GAS_URL`・`CONTACT_GAS_SECRET`）は、ダッシュボードで「シークレット」として設定する。「変数」（平文）として足したものは、次の `wrangler deploy` で消える
- CSP（`public/_headers`）に許可を足すときは、その理由を `/privacy/` の記載と合わせて確認する（外部への接続が増えるため）。いま許可している外部は、Cloudflare の解析と Turnstile、もしもアフィリエイトのバナー画像だけ
