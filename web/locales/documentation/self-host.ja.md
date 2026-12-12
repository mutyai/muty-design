# Muty Design のセルフホスト

[English](../../../docs/self-host.en.md) · [简体中文](self-host.zh-CN.md) · [Français](../../../docs/self-host.fr.md) · [Deutsch](../../../docs/self-host.de.md) · [Español](../../../docs/self-host.es.md) · **日本語**

[README に戻る](README.ja.md)
Docker Compose、S3 互換の非公開バケット、セルフホスト版 Supabase を組み合わせることもできます。環境変数は設定例を参照し、起動コマンドとプロキシ設定は [英語版 Docker ガイド](../../../docs/self-host.en.md#run-the-cloud-workspace-with-docker) を確認してください。

## 1. プロジェクトの準備

Node.js 22.17 以降を用意してリポジトリをクローンします。`npm ci` を実行し、[`.env.example`](../../../.env.example) を `.env.local` にコピーします。`MUTY_PUBLIC_HOST` に `https://` を付けずにホスト名を、`MUTY_SUPPORT_EMAIL` にサポート用アドレスを設定します。このファイルは Git に登録しません。

Vercel と Supabase のプロジェクトを作成し、ログインとクラウド保存用に `MUTY_SUPABASE_URL` と `MUTY_SUPABASE_PUBLISHABLE_KEY` を設定します。Supabase ではサイト URL とログインプロバイダーを設定し、`https://YOUR_HOST/design/auth/callback` へのリダイレクトを許可します。

## 2. 必要なサービスの設定

- **ファイルとクリーンアップ** — サンプルで Supabase を設定し、ストレージは Vercel Blob または S3 を選びます。定期クリーンアップを使う場合は `CRON_SECRET` を追加します。
- **サブスクリプション** — Stripe のサーバーキー、2 つの価格 ID、`/design/api/stripe-webhook` の署名シークレットを設定します。プレビューでは Stripe のテストモードを使います。
- **ホスト型 AI** — サーバー側にプロバイダーキーとテキスト・画像モデル ID を設定します。
- **公開テンプレート** — `MUTY_TEMPLATE_LIBRARY_ENABLED=1` にして、公開 HTTPS インデックスまたはテンプレート用バケットを設定します。組み込みテンプレートは初期状態で利用できます。
- **リモート Codex** — Supabase OAuth を有効にし、マイグレーション後に `public.muty_remote_access_token` を Custom Access Token Hook に指定します。
- **Connector のダウンロード** — 署名済みインストーラーとチェックサム一覧を `connector-release/` または `MUTY_CODEX_PACKAGE_DIR` に配置します。

Stripe の設定は任意です。未設定時は決済と契約管理のリンクが表示されません。ログイン、クラウド保存、ユーザー自身の AI はそれぞれ個別に設定できます。公開用の価格ラベルは任意です。有効にする機能の変数だけを追加してください。[設定リファレンス（英語）](../../../docs/configuration.md)

## 3. 生成してデプロイ

Git のコミットからデプロイ用フォルダーを生成します。そのフォルダーの `supabase/migrations/` を順番に Supabase プロジェクトへ適用します。フォルダーを Vercel にリンクし、ビルドと実行時の環境変数を設定してプレビューをデプロイします。

```sh
node --env-file=.env.local scripts/export-instance.mjs ../my-design-deploy HEAD
cd ../my-design-deploy
vercel link
vercel deploy
```

ホーム画面、ログインとコールバックを確認します。有効にした Stripe Webhook、MCP セッション、Connector のダウンロードも確認してから `vercel deploy --prod` を実行します。

## 4. プラグインのパッケージ作成

生成先で `npm run release:remote` を実行すると、自分の MCP サーバーに接続する Codex プラグインを作成できます。`npm run release -- --source` ではローカルプラグインの ZIP を作成します。署名付きインストーラーについては [Connector ガイド](../../../native/codex/README.md)を参照してください。
