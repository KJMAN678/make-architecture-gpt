# Make Architecture GPT

macOS で動作する設計支援 Web アプリです。ブラウザの5つのタブで設計を編集し、Claude Desktop や Codex Desktop から MCP 経由で同じ設計を読み書きできます。最後に機能別の Markdown、Mermaid 図、HTML モック、実装指示書をまとめて出力します。

[要件](docs/intent.md) ・ [アーキテクチャ](docs/architecture.md) ・ [設計判断](docs/adr.md) ・ [開発状況](docs/mvp.md)

[実画面で読む実装解説（HTML）](docs/implementation.html) では、ブラウザと MCP からの保存、競合検出、変更提案の承認を「読書ノート」の例でたどれます。リポジトリ直下で `open docs/implementation.html` を実行すると、アプリを起動せずに閲覧できます。

![サンプル「読書ノート」で、USDM の仕様と関連する画面・API・テーブルを編集する画面](docs/images/requirements.png)

## 起動

ビルド済みの実行ファイルがある場合は、そのディレクトリで次のコマンドを実行してください。実行時に Go、Node.js、Docker は不要です。

```sh
./make-architecture-gpt
```

ブラウザで [http://127.0.0.1:7341](http://127.0.0.1:7341) が開きます。ターミナルは起動したままにします。終了は Control+C です。ポートが使用中なら `--port 0` で空きポートを使えます。`--no-open` でブラウザの自動起動を止められます。

### ソースからビルドする場合

macOS の Xcode Command Line Tools（C コンパイラと make）、Go 1.27.0 以上、Node.js 24 と npm を用意します。SQLite ドライバに cgo を使います。初回ビルドには依存パッケージを取得するためのネットワーク接続が必要です。

```sh
git clone https://github.com/KJMAN678/make-architecture-gpt.git
cd make-architecture-gpt
make build
./make-architecture-gpt
```

`make build` は npm のロックファイルから依存パッケージを導入し、型チェックと Vite のビルドを行います。Go は生成物と依存パッケージのライセンス文を同梱した `make-architecture-gpt` をリポジトリ直下に作成します。起動中は [ライセンス一覧](http://127.0.0.1:7341/notices.txt) を参照できます。

## まず試す

1. プロジェクト一覧で「サンプルで試す」を押します。ローカルのアプリデータ内に編集可能な「読書ノート」が新規作成されます。既存のリポジトリには書き込みません。
2. 「要求整理」でログインの仕様行にある `SCR-001` を開きます。「画面モック」でログインを押し、本棚のタブやログアウトの確認画面を試します。
3. 「要件定義」で要求ごとのロバストネス図と全体表示を切り替えます。要求別の図では要素や接続を選択して編集できます。「テーブル設計」ではテーブルをクリックしてカラムを編集します。
4. 「資料出力」で ZIP を生成し、展開後に `README.md` を開きます。この手順は MCP の設定前にも試せます。

## 自分のプロジェクトで設計する

「新規プロジェクト」で名前とプロジェクトのルートフォルダを指定します。指定先に `architecture/` を作成します。設計済みのプロジェクトを再登録するときは「既存を開く」から `architecture/` の**親フォルダ**を選びます。

フォルダを移動したときも「既存を開く」から新しい場所を指定します。移動前の設計ファイルが元の場所にない場合、同じプロジェクト ID の修正依頼などは引き継がれます。移動したプロジェクトが MCP 操作対象だった場合は再指定してください。同じ ID のコピーを同時に2か所で登録することはできません。

| タブ | 操作 |
| --- | --- |
| 機能一覧 | `## 見出し` ごとに実現したいことを箇条書きで入力 |
| 要求整理 | 要求 → 下位要求 → 仕様 の3階層を表で編集。仕様に画面・API・テーブルの ID を追加 |
| 画面モック | 画面遷移、モーダル、タブを確認し、修正箇所を選択 |
| 要件定義 | 最上位の要求ごとに利用者・画面・API・処理・テーブル・外部サービスを図で整理 |
| テーブル設計 | 日本語の論理名でテーブル・カラム・キー・関連を編集 |

編集中のファイルを「保存」または ⌘S で保存します。タブやプロジェクトを切り替えても同じブラウザのページを開いている間は下書きが残ります。MCP と資料出力は保存済みの内容を使います。ページを再読み込みしたり、閉じたりする前に変更を保存してください。

外部から同じファイルが更新されると「差分を確認」が表示されます。「手元の編集を続ける」を選んだ場合、自動でマージは行いません。必要な変更を手元の内容に取り込んでから保存してください。

### 入力例

```md
## ユーザー認証
- ログインしたい
- ログアウトしたい
```

## Desktop からの MCP 接続

アプリ上部の「MCP 接続設定」でこの Mac の実行ファイルの絶対パスを含む設定例をコピーできます。Web サーバーはユーザーが起動し、各 Desktop は同じ実行ファイルに `mcp` 引数を付けて標準入出力で接続します。実行ファイルを移動した場合はパスを更新してください。

### Claude Desktop

[ローカル MCP の設定手順](https://modelcontextprotocol.io/docs/develop/connect-local-servers) に従い、`~/Library/Application Support/Claude/claude_desktop_config.json` の `mcpServers` に以下のエントリを追加し、Claude Desktop を再起動します。既存の設定は保持してください。

```json
{
  "mcpServers": {
    "make-architecture-gpt": {
      "command": "/absolute/path/to/make-architecture-gpt",
      "args": ["mcp"]
    }
  }
}
```

### Codex Desktop

[Codex の MCP 設定](https://developers.openai.com/codex/mcp/) を参照し、`~/.codex/config.toml` に以下のテーブルを追加して Codex を再起動します。既に同名のテーブルがあればその内容を更新します。

```toml
[mcp_servers.make-architecture-gpt]
command = "/absolute/path/to/make-architecture-gpt"
args = ["mcp"]
```

### 接続の確認と使い方

1. Web アプリのプロジェクト一覧で「MCP 操作対象にする」を選びます。Claude と Codex の共通の操作対象は1件のみです。ブラウザで別のプロジェクトを見ても変更されません。
2. Desktop で「`project_context` で現在のプロジェクト名と機能一覧を確認して」と指示し、意図した対象かを確認します。
3. 「機能一覧の不明点を質問し、合意できたらユーザー認証の要求を USDM に整理して保存して」と指示します。生成結果はブラウザに反映されます。
4. 「画面モックを作成して」「操作の流れを一緒に確認してから、要求ごとにロバストネス図を作成して」「論理 ER図を作成して」と工程ごとに進めます。

修正依頼を登録しただけでは AI は動きません。Desktop で「未対応の修正依頼に対応して」と指示してください。対象の変更は即時反映され、他ページの変更は「変更提案」から差分を確認して承認します。対応済みの依頼は「確認完了」にするか、再修正を依頼できます。

参照切れなどは自動で検査します。内容のレビューは Desktop で「要求と画面の不一致や業務上の漏れを調べ、`report_finding` で指摘を登録して」と依頼します。「設計チェック」から対象へ移動できます。

## 保存先と復元

```text
設計対象のリポジトリ/
└── architecture/
    ├── project.yaml
    ├── features.md
    ├── requirements/REQ-001.yaml
    ├── mockups/SCR-001.html
    ├── robustness/REQ-001.yaml
    ├── database/TBL-001.yaml
    └── docs/                     自動生成する資料
```

- 設計データは Git で管理します。アプリは自動コミットしません。AI に大きな変更を依頼する前に、残したい状態をコミットしてください。`features.md` にある機能 ID のコメントは保持してください。
- アプリの設定、登録先、修正依頼、変更提案、AI レビューは `~/Library/Application Support/make-architecture-gpt/workspace.sqlite` に保存します。作業状況はリポジトリをクローンしても移りません。
- 資料は `architecture/docs/` に出力し、同じ内容を ZIP でダウンロードします。`.mag-files.json` は再出力時に手編集を識別する管理ファイルです。未解決事項も資料に含まれるため、共有前に内容を確認してください。
- 1つの設計ファイルは UTF-8 で 4 MiB までです。モックは CSS・JavaScript を含む単独の HTML です。画面遷移先は `<a href="SCR-002.html">` や `<button onclick="location.href='SCR-002.html'">` のように指定します。プレビューでは外部リソースの取得を制限します。ダウンロードした HTML を直接開く際には内容と作成元を確認してください。

### Git で1件だけ復元する

対象リポジトリのルートで次の例を実行します。最後のコマンドは指定ファイルの作業ツリーの変更を置き換えるので、必要な変更を事前に退避してください。

```sh
git log --oneline -- architecture/requirements/REQ-001.yaml
git diff HEAD -- architecture/requirements/REQ-001.yaml
git restore --source=HEAD -- architecture/requirements/REQ-001.yaml
```

この例は直近のコミットに戻します。過去の状態に戻す場合は `HEAD` を `git log` で確認したコミット ID に置き換えます。復元後は「設計チェック」で参照関係を確認してください。

## 開発と検証

```sh
make test
make build
cd web && npx playwright install chromium && cd ..
make e2e
```

- `make test` は Go のテストと静的検査を行います。並行処理の検査は `go test -race ./...` で実行できます。
- `make e2e` はビルドしたバイナリと一時ディレクトリを使ってブラウザと MCP の連携を検査します。既存の Chromium を使う場合は `MAG_TEST_CHROME` に実行ファイルのパスを指定します。実際の Desktop への登録や外部 AI の呼び出しは行いません。
- WebKit でも確認する場合は、`make build` 後に `web/` で `npx playwright install webkit` と `npm run e2e -- --browser webkit` を実行します。`MAG_TEST_CHROME` は指定しません。
- `MAG_HOME` で検証用アプリデータの保存先を分離できます。変更時は Web と MCP の両プロセスで同じ値を使います。ターミナルで設定した環境変数が Desktop に引き継がれない場合があるため、アプリの「MCP 接続設定」に表示される `env` も含めて設定してください。

### 依存ライブラリの見直し

最終リリースから1年以上経ったライブラリは、[ADR-020 の判断基準と再確認のタイミング](docs/adr.md#adr-020)に沿って個別に確認します。現在の3件がどのパッケージから使われているかは、ビルド後にリポジトリ直下で確認できます。

```sh
go mod why -m github.com/segmentio/asm github.com/yosida95/uritemplate/v3
npm --prefix web explain classcat
```

[MIT License](LICENSE)
