# Muty Design

[English](../README.md) · [简体中文](README.zh-CN.md) · [Français](README.fr.md) · [Deutsch](README.de.md) · [Español](README.es.md) · **日本語**

アイデアや写真、手元の文章から、編集できる SNS 投稿、ビジュアルガイド、プレゼン資料を作成できます。AI で構成案とレイアウトを作るほか、テンプレートや空白のキャンバスからも始められます。テキスト、画像、レイヤーを調整し、画像・PDF・PowerPoint に書き出せます。

**[公式サイトで Muty Design を試す →](https://www.mutyai.com/)**

Muty Design は次の 3 つの方法から選んで使えます。

## 1. 公式サイト

### Web 版で AI を使う 3 つの方法

| AI の選択肢 | 利用方法 |
| --- | --- |
| **Muty AI の有料プラン** | ローカル AI CLI や LLM API キーがない場合は、Muty AI の有料プランを利用できます。 |
| **自分の LLM API キー** | モデルプロバイダー設定で自分の LLM API キーを登録します。 |
| **Muty Connector でローカル AI CLI を利用** | macOS または Windows 用の Muty Connector を入れ、設定で Codex、Claude Code、DeepSeek Harness などの CLI を検出します。 |

[Model settings](https://www.mutyai.com/?view=settings&tab=providers)

### 最初のデザインを作る

1. 公式サイトでアイデアを入力します。たとえば「週末のお出かけガイドを 3 ページで作って」と入力します。
2. 構成案を確認し、必要に応じて写真や参考テンプレートを追加します。
3. デザインを生成し、レイヤーを調整して書き出します。

## 2. Codex プラグイン

GitHub リポジトリをクローンし、ローカルのマーケットプレイスとして登録します。同じディレクトリで必要なプラグインをインストールしてください。

```sh
git clone https://github.com/mutyai/muty-design.git
cd muty-design
codex plugin marketplace add .
```

### クラウドプラグイン

```sh
codex plugin add muty-design@muty-design
```

Codex で新しいチャットを開き、Muty Design にログインして接続を許可します。

### macOS 用ローカルプラグイン

Node.js 22.17 以降を使用します。AI を使う場合は Codex CLI にログインしてください。作品は Mac に保存されます。

```sh
npm ci
codex plugin add muty-design-local@muty-design
```

## 3. Muty Design をセルフホスト

クラウド版は Vercel、または S3 互換ストレージを組み合わせた Docker で運用できます。いずれもマネージド版とセルフホスト版の Supabase に対応しています。 [セルフホストガイド](self-host.ja.md)

### 開発用ワークスペースをローカルで起動

`npm ci` と `npm run dev` を実行し、ターミナルに表示されたアドレスを開きます。
