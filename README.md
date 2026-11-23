# サロン投稿・カルテ帳（PWA版）

ネイルサロン向けの業務アプリです。Claude の中で作ったモックを、自分のサーバーと Claude API で動く PWA にしました。1台のサーバーで、何店でも受け持てます。

- **投稿画像**：予約表／ネイル写真／季節・時事の画像を作り、投稿文を AI が下書き。スマホでは共有メニューから保存・Instagram へ
- **カルテ**：来店ごとの会話メモを AI が要約、来店周期と次回の目安を計算、お客様ごとのまとめと LINE 文例
- **テンプレート**：T0（お店の基本情報）＋ T1〜T22 の業務別テンプレートで下書き
- **スタッフ（オーナーだけ）**：評価をその都度記録し、1か月／3か月／半年／1年／全体でまとめる
- **担当者**：カルテと投稿画像で、担当者をドロップダウンから選ぶ

## 昼間は出なくても回る仕組み

運営者（自分）が昼間ほかの仕事をしていても、お店が困らず、夜にまとめて対応できるようにしています。

| いつ | 何が起きるか | どこ |
| --- | --- | --- |
| 昼・お店が困ったとき | 右下の「？」→「質問する」で、AI が使い方ガイドをもとにその場で答える（よくある質問は AI を使わず即答） | `src/components/HelpWidget.tsx`、`src/lib/help-guide.ts` |
| 昼・解決しないとき | 「？」→「問い合わせ」で送る。お店には「翌営業日の夜までにお返事」と受付メール | `/api/inquiries` |
| 昼・「使えない（急ぎ）」 | 運営者にすぐメール（見られるときだけ見ればよい） | `/api/inquiries` |
| 昼・エラー | 記録して、運営者にメール（同じ種類は1時間に1通まで）。AI のキーが使えないときは6時間に1通 | `src/lib/events.ts` |
| 昼・サーバーが落ちた | Docker が自動で立ち上げ直す。固まったら見張り役が再起動。アプリの上に「サーバーにつながりません」と出して、戻ったら「つながりました」 | `compose.yaml`、`deploy/watchdog.sh`、`src/components/StatusNotice.tsx` |
| 夜 19:00 | **夜のまとめ**を1通メール。新しい問い合わせを Claude が「急ぎ度・要点・返事の案」付きで並べ、エラー・再起動・バックアップ・AI の利用回数もまとめる。何もない日も届く（届かなければ止まっている合図） | `src/lib/digest.ts` |
| 夜・自分 | 運営画面（`/ops`）で返事を直して送る（メール＋アプリの「送った問い合わせ」に出る）。必要ならお知らせを出す | `src/app/ops` |
| 毎日 3:00 | バックアップ（14日分）と、古い記録の片付け。S3 にも送れる | `src/lib/backup.ts`、`deploy/backup-sync.sh` |

返事の目安（「翌営業日の夜まで」）は `src/lib/support-policy.ts` の1か所で変えられます。画面・AI の案内・受付メール・サポートのページに反映されます。

夜にやることは、だいたいこれだけです：**夜のまとめメールを読む → 運営画面で返事を直して送る**。

## 必要なもの

- Node.js 20.9 以上（22 で確認しています）
- Claude API のキー（https://console.anthropic.com ）※ 画面だけ試すなら不要（`AI_MOCK=1`）
  - Max・Ultra プランの「毎月の API クレジット」を使うときは、claude.ai の 設定 → 請求 → API クレジット で Console の組織をリンクし、その組織でキーを発行します。クレジットが切れると AI が止まるので、Console で自動チャージを入れておくと安心です。

## 自分のパソコンで動かす

API キーもメールの設定もなしで、すぐに全部の画面を試せます。

### 1. 準備（最初の1回だけ）

```bash
npm install
cp .env.example .env.local
```

`.env.local` を開いて、次の2行を書き換えます（ほかはそのままで動きます）。

```ini
OPERATOR_EMAIL=you@example.com   # 自分のメールアドレス（ログインに使うだけ。メールは届きません）
AI_MOCK=1                        # AI はテスト用の文章を返す（料金ゼロ）
```

### 2. 起動

```bash
npm run build
npm start                        # http://localhost:3000
```

画面やコードを直しながら試すときは、`npm run dev` でも動きます（保存すると自動で反映。ビルドは不要）。止めるときはターミナルで `Ctrl + C`。

### 3. ログイン

1. `http://localhost:3000` を開き、`OPERATOR_EMAIL` のアドレスを入れて「コードを送る」。
2. 6桁のコードが**画面に出ます**（`SHOW_LOGIN_CODE=1` のため）。ターミナルにもメールの中身が出ます（`SMTP_URL` が空のため）。
3. コードを入れるとアプリが開きます。初めてのときは、運営者用（テスト用）のお店が作られ、自分がそのお店のオーナーになります。

### 4. 試してみる

