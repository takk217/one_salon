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

```bash
npm install
cp .env.example .env.local     # OPERATOR_EMAIL に自分のメールアドレス、AI_MOCK=1 など
npm run build
npm start                      # http://localhost:3000
```

1. `http://localhost:3000` を開き、`OPERATOR_EMAIL` のアドレスでログインします（`SMTP_URL` が空なら、コードはターミナルに出ます。`SHOW_LOGIN_CODE=1` なら画面にも出ます）。
2. 初めてのときは、運営者用（テスト用）のお店が作られます。「設定」→「運営画面」へ。
3. 運営画面の「お店を追加」で、店名とオーナーのメールアドレスを入れると、お店ができて案内メールが届きます。
4. オーナーは「設定」→「メンバーを招待」でスタッフを追加します。

`OPERATOR_EMAIL` が空のときは、以前と同じく「最初にログインした人」がオーナーになります（1店だけで使う場合）。

### スマホで試す

PWA（ホーム画面に追加・オフライン対応）は HTTPS が必要です（`localhost` だけは例外）。

```bash
cloudflared tunnel --url http://localhost:3000   # 表示された https://〜.trycloudflare.com をスマホで開く
```

> 外から開ける状態にする前に、必ず `SHOW_LOGIN_CODE=0` にしてください（1 のままだと、登録済みのメールアドレスを知っている人がログインできてしまいます）。夜のまとめと運営画面でも注意が出ます。

## 本番（AWS EC2 ＋ Docker）

サーバー1台（EC2 の t4g.micro、Ubuntu 24.04）で、アプリと HTTPS の入口（Caddy）を Docker で動かします。
サーバー・固定IP・ファイアウォール・バックアップ用の S3・予算アラートは、`deploy/aws/cloudformation.yaml` でまとめて作ります。

**費用の目安（東京リージョン）**：サーバー 約$8＋ディスク16GB 約$1.5＋固定IPv4 約$3.6 ＝ **月$13前後**。
新しいアカウントの無料プラン（クレジット$100〜200、6か月）のあいだは、クレジットから引かれます。
無料プランは6か月か、クレジットを使い切った時点で終わり、そのまま続けるには**有料プランへの切り替え**が必要です（切り替えないとアカウントが閉じられます）。予算アラートが、クレジットを引く前の金額でメールを送ります。

1. **AWS アカウントを作る**：リージョンは「アジアパシフィック（東京）」。ルートユーザーには MFA を付ける。
2. **メールの送り方を決める**（ログインのコードを送るのに必須）：最初は Gmail のアプリパスワードが手軽です（`smtps://you%40gmail.com:アプリパスワード@smtp.gmail.com:465`）。お店が増えたら Amazon SES に。
3. **まとめて作る**：CloudFormation →「スタックの作成」→ **「新しいリソースを使用（標準）」**（「リソースをインポート」ではない）→「テンプレートファイルのアップロード」で `deploy/aws/cloudformation.yaml` を選ぶ。
   スタック名は `salon-karte`、`AlertEmail` に自分のアドレス。「IAM リソースを作成することを承認します」にチェックして作成（5分ほど）。
   予算アラートの確認メールは届かないことがあります（届くのはアラートのときだけ）。
4. **できたものを確かめる**：スタックの「出力」に、固定IP（`PublicIpAddress`）とアプリのアドレス（`AppUrl`）が出ます。
   ドメインがなくても `https://13-112-5-7.sslip.io` のようなアドレスで HTTPS が使えます。自分のドメインを使うときは、A レコードを固定IPに向け、あとで `.env` の `DOMAIN` と `APP_URL` を書き換えます。
5. **サーバーに入る**：EC2 →「インスタンス」→ `salon-karte` →「接続」→「セッションマネージャー」→「接続」（SSH の鍵もポート22も使いません）。
6. **コードを置いて起動する**：
   ```bash
   sudo -i
   cd /opt && git clone https://github.com/<あなた>/<リポジトリ>.git salon && cd salon
   bash deploy/setup-server.sh      # 1回目は .env を作って止まる（DOMAIN・APP_URL・BACKUP_S3_URI は自動で入る）
   nano .env                        # OPERATOR_EMAIL, ANTHROPIC_API_KEY, SMTP_URL, MAIL_FROM
   bash deploy/setup-server.sh      # 2回目で Docker を入れて起動（初回のビルドは15〜30分かかります）
   ```
   リポジトリが非公開なら、GitHub の「Fine-grained personal access token」（このリポジトリの Contents を読むだけ）を作り、`git clone` のパスワードに使います。
   セットアップは、Docker・スワップ 2GB・見張り役（2分ごと）・S3 へのバックアップ送信（1時間ごと）まで入れます。S3 へはサーバーに付けた権限で送るので、アクセスキーは要りません。
7. `AppUrl` を開いて、`OPERATOR_EMAIL` でログイン →「設定」→「運営画面」。

メモ：
- t4g.micro は CPU を使い続けると遅くなる設定にしてあります（追加料金がかからないように）。ふだんの利用では困りませんが、ビルドは時間がかかります。
- スタックを消すとサーバーとディスク（データ）も消えます。S3 のバックアップ（60日分）は残ります。
- Lightsail で動かす場合も、手順6の `deploy/setup-server.sh` がそのまま使えます（`.env` の DOMAIN などは手で入れる。Lightsail の「ネットワーキング」で 443 を開ける）。

### 更新

```bash
cd /opt/salon && sudo bash deploy/update.sh    # git pull → 作り直し（数秒止まります。お店の少ない夜に）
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
deploy/                   本番サーバー用のスクリプトと Caddy の設定（aws/ に CloudFormation）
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
