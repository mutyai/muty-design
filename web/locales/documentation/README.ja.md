# Muty Design

[English](../../../README.md) · [简体中文](README.zh-CN.md) · [Français](../../../docs/README.fr.md) · [Deutsch](../../../docs/README.de.md) · [Español](../../../docs/README.es.md) · **日本語**

[![MIT](https://img.shields.io/badge/license-MIT-24292f)](../../../LICENSE) [![Release](https://img.shields.io/github/v/release/mutyai/muty-design?color=e92c56)](https://github.com/mutyai/muty-design/releases/latest)

アイデアや写真、手元の文章から、編集できる SNS 投稿、ビジュアルガイド、プレゼン資料を作成できます。AI で構成案とレイアウトを作るほか、テンプレートや空白のキャンバスからも始められます。テキスト、画像、レイヤーを調整し、画像・PDF・PowerPoint に書き出せます。

**[公式サイトで Muty Design を試す →](https://www.mutyai.com/)** · [Codex プラグインのインストールガイド](https://www.mutyai.com/codex/ja)

[![ポスターの見出しだけを編集し、他のレイヤーはそのまま保持](../../../docs/editor.gif)](https://www.mutyai.com/)

Muty Design は次の 3 つの方法から選んで使えます。

[公式サイト](#website) · [Codex プラグイン](#codex-plugins) · [セルフホスト](#self-host)

<a name="website"></a>

## 1. 公式サイト

### AI に接続する 3 つの方法

| AI の選択肢 | 利用方法 |
| --- | --- |
| **Muty AI の有料プラン**に登録 | ローカル AI CLI や LLM API キーがない場合は、Muty AI の有料プランを利用できます。 [プランをアップグレード](https://www.mutyai.com/?view=membership) |
| 自分の LLM API キー | モデルプロバイダー設定で自分の LLM API キーを登録します。 |
| **ローカル AI ターミナル**を接続 | macOS または Windows 用の Muty Connector を入れ、設定で Codex、Claude Code、DeepSeek Harness などの CLI を検出します。 [Muty Connector をダウンロード](https://www.mutyai.com/?view=settings&tab=providers) |

### 最初のデザインを作る

1. 公式サイトでアイデアを入力します。たとえば「週末のお出かけガイドを 3 ページで作って」と入力します。
2. 構成案を確認し、必要に応じて写真や参考テンプレートを追加します。
3. デザインを生成し、レイヤーを調整して書き出します。

<a name="codex-plugins"></a>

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

Codex で新しいチャットを開き、Muty Design にログインして接続を許可します。 同じアカウントで公式サイトにログインすると、クラウド上の作品も開けます。

未ログインと表示されたら、使用中の Codex アプリで Muty Design を開き、再接続してください。ターミナルでは認証情報の保存先が異なる場合があります。`muty_design` は自動登録されるため、手動での MCP 設定は不要です。ローカルの作品には影響しません。

### macOS 用ローカルプラグイン

Node.js 22.24.0 以降を使用します。AI を使う場合は Codex CLI にログインしてください。作品と個人テンプレートは Mac に保存されます。

```sh
npm ci
codex plugin add muty-design-local@muty-design
```

<a name="self-host"></a>

## 3. Muty Design をセルフホスト

クラウド版は Vercel、または S3 互換ストレージを組み合わせた Docker で運用できます。いずれもマネージド版とセルフホスト版の Supabase に対応しています。 [設定例](../../../.env.example) · [セルフホストガイド](self-host.ja.md)

### 開発用ワークスペースをローカルで起動

`npm ci` と `npm run dev` を実行し、ターミナルに表示されたアドレスを開きます。 ローカルのワークスペースは環境変数ファイルなしで起動できます。

[MIT ライセンス](../../../LICENSE) · [ライセンスと素材](../../../NOTICE.md)