| 画面 | 試すこと |
| --- | --- |
| カルテ | 「サンプルのお客様を入れる（8人）」→ お客様を選んで、会話メモを書いて「Claudeで要約して保存」 |
| 投稿画像 | 空き枠を入れて「Claudeで下書き」→「画像を保存・共有」 |
| テンプレート | T0 にお店の情報を入れて、T1〜T22 から選んで下書き |
| スタッフ | 「サンプルのスタッフを入れる（2人）」→ 評価を記録してまとめを見る |
| 運営画面 | 「設定」→「運営画面」。「お店を追加」で店名とオーナーのメールアドレスを入れると、別のお店ができます |

`AI_MOCK=1` のあいだ、AI の答えは「（テスト用の文章です…）」のような決まった文章です。本物の Claude で試すときは、`.env.local` を `AI_MOCK=0` にして `ANTHROPIC_API_KEY=` にキーを入れ、起動し直してください（`npm start` のときは `npm run build` からやり直し）。

### 5. ほかの人として試す

- 運営画面の「お店を追加」で、オーナーのアドレスを適当に（例：`owner@example.com`）入れてお店を作ります。
- ログアウトして、そのアドレスでログインすると、そのお店のオーナーとして使えます。コードは同じく画面に出ます。
- オーナーは「設定」→「メンバーを招待」でスタッフを追加できます。スタッフでログインすると、「スタッフ」の画面が出ないことを確かめられます。

`OPERATOR_EMAIL` が空のときは、以前と同じく「最初にログインした人」がオーナーになります（1店だけで使う場合）。

### データを消して最初からやり直す

データは `data/salon.db` の1ファイルです。サーバーを止めてから、`data/salon.db`・`data/salon.db-wal`・`data/salon.db-shm` を消して起動し直すと、まっさらに戻ります（`data/backups/` は毎日のバックアップです）。

### うまく動かないとき

- **`npm install` で better-sqlite3 のエラー**：Node.js のバージョンを確かめてください（20.9 以上。22 がおすすめ）。古いと部品のビルドが必要になり、失敗しやすくなります。
- **ポート 3000 が使われている**：`npm start -- -p 3001` のように別の番号で起動します。
- **ログインコードが画面に出ない**：`.env.local` の `SHOW_LOGIN_CODE=1` を確かめて、起動し直してください。ターミナルのメールの中身にも、コードが出ています。
- **AI のボタンを押すと「AIの下書きは、いま使えません」**：`AI_MOCK=1` か、`ANTHROPIC_API_KEY` のどちらかが要ります。
- `npm run dev` を動かすと、Next.js が `AGENTS.md` を自動で作ります。AI ツール向けのメモなので、消しても入れたままでも動きには関係ありません。

### スマホで試す

PWA（ホーム画面に追加・オフライン対応）は HTTPS が必要です（`localhost` だけは例外）。

```bash
cloudflared tunnel --url http://localhost:3000   # 表示された https://〜.trycloudflare.com をスマホで開く
```

> 外から開ける状態にする前に、必ず `SHOW_LOGIN_CODE=0` にしてください（1 のままだと、登録済みのメールアドレスを知っている人がログインできてしまいます）。夜のまとめと運営画面でも注意が出ます。

## 本番（AWS Lightsail ＋ Docker）

サーバー1台（Lightsail の Linux、メモリ 1GB 以上がおすすめ）で、アプリと HTTPS の入口（Caddy）を Docker で動かします。

1. **Lightsail でインスタンスを作る**：Ubuntu 24.04、静的 IP を付ける。「ネットワーキング」で **HTTPS（443）** を開ける（22 と 80 は最初から開いています）。
2. **ドメインを向ける**：`karte.example.com` などの A レコードを静的 IP に。
3. **メールの送り方を決める**：Amazon SES（おすすめ）か Gmail のアプリパスワード。`SMTP_URL` に入れます。
4. **コードを置く**：
   ```bash
   sudo apt-get update && sudo apt-get install -y git
   git clone https://github.com/<あなた>/<リポジトリ>.git salon && cd salon
   sudo bash deploy/setup-lightsail.sh      # 1回目は .env を作って止まる
   sudo nano .env                           # DOMAIN, APP_URL, OPERATOR_EMAIL, ANTHROPIC_API_KEY, SMTP_URL, MAIL_FROM
   sudo bash deploy/setup-lightsail.sh      # 2回目で Docker を入れて起動
   ```
   セットアップは、Docker・スワップ 2GB・見張り役（2分ごと）・バックアップの送信（1時間ごと）まで入れます。
5. `https://<DOMAIN>` を開いて、`OPERATOR_EMAIL` でログイン →「設定」→「運営画面」。
6. （任意）**バックアップをサーバーの外にも**：Lightsail のバケット（または S3）を作り、アクセスキーを `sudo aws configure` に入れ、`.env` に `BACKUP_S3_URI=s3://バケット名/salon-backups`。aws コマンドは `sudo snap install aws-cli --classic`。

