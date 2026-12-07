# Muty Design

[English](../README.md) · [简体中文](README.zh-CN.md) · [Français](README.fr.md) · [Deutsch](README.de.md) · [Español](README.es.md) · **日本語**

アイデアや写真、手元の文章から、編集できる SNS 投稿、ビジュアルガイド、プレゼン資料を作成できます。AI で構成案とレイアウトを作るほか、テンプレートや空白のキャンバスからも始められます。テキスト、画像、レイヤーを調整し、画像・PDF・PowerPoint に書き出せます。

**[公式サイトで Muty Design を試す →](https://www.mutyai.com/)**

## 最初のデザインを作る

1. 公式サイトでアイデアを入力します。たとえば「週末のお出かけガイドを 3 ページで作って」と入力します。
2. 構成案を確認し、必要に応じて写真や参考テンプレートを追加します。
3. デザインを生成し、レイヤーを調整して書き出します。

## Web 版で AI を使う 3 つの方法

1. ローカル AI CLI や LLM API キーがない場合は、Muty AI の有料プランを利用できます。
2. モデルプロバイダー設定で自分の LLM API キーを登録します。
3. macOS または Windows 用の Muty Connector を入れ、設定で Codex、Claude Code、DeepSeek Harness などの CLI を検出します。

[Model settings](https://www.mutyai.com/?view=settings&tab=providers)

## GitHub から Codex プラグインをインストール

### クラウドプラグイン

```sh
codex plugin marketplace add mutyai/muty-design
codex plugin add muty-design-cloud@muty-design
```

Codex で新しいチャットを開き、Muty Design にログインして接続を許可します。

### macOS 用ローカルプラグイン

Node.js 22.17 以降を使用します。AI を使う場合は Codex CLI にログインしてください。作品は Mac に保存されます。

```sh
git clone https://github.com/mutyai/muty-design.git
cd muty-design
npm ci
codex plugin marketplace add .
codex plugin add muty-design@muty-design
```

非公開リポジトリでは Git の HTTPS 認証を設定するか、認可済み SSH キーで `git@github.com:mutyai/muty-design.git` を使用します。

両方を使う場合はローカルのソースを登録し、追加で `codex plugin add muty-design-cloud@muty-design` を実行します。GitHub を登録済みの場合は先に `codex plugin marketplace remove muty-design` を実行します。

## ソースからの起動とセルフホスト

`npm ci` と `npm run dev` を実行し、ターミナルに表示されたアドレスを開きます。クラウド版は Vercel、または S3 互換ストレージを組み合わせた Docker で運用できます。いずれもマネージド版とセルフホスト版の Supabase に対応しています。 [セルフホストガイド](self-host.ja.md)
