# Muty Design

[English](../README.md) · [简体中文](README.zh-CN.md) · [Français](README.fr.md) · [Deutsch](README.de.md) · [Español](README.es.md) · **日本語**

アイデアや写真、手元の文章から、編集できる SNS 投稿、ビジュアルガイド、プレゼン資料を作成できます。AI で構成案とレイアウトを作るほか、テンプレートや空白のキャンバスからも始められます。テキスト、画像、レイヤーを調整し、画像・PDF・PowerPoint に書き出せます。

**[公式サイトで Muty Design を試す →](https://www.mutyai.com/)**

## 最初のデザインを作る

1. 公式サイトでアイデアを入力します。たとえば「週末のお出かけガイドを 3 ページで作って」と入力します。
2. 構成案を確認し、必要に応じて写真や参考テンプレートを追加します。
3. デザインを生成し、レイヤーを調整して書き出します。

## Codex 用クラウドプラグイン

1. Codex のプラグイン一覧に **Muty Design** が表示される場合は有効にします。HTTP MCP サーバーを追加できる環境では、[公式 MCP エンドポイント](https://www.mutyai.com/design/api/mcp)も利用できます。
2. Muty Design にログインして接続を許可します。新しいチャットで「Muty Design で近所のガイドを 3 ページ作って。表紙 1 ページと編集できる本文 2 ページで」と頼んでみてください。
3. チャット内のカードで内容を確認し、**編集**を選びます。同じアカウントで公式サイトにログインすれば、クラウドに保存された作品も開けます。

## macOS 用ローカルプラグイン

1. Codex CLI をインストールします。AI 機能を使う場合は Codex にログインしてください。
2. リポジトリから作成する場合は、Node.js 22.17 以降で `npm ci` と `npm run release -- --source` を実行します。ZIP は `dist/` に作成されます。
3. ZIP を固定のフォルダーに展開し、`Install.command` を実行します。新しい Codex チャットで **Muty Design 桌面版** を有効にし、「Muty Design を開いて」と入力するか、作りたいデザインを伝えます。

ローカルプラグインは作品と個人テンプレートを Mac に保存します。**Muty Connector** は Web 版からローカルの AI ツールを使うためのアプリです。Web 版の**設定 → モデルプロバイダー → ローカル AI ターミナル**で macOS または Windows 版をインストールし、CLI を検出してください。 [公式サイトの設定](https://www.mutyai.com/?view=settings&tab=providers)

## ソースからの起動とセルフホスト

`npm ci` と `npm run dev` を実行し、ターミナルに表示されたアドレスを開きます。クラウド版は Vercel、または S3 互換ストレージを組み合わせた Docker で運用できます。いずれもマネージド版とセルフホスト版の Supabase に対応しています。 [セルフホストガイド](self-host.ja.md)