### 更新

```bash
cd salon && sudo bash deploy/update.sh    # git pull → 作り直し（数秒止まります。お店の少ない夜に）
```

### 困ったとき（サーバー）

```bash
sudo docker compose ps                    # 動いているか
sudo docker compose logs --tail 200 app   # アプリのログ
sudo tail -50 /var/log/salon-watchdog.log # 見張り役が再起動したか
sudo touch deploy/.maintenance            # 自分で止めて作業するとき（見張り役を止める。終わったら消す）
```

戻すとき：`sudo docker compose stop app` → `data/salon.db` を `data/backups/salon-YYYYMMDD-HHMM.db` で置き換え（`-wal` `-shm` は消す）→ `sudo docker compose start app`。

## GitHub

- `.github/workflows/ci.yml`：push と PR で、ビルド・型チェック・Docker イメージが作れるかを確かめます。
- `.env` と `data/` はリポジトリに入れません（`.gitignore` 済み）。

## ログインの仕組み

- メールに **6桁のコード** と **ログイン用のリンク** の両方を載せます（有効期限 10 分、5 回間違えると無効）。
- iPhone のホーム画面から開いた PWA は、Safari とログイン状態（Cookie）を共有しません。PWA では**コードを入力**してもらいます。
- ログインは 90 日続きます。
- ログインできるのは、登録済みの人と運営者だけです。登録されていないアドレスにはコードを送りません（返事は同じなので、登録の有無は外からわかりません）。

## 権限

| データ | 運営者 | オーナー | スタッフ |
| --- | --- | --- | --- |
| カルテ（お客様・来店・まとめ） | 自分の店だけ | 読み書き | 読み書き |
| T0 お店の基本情報 | 自分の店だけ | 読み書き | 読むだけ |
| スタッフの評価の記録・まとめ | 自分の店だけ | 読み書き | **見えない**（API でも 403） |
| メンバーの招待・削除 | 自分の店だけ | できる | できない |
| 運営画面（全店の一覧・問い合わせ・お知らせ） | できる | **ない**（404） | **ない**（404） |

運営画面でも、ほかのお店のカルテの中身は見えません（店名・人数・お客様の数・最終ログイン・AI の回数だけ）。

## 構成

```
src/
  app/
    page.tsx              アプリ本体（＋右下の「？」）
    login/ settings/      ログイン・設定（React）
    ops/                  運営画面（運営者だけ）
    support/              サポートについて（だれでも見られる）
    api/
      auth/* me docs/* staff-names members ai   アプリの機能
      help                「？」→「質問する」（Claude がガイドをもとに答える）
      inquiries           問い合わせ（送る・自分の分を見る）
      status health       お知らせ・動いているか
      client-errors       画面のエラーの記録
      ops/*               運営画面の API（運営者だけ）
  components/
    HelpWidget.tsx        右下の「？」
    StatusNotice.tsx      上の知らせ（お知らせ・サーバーにつながらない・オフライン）
    ClientErrorReporter.tsx
  lib/
    db.ts                 SQLite とテーブル（バージョンごとに自動で移行）
    auth.ts docs.ts       ログイン・データと権限
    claude.ts             Claude API
    help-guide.ts help-faq.ts support-policy.ts   使い方ガイド・よくある質問・サポートの決まりごと
    digest.ts             夜のまとめ
    events.ts             記録とエラーの知らせ
    backup.ts scheduler.ts   バックアップ・サーバーの中の時計
  instrumentation.ts      サーバー起動時に時計を動かす
  client/app.js           画面の動き（モックから移植した素の JavaScript）
deploy/                   Lightsail 用のスクリプトと Caddy の設定
compose.yaml Dockerfile   本番用
```

**画面を変えたら `src/lib/help-guide.ts` も直してください。** アプリ内の AI は、ここに書いてあることだけを根拠に答えます。

## AI の料金と上限

- 短い文章・要約・アプリ内ヘルプ：`CLAUDE_MODEL_QUICK`（初期値 `claude-haiku-5-5`）。ヘルプの使い方ガイドはキャッシュして安くしています。
- 長めの文章・まとめ・夜のまとめ：`CLAUDE_MODEL_DEFAULT`（初期値 `claude-sonnet-5-5`）
- 1 人 1 日あたりの回数の上限：`AI_DAILY_LIMIT`（初期値 200、日本時間の日付で数えます）

## いまの制限

- オフラインでは画面は開きますが、カルテのデータは表示されません。
- プッシュ通知（「そろそろ来店」のお知らせなど）は、まだ入れていません。
- サーバー 1 台・SQLite 前提です。台数を増やすときは `src/lib/db.ts` と `src/lib/docs.ts` を Postgres 向けに差し替え、時計（`SCHEDULER`）は1台だけで動かします。
- 利用規約・プライバシーポリシーは入っていません。お店に有料で提供する前に用意してください。
