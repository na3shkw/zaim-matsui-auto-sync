# Zaim-Matsui Auto Sync

[![Test](https://github.com/na3shkw/zaim-matsui-auto-sync/actions/workflows/test.yml/badge.svg)](https://github.com/na3shkw/zaim-matsui-auto-sync/actions/workflows/test.yml)
[![CodeQL](https://github.com/na3shkw/zaim-matsui-auto-sync/actions/workflows/github-code-scanning/codeql/badge.svg)](https://github.com/na3shkw/zaim-matsui-auto-sync/actions/workflows/github-code-scanning/codeql)

## 概要

松井証券の資産状況を Zaim に同期するコマンドラインアプリケーションです。
Zaim には松井証券の連携があるものの、[松井証券の電話番号認証導入によって自動的な同期ができない](https://content.zaim.net/questions/show/1125)という背景があります。

このコマンドラインアプリケーションでは松井証券にログインして資産状況を取得し、そのデータを Zaim に記録する、またはファイルに出力するものです。
cron などを利用して定期実行することを想定しています。

| コマンド | 内容 |
|---|---|
| `export-matsui-balance` | 現在の評価額をファイルに出力する |
| `sync-matsui-zaim` | 前回からの差分を Zaim に収入として記録する |

> [!WARNING]
> Zaim への直接記録（`sync-matsui-zaim`）は現在実質的に動作しません。
> Zaim API は 2026年12月7日に提供終了し、Zaim のウェブ画面からの登録（`ZAIM_REGISTER_METHOD=web`）もログインが WAF にブロックされて遮断されます。
> `export-matsui-balance` で残高を出力し、Zaim への記録は手動などで行ってください。

## 前提要件

- `sync-matsui-zaim` を使う場合、Zaim API にアプリケーションが登録してある（コンシューマ ID とコンシューマシークレットがある）こと。
- VNC クライアントがインストールされていること。
    - 事前セットアップに必要。

### パスワードログイン方式を使う場合

- 松井証券の SMS 認証を有効にしていること。
- Android スマートフォンで SMS を受信し、Google メッセージで内容を確認できること。

## 事前セットアップ

### `.env` ファイルの作成

`.env.example` をコピーして `.env` ファイルを作成し、各項目の内容を設定する。

ログイン方式は `MATSUI_LOGIN_METHOD` で選択できる。

| 値 | 説明 |
|---|---|
| `password` | パスワード + SMS 認証によるログイン（デフォルト） |
| `passkey` | パスキーによるログイン |

### パスキーの登録（パスキーログイン方式を使う場合）

パスキーログイン方式を利用する場合は、事前に下記の手順でパスキーを登録して資格情報を保存する。
パスワードログイン方式を使う場合はこの手順は不要。

1. `.env` の `MATSUI_LOGIN_METHOD=passkey` を設定する。
2. 下記のコマンドでパスキー登録ツールを起動する。ヘッドレスモードでは実行できないため VNC 接続が必要。
    ```bash
    docker compose run --rm -e APP_COMMAND='register-matsui-passkey' -e HEADLESS=false --publish <ホスト側 VNC ポート>:5901 app
    ```
3. `localhost:<ホスト側 VNC ポート>` に VNC 接続する。
4. ブラウザで松井証券お客様サイト > セキュリティ設定 > パスキー登録 からパスキーを登録する。
5. 登録が完了したらターミナルで Enter を押す。

### Google へのログイン（パスワードログイン方式を使う場合）

Google メッセージへのアクセスをスムーズに行うため、事前に Chromium でログインとデバイスのペア設定を行う。

1. 下記のコマンドで Chromium を起動する。ホスト側 VNC ポートは適宜選択して入力する。
    ```bash
    docker compose run --rm -e APP_COMMAND='login-google' -e APP_ARGS='https://www.google.com' --publish <ホスト側 VNC ポート>:5901 app
    ```
2. `localhost:<ホスト側 VNC ポート>` に VNC 接続する。認証はなし。
3. 手動操作で Google にログインする。
4. ログイン後、https://messages.google.com/web/ に遷移してデバイスのペア設定を行う。
5. Chromium を閉じる。
6. 下記のコマンドで再度 Chromium を開き、VNC 接続してメッセージ内容が表示されることを確認する。
    ```bash
    docker compose run --rm -e APP_COMMAND='login-google' -e APP_ARGS='https://messages.google.com/web/' --publish <ホスト側 VNC ポート>:5901 app
    ```

### 残高をファイルに出力する場合の設定

`export-matsui-balance` は Zaim には記録せず、実行ごとに現在の評価額を出力する。
前回値や差分は出力しない（差分は受け取る側で計算する）。総額記録ファイル・Zaim の設定（`config.json` の `zaim`）・Zaim のアクセストークンは不要。

`.env` に下記を設定する。

- `BALANCE_OUTPUT_DIR`（必須）: 出力先のディレクトリ。未設定の場合はエラーになる。Docker で実行する場合はホスト側のディレクトリを指定する（コンテナ内の場所は固定）。ディレクトリはあらかじめ作成し、コンテナのユーザー（既定は UID 1000。`PUID` / `PGID` で変更できる）が書き込めるようにしておく。

出力先には下記のファイルを書き込む。

| ファイル | 内容 |
|---|---|
| `latest.json` | 最新のスナップショット（一時ファイルに書いてから置き換える） |
| `history.jsonl` | 全スナップショットの履歴（1 行に 1 スナップショット） |

スナップショットは [CloudEvents 1.0](https://github.com/cloudevents/spec) の JSON 形式とする。

```jsonc
{
  "specversion": "1.0",
  "id": "2b0c6a8e-...",  // 実行ごとに一意（受け取る側での重複排除に使う）
  "source": "https://github.com/na3shkw/zaim-matsui-auto-sync",
  "type": "io.github.na3shkw.matsui.balance.snapshot.v1",  // 形式を変える場合は末尾の版を上げる
  "time": "2026-12-30T09:00:00+09:00",  // 取得時刻
  "datacontenttype": "application/json",
  "data": {
    "accounts": [
      {
        "name": "NISA",  // config.json の accounts[].name（有効な口座の間で重複不可）
        "type": "fund",  // config.json の accounts[].matsui.type
        "matsuiAccountName": "NISA口座(積立)",  // config.json の accounts[].matsui.accountName
        "amount": 1234567,  // 評価額（円）
        "currency": "JPY"
      }
    ]
  }
}
```

### Zaim のウェブ画面から登録する場合の設定

> [!WARNING]
> Zaim のウェブ画面へのログインは AWS WAF にボットと判定されて遮断されるため、この方式は現在動作しません。

Zaim API は 2026年12月7日に提供終了するため、Zaim のウェブ画面を操作して収入を登録する方式（`ZAIM_REGISTER_METHOD=web`）を利用できる。
`.env` に下記を設定する。

- `ZAIM_REGISTER_METHOD=web`
- `ZAIM_EMAIL` / `ZAIM_PASSWORD`: くふうアカウントのメールアドレスとパスワード
- `ZAIM_TOTP_SECRET`: くふうアカウントの2段階認証（認証アプリ）を設定する際に表示されるシークレットキー（2段階認証を有効にしていない場合は不要）

ログインセッションは `CHROMIUM_USER_DATA_DIR_ZAIM` に保存され、次回以降の実行で再利用される。
ウェブ画面からの登録は当日の日付のみに対応している。

松井証券の処理を行わずに Zaim のウェブ画面の操作だけを確認するには、`zaim-cli web` コマンドを使用する。

```bash
# ログインしてセッションを保存する（2段階認証の設定確認にも使える）
docker compose run --rm -e APP_COMMAND='zaim-cli' -e APP_ARGS='web login --pretty-log' app

# 入力と検証までを行い、「入力する」ボタンは押さない（Zaim には登録されない）
docker compose run --rm -e APP_COMMAND='zaim-cli' -e APP_ARGS='web register-income --category-id <カテゴリID> --to-account-id <口座ID> --amount 1 --dry-run --pretty-log' app
```

`--dry-run` を外すと実際に登録される。ブラウザで入力内容を目視確認したい場合は、`HEADLESS=false` と `--wait` を指定する。Docker では VNC サーバーを起動してポートを公開し、VNC 経由で確認する。

```bash
docker compose run --rm -e APP_COMMAND='zaim-cli' -e APP_ARGS='web register-income --category-id <カテゴリID> --to-account-id <口座ID> --amount 1 --dry-run --wait --pretty-log' -e HEADLESS=false -e ENABLE_VNC=1 --publish <ホスト側 VNC ポート>:5901 app
```
画面構造が変わって登録に失敗するようになった場合は、下記コマンドで画面ありのブラウザを VNC 経由で開き、手動で操作して画面の HTML・スクリーンショットと登録リクエストを保存する。
保存先は `appdata/error-logs/zaim-inspect-<日時>/` となる。保存内容をもとに `src/modules/zaim-web/selectors.ts` を更新する。

```bash
docker compose run --rm -e APP_COMMAND='zaim-cli' -e APP_ARGS='web inspect --pretty-log' -e ENABLE_VNC=1 --publish <ホスト側 VNC ポート>:5901 app
```

`requests.jsonl` には CSRF トークン等が含まれるため、共有する際は注意する（くふうアカウントへのリクエストはパスワードを含むため記録しない）。

### Zaim API のアクセストークンを取得する

`ZAIM_REGISTER_METHOD=api`（デフォルト）で Zaim API を利用する場合のみ必要。
下記コマンドを実行し、コマンドラインの指示に従って認証する。

```bash
docker compose run --rm -e APP_COMMAND='zaim-cli' -e APP_ARGS='auth setup-token' app
```

### `config.json` ファイルの作成

`config.example.json` をコピーして `config.json` ファイルを作成し、各項目の内容を設定する。

同期対象の口座ごとに `accounts` 配列の要素を追加する。
`export-matsui-balance` だけを使う場合、`zaim` は省略できる。

```jsonc
{
  "accounts": [
    {
      "name": "NISA",   // 任意の名前
      "enabled": true,  // 無効化したい場合は false にする
      "matsui": {
        "type": "fund", // 下記 (A) を参照
        "accountName": "NISA口座(積立)" // 下記 (B) を参照
      },
      "zaim": {
        "accountId": 12345678,  // 下記 (C) を参照
        "categoryId": 12345678  // 下記 (D) を参照
      }
    }
  ]
}
```

#### (A) `matsui.type`

同期する資産の種別を指定するもの。

| 値 | 対象 | 記録内容 |
|---|---|---|
| `fund` | 投資信託 | 評価額合計 |
| `usstock` | 米国株 | 株式時価総額合計（円換算） |
| `usstock-power` | 米国株余力 | 米国株口座の使用可能現金合計（円建て + ドル建てをリアルタイムレートで円換算した値） |

#### (B) `matsui.accountName`

この値は同期対象の口座を指定するもの。

- **投資信託 (`type: "fund"`) の場合**:
  - 松井証券の投資信託残高照会ページにアクセスし、全保有銘柄の表にある「口座区分」列の値を設定する
  - 例: `"NISA口座(積立)"`、`"特定口座"`
- **米国株・米国株余力 (`type: "usstock"` / `"usstock-power"`) の場合**:
  - 任意の文字列を設定する（データ取得にはこの項目を利用しない）

#### (C) `zaim.accountId`

この値は同期先の Zaim の口座 ID を指定するもの。
下記コマンドを実行して口座 ID 一覧を取得し、記録先の口座 ID を設定する。
異なる松井証券の口座の同期先として Zaim の同じ口座 ID は設定できないことに注意する。
口座 ID・カテゴリ ID は Zaim のウェブ画面の入力フォームでも同じ値が使われているため、登録方式によらず共通である。

```bash
docker compose run --rm -e APP_COMMAND='zaim-cli' -e APP_ARGS='account list' app
```

#### (D) `zaim.categoryId`

この値は同期先の Zaim の収入カテゴリ ID を指定するもの。
下記コマンドを実行して収入カテゴリ ID 一覧を取得し、記録に利用するカテゴリ ID を設定する。

```bash
docker compose run --rm -e APP_COMMAND='zaim-cli' -e APP_ARGS='category list --mode income' app
```

### 総額記録ファイルを作成する

`sync-matsui-zaim` を使う場合のみ必要。

`appdata/zaim/zaim-total-amount.example.json` ファイルをコピーして `appdata/zaim/zaim-total-amount.json` を作成し、内容を適宜編集して保存する。

```jsonc
[
  {
    "amount": 0,  // 記録開始時点での Zaim の口座残高
    "accountId": 12345678,  // config.json の zaim.accountId と同じ値
    "updatedAt": "2025-09-01T12:34:56+09:00"
  }
]
```

## 実行方法

### 残高をファイルに出力する

```bash
docker compose run --rm -e APP_COMMAND='export-matsui-balance' app
```

取得した評価額をログに出力するだけで、ファイルに書き込まないドライランモードで実行したい場合は下記のコマンドを実行する。

```bash
docker compose run --rm -e APP_COMMAND='export-matsui-balance' -e APP_ARGS='--dry-run' app
```

### Zaim に記録する

> [!WARNING]
> 現在は実質的に動作しない（[概要](#概要)を参照）。

```bash
docker compose run --rm -e APP_COMMAND='sync-matsui-zaim' app
```

Zaim への記録と総額記録ファイルの更新を行わないドライランモードで実行したい場合は下記のコマンドを実行する。`ZAIM_REGISTER_METHOD=web` の場合は、ログインから入力フォームへの入力・検証まで（「入力する」ボタンを押す直前まで）を実際に行う。

```bash
docker compose run --rm -e APP_COMMAND='sync-matsui-zaim' -e APP_ARGS='--dry-run' app
```

## 開発環境構築

### 事前セットアップ

#### パスキーの登録（パスキーログイン方式を使う場合）

1. 下記のコマンドでパスキー登録ツールを起動する。
    ```bash
    HEADLESS=false npm run register-passkey
    ```
2. ブラウザで松井証券お客様サイト > セキュリティ設定 > パスキー登録 からパスキーを登録する。
3. 登録が完了したらターミナルで Enter を押す。

#### Google へのログイン（パスワードログイン方式を使う場合）

1. 下記のコマンドで Chromium を起動する。
    ```bash
    $(find $PLAYWRIGHT_BROWSERS_PATH/ -executable -name chrome -print -quit) --no-sandbox --user-data-dir=./appdata/chromium/google https://www.google.com
    ```
2. 手動操作で Google にログインする。
3. ログイン後、https://messages.google.com/web/ に遷移してデバイスのペア設定を行う。
4. Chromium を閉じる。
5. 下記のコマンドで Playwright 経由で Chromium を起動する。
    ```bash
    npx playwright cr --user-data-dir=./appdata/chromium/google https://messages.google.com/web/
    ```
6. メッセージ内容が表示されることを確認する。
