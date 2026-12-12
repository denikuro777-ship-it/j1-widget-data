# j1-widget-data

iPhone の Scriptable 用 J1 リーグウィジェット向けに、Jリーグ公式データサイト（`https://data.j-league.or.jp/`）から順位表・得点ランキング・応援クラブ（サンフレッチェ広島／東京ヴェルディ）の次戦情報を取得・整形し、`j1.json` として配信するリポジトリです。

## 仕組み

- GitHub Actions（[`.github/workflows/update-j1.yml`](.github/workflows/update-j1.yml)）が 1日2回（**04:30 JST** / **21:00 JST**）と手動実行（`workflow_dispatch`）で `tools/fetch_j1.py` を実行します。
- `tools/fetch_j1.py` は Python 3 標準ライブラリのみで動作し、`j1.json` を生成します。
- 取得または解析に失敗した場合は既存の `j1.json` を上書きせず終了コード `1` で異常終了するため、破損・部分欠損した JSON が公開されることはありません。
- iPhone 側の Scriptable ウィジェットは `https://raw.githubusercontent.com/denikuro777-ship-it/j1-widget-data/main/j1.json` を 1回取得するだけで描画を完結させます。

## ファイル構成

```text
.
├── .github/
│   └── workflows/
│       └── update-j1.yml   # 定期実行・自動コミット用ワークフロー
├── tools/
│   └── fetch_j1.py         # Jリーグ公式データ取得・JSON生成スクリプト（標準ライブラリのみ）
├── j1.json                 # ウィジェット配信用の整形済みデータ
└── README.md
```

## ローカル実行

追加パッケージのインストール（`pip install`）は不要です。リポジトリ直下で次を実行すると `j1.json` が更新されます。

```bash
python3 tools/fetch_j1.py
```

出力先を変更したい場合は引数で指定できます。

```bash
python3 tools/fetch_j1.py /path/to/output.json
# または
python3 tools/fetch_j1.py -o /path/to/output.json
```

## `j1.json` スキーマ

```json
{
  "generatedAt": "2026-11-28T05:00:00+09:00",
  "season": { "yearId": 2026, "competitionId": 725 },
  "standings": [
    { "rank": 1, "teamId": 22, "slug": "ftokyo", "name": "FC東京", "pts": 37, "gd": 28, "fav": null }
  ],
  "scorers": [
    { "rank": 1, "name": "レオ・セアラ", "club": "鹿島アントラーズ", "clubSlug": "kashima", "fav": null, "goals": 13 }
  ],
  "favorites": [
    {
      "teamId": 10,
      "slug": "hiroshima",
      "name": "サンフレッチェ広島",
      "rank": 2,
      "pts": 32,
      "next": {
        "date": "2026-11-28",
        "weekday": "土",
        "time": "16:00",
        "opponent": "柏レイソル",
        "venue": "A"
      }
    }
  ]
}
```

- `standings`: J1 全20クラブ（`fav` は `"hiroshima"` | `"tokyov"` | `null`）
- `scorers`: Jリーグ公式データサイト（`SFRT09/search`、`number=20`）から取得した得点ランキング上位20名（境界順位の同率選手も優先して含む・上限50名、`clubSlug` は公式クラブスラッグ、`fav` は `"hiroshima"` | `"tokyov"` | `null`）
- `favorites`: 応援クラブ（広島・東京V）の2件。前節結果（`last`）・次戦（`next`）が無い場合は `null`、キックオフ時刻未定の場合 `next.time` は `null`

## ウィジェットサイズ別表示（`config.widgetFamily` 対応）

`j1_main.js` は配置したウィジェットサイズと端末画面サイズ（`Device.screenSize()`）からフォント・行高・余白ベースで利用可能高さを算出し、得点ランキングの表示行数をレイアウトが崩れない最大行数まで自動調整します（同率順位で切れる場合は同率全員の収容・応援クラブ所属選手の優先表示に配慮）。

- **Large**: 左に J1 全20クラブ順位表、右上に応援クラブ2カード（順位・勝点・前節結果・次戦）、右下に得点ランキング（端末に応じて約 7〜12 名）
- **Medium**: 2カラム得点ランキング専用表示（クラブ略称付き、端末に応じて約 16〜20 名）
- **Small**: 1カラム得点ランキング専用表示（端末に応じて約 8〜11 名）
- **ExtraLarge（iPad）**: 3カラム表示（順位表＋応援クラブ2カード＋得点ランキング約 22 名）
- 応援クラブ（サンフレッチェ広島・東京ヴェルディ）所属選手はクラブカラーの背景・枠線・`★` で強調表示します。

## 保守

Jリーグ公式データサイトの HTML 構造変更などで解析が壊れた場合は、このリポジトリの `tools/fetch_j1.py` を修正して `main` ブランチへ push し、GitHub Actions の `Update J1 Data` ワークフローを手動実行してください。`j1.json` のスキーマを維持する限り、iPhone 側の Scriptable スクリプトを変更する必要はありません。

## ウィジェットの配信方式（ローダー方式）

iPhone側の Scriptable に置くのは `loader.js` だけ（ファイル名は `j1_widget.js` として保存）。
ローダーは実行のたびにこのリポジトリの `j1_main.js`（本体コード）を取得して実行し、失敗時は端末内のキャッシュで動く。
本体コードはデータ `j1.json` だけを読む。

- UIの変更 → `j1_main.js` を更新して push するだけ（iPhone側の作業なし）
- データの変更 → `j1.json` の自動更新（Actions）に任せる／手動で直してもよい
- カレンダーウィジェット（gcal-ios-widget）と同じ方式
