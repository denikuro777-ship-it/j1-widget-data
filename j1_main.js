// J1リーグ ホーム画面ウィジェット（Scriptable 大サイズ用・サーバー配信方式）
// 左: J1全20クラブ順位表（公式正式名称表示・広島/東京Vをハイライト・完了節表示）
// 右: サンフレッチェ広島・東京ヴェルディの順位/勝点・前節の結果・次の試合
//
// データソース: GitHub Actions で定期生成された整形済み JSON（1リクエストのみ）
// - HTML解析や公式サイトへの直接アクセスは一切行わない
// - 背景: DrawContext によるサッカーピッチ芝（刈り込み縦縞＋ピッチライン）
// - 更新目安: 次の05:00または21:30 JST（ListWidget.refreshAfterDate）

// ===== 設定 =====
const DATA_URL = "https://raw.githubusercontent.com/denikuro777-ship-it/j1-widget-data/main/j1.json";
const CACHE_FILENAME = "j1_widget_cache_v3.json";
const REQUEST_TIMEOUT_SEC = 20;

// 応援クラブの配色（芝背景上で判別しやすい高コントラスト配色）
const FAV_STYLES = {
  hiroshima: {
    accent: "#d8c2ff",
    highlight: "#6836d9",
    hlAlpha: 0.80,
    border: "#c8adff",
    borderAlpha: 0.90
  },
  tokyov: {
    accent: "#67f5a8",
    highlight: "#007a4b",
    hlAlpha: 0.86,
    border: "#6effb0",
    borderAlpha: 0.95
  }
};
const DEFAULT_FAV_STYLE = {
  accent: "#ffffff",
  highlight: "#1f5e3b",
  hlAlpha: 0.80,
  border: "#ffffff",
  borderAlpha: 0.80
};

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

// ===== カラー定義（芝背景上で白文字がくっきり読める高コントラスト配色） =====
const COLORS = {
  bgFallback: new Color("#164626"),
  grassDark: new Color("#144223"),
  grassLight: new Color("#1e5b32"),
  pitchLine: new Color("#ffffff", 0.13),
  pitchSpot: new Color("#ffffff", 0.18),
  text: new Color("#ffffff"),
  sub: new Color("#d5ecdd"),
  favSub: new Color("#f0f9f3"),
  warn: new Color("#fde047"),
  win: new Color("#86efac"),
  draw: new Color("#fde047"),
  loss: new Color("#fda4af"),
  acl: new Color("#8ad8ff"),
  rel: new Color("#fda4af"),
  card: new Color("#061a0d", 0.56),
  cardBorder: new Color("#ffffff", 0.18)
};

// ===== ピッチ背景画像生成（DrawContext） =====
function createPitchBackground() {
  try {
    const W = 360;
    const H = 380;
    const dc = new DrawContext();
    dc.size = new Size(W, H);
    dc.opaque = true;
    dc.respectScreenScale = true;

    // 芝の刈り込み縦縞（奇数本で左右対称に配置）
    const stripeCount = 9;
    const stripeW = W / stripeCount;
    for (let i = 0; i < stripeCount; i++) {
      dc.setFillColor(i % 2 === 0 ? COLORS.grassDark : COLORS.grassLight);
      const x = Math.floor(i * stripeW);
      const nextX = i === stripeCount - 1 ? W : Math.floor((i + 1) * stripeW);
      dc.fillRect(new Rect(x, 0, nextX - x, H));
    }

    // 控えめなピッチの白線（文字の可読性を妨げない低不透明度）
    dc.setStrokeColor(COLORS.pitchLine);
    dc.setLineWidth(1.2);

    // タッチライン / ゴールライン
    const m = 7;
    dc.strokeRect(new Rect(m, m, W - m * 2, H - m * 2));

    // ハーフウェーライン
    const halfPath = new Path();
    halfPath.move(new Point(m, H / 2));
    halfPath.addLine(new Point(W - m, H / 2));
    dc.addPath(halfPath);
    dc.strokePath();

    // センターサークル & センタースポット
    const r = 46;
    dc.strokeEllipse(new Rect(W / 2 - r, H / 2 - r, r * 2, r * 2));
    dc.setFillColor(COLORS.pitchSpot);
    dc.fillEllipse(new Rect(W / 2 - 2.5, H / 2 - 2.5, 5, 5));

    // 上下のペナルティエリア（控えめな輪郭）
    const boxW = 136;
    const boxH = 38;
    dc.strokeRect(new Rect((W - boxW) / 2, m, boxW, boxH));
    dc.strokeRect(new Rect((W - boxW) / 2, H - m - boxH, boxW, boxH));

    return dc.getImage();
  } catch (e) {
    return null;
  }
}

function applyPitchBackground(widget) {
  const img = createPitchBackground();
  if (img) {
    widget.backgroundImage = img;
  } else {
    widget.backgroundColor = COLORS.bgFallback;
  }
}

// ===== 日時フォーマット =====
function pad2(n) {
  return String(n).padStart(2, "0");
}

function formatDateMD(d) {
  return `${d.getMonth() + 1}/${d.getDate()}(${WEEKDAYS[d.getDay()]})`;
}

function formatTimeHM(d) {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function formatUpdatedStamp(isoStr) {
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return "";
  return `${formatDateMD(d)} ${formatTimeHM(d)}`;
}

function formatMatchDate(dateStr, weekday) {
  const m = String(dateStr || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return String(dateStr || "");
  const month = parseInt(m[2], 10);
  const day = parseInt(m[3], 10);
  return weekday ? `${month}/${day}(${weekday})` : `${month}/${day}`;
}

function nextRefreshDate(now) {
  const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
  const nowMs = now.getTime();
  const jst = new Date(nowMs + JST_OFFSET_MS);
  const y = jst.getUTCFullYear();
  const m = jst.getUTCMonth();
  const d = jst.getUTCDate();
  const candidates = [
    Date.UTC(y, m, d, 5, 0, 0, 0) - JST_OFFSET_MS,
    Date.UTC(y, m, d, 21, 30, 0, 0) - JST_OFFSET_MS,
    Date.UTC(y, m, d + 1, 5, 0, 0, 0) - JST_OFFSET_MS
  ];
  for (const ts of candidates) {
    if (ts > nowMs) return new Date(ts);
  }
  return new Date(candidates[2]);
}

// ===== JSON 検証・取得 =====
function isValidPayload(data) {
  return Boolean(
    data &&
    typeof data === "object" &&
    typeof data.generatedAt === "string" &&
    Array.isArray(data.standings) &&
    data.standings.length > 0 &&
    Array.isArray(data.favorites)
  );
}

async function fetchJ1Data() {
  const req = new Request(DATA_URL + "?t=" + Date.now());
  req.timeoutInterval = REQUEST_TIMEOUT_SEC;
  req.headers = {
    "Accept": "application/json",
    "User-Agent": "Scriptable-J1Widget/3.0",
    "Cache-Control": "no-cache"
  };
  const json = await req.loadJSON();
  const status = req.response && req.response.statusCode ? req.response.statusCode : 200;
  if (status >= 400 || !isValidPayload(json)) {
    throw new Error(`HTTP ${status}: invalid J1 data`);
  }
  return json;
}

// ===== ローカルキャッシュ =====
const fm = FileManager.local();
const cachePath = fm.joinPath(fm.documentsDirectory(), CACHE_FILENAME);

function loadCache() {
  try {
    if (!fm.fileExists(cachePath)) return null;
    const raw = fm.readString(cachePath);
    const parsed = JSON.parse(raw);
    if (isValidPayload(parsed)) {
      return parsed;
    }
  } catch (e) {}
  return null;
}

function saveCache(data) {
  try {
    fm.writeString(cachePath, JSON.stringify(data));
  } catch (e) {}
}

// ===== UI ヘルパー（Scriptable公式APIのみ使用） =====
function addText(stack, str, size, color, weight) {
  const t = stack.addText(str);
  if (weight === "bold") {
    t.font = Font.boldSystemFont(size);
  } else if (weight === "semibold") {
    t.font = Font.semiboldSystemFont(size);
  } else {
    t.font = Font.systemFont(size);
  }
  t.textColor = color;
  t.lineLimit = 1;
  return t;
}

// 固定幅セルの右揃え
// 注意: Scriptable の box.addSpacer()（SwiftUI Spacer()）は最小幅約8ptを消費するため、
// width は「8pt + 想定最大テキスト幅 + 余裕」で設計し、minimumScaleFactor も設定する。
function addRightCell(parent, str, width, size, color, weight, minScale) {
  const box = parent.addStack();
  box.layoutHorizontally();
  box.size = new Size(width, 0);
  box.addSpacer();
  const t = addText(box, str, size, color, weight);
  t.rightAlignText();
  t.minimumScaleFactor = minScale || 0.72;
  return t;
}

function getRunScriptUrl() {
  try {
    if (typeof Script !== "undefined" && typeof Script.name === "function") {
      const name = Script.name();
      if (name) {
        return "scriptable:///run?scriptName=" + encodeURIComponent(name) + "&action=refresh";
      }
    }
  } catch (e) {}
  return "scriptable:///";
}

function getResultVisual(last) {
  let res = last && typeof last.result === "string" ? last.result.toUpperCase() : "";
  if (!res && last && Number.isFinite(last.scoreFor) && Number.isFinite(last.scoreAgainst)) {
    res = last.scoreFor > last.scoreAgainst ? "W" : (last.scoreFor < last.scoreAgainst ? "L" : "D");
  }
  if (res === "W") return { mark: "○", color: COLORS.win };
  if (res === "D") return { mark: "△", color: COLORS.draw };
  if (res === "L") return { mark: "●", color: COLORS.loss };
  return { mark: "・", color: COLORS.text };
}

function formatLastMatchSummary(last) {
  const { mark } = getResultVisual(last);
  const scorePart = (Number.isFinite(last.scoreFor) && Number.isFinite(last.scoreAgainst))
    ? `${last.scoreFor}-${last.scoreAgainst}`
    : "-";
  const oppName = last.opponent || "未定";
  const haPart = typeof last.home === "boolean" ? ` (${last.home ? "H" : "A"})` : "";
  return `${mark} ${scorePart} ${oppName}${haPart}`;
}

// ===== ウィジェット構築 =====
function buildWidget(data, stale) {
  const w = new ListWidget();
  applyPitchBackground(w);
  w.setPadding(10, 10, 10, 10);
  w.spacing = 5;

  // ヘッダー
  const header = w.addStack();
  header.layoutHorizontally();
  header.centerAlignContent();
  const titleText = addText(header, "J1 順位表", 12.5, COLORS.text, "bold");
  titleText.minimumScaleFactor = 0.85;
  if (Number.isInteger(data.completedMatchday) && data.completedMatchday > 0) {
    header.addSpacer(5);
    const mdText = addText(header, `第${data.completedMatchday}節終了時点`, 8.5, COLORS.sub, "semibold");
    mdText.minimumScaleFactor = 0.72;
  }
  header.addSpacer();

  const stamp = formatUpdatedStamp(data.generatedAt);
  let statusText;
  let statusColor;
  if (stale) {
    statusText = stamp ? `前回 ${stamp}（キャッシュ）` : "キャッシュ表示";
    statusColor = COLORS.warn;
  } else {
    statusText = stamp ? `${stamp} 更新` : "更新済";
    statusColor = COLORS.sub;
  }
  const stText = addText(header, statusText, 8.5, statusColor, "regular");
  stText.minimumScaleFactor = 0.72;
  header.addSpacer(6);
  const reloadBtn = header.addStack();
  reloadBtn.layoutHorizontally();
  reloadBtn.centerAlignContent();
  reloadBtn.setPadding(2, 4, 2, 4);
  reloadBtn.url = getRunScriptUrl();
  addText(reloadBtn, "↻", 16, COLORS.sub, "semibold");

  // 本体（左: 全20クラブ順位表 / 右: お気に入り2チームの前節結果・次の試合）
  const body = w.addStack();
  body.layoutHorizontally();
  body.spacing = 7;

  // 左カラム: 順位表
  const table = body.addStack();
  table.layoutVertically();
  table.spacing = 1;

  for (const team of data.standings) {
    const row = table.addStack();
    row.layoutHorizontally();
    row.centerAlignContent();
    // 左端は順位セル内Spacer(約8pt)が余白を兼ねるため左パディング0、右パディング5
    row.setPadding(1, 0, 1, 5);
    row.cornerRadius = 4;

    const favStyle = (team.fav && FAV_STYLES[team.fav]) || FAV_STYLES[team.slug] || null;
    if (favStyle) {
      row.backgroundColor = new Color(favStyle.highlight, favStyle.hlAlpha);
      row.borderColor = new Color(favStyle.border, favStyle.borderAlpha);
      row.borderWidth = 1;
    }

    // 順位（最大2桁 "20": 8pt Spacer + 14pt = 22pt）
    const rkColor = team.rank <= 2
      ? COLORS.acl
      : (team.rank >= 18 ? COLORS.rel : (favStyle ? COLORS.text : COLORS.sub));
    addRightCell(row, String(team.rank), 22, 9, rkColor, "semibold", 0.75);
    row.addSpacer(3);

    // クラブ正式名称（最長11文字でも省略せず収まるよう調整）
    const nameText = addText(row, team.name || "", 9, COLORS.text, favStyle ? "semibold" : "regular");
    nameText.minimumScaleFactor = 0.60;

    // 可変スペーサーで勝点と得失点差を右端揃え
    // 勝点は固定幅ボックスで囲わず固定幅の得失点差ボックス左端に直接隣接させることで、
    // 右揃えの縦ラインを厳密に揃えつつ2桁・3桁でも絶対に「…」へ省略されない構造にする
    row.addSpacer();
    const ptsText = addText(row, String(team.pts), 9, COLORS.text, "semibold");
    ptsText.rightAlignText();
    ptsText.minimumScaleFactor = 0.80;

    // 得失点差（符号＋最大2桁 "+28" / "-15": 8pt Spacer + 20pt = 28pt、左余白が勝点との間隔を兼ねる）
    const gdStr = (team.gd > 0 ? "+" : "") + String(team.gd);
    const gdColor = favStyle ? COLORS.favSub : COLORS.sub;
    addRightCell(row, gdStr, 28, 8.5, gdColor, "regular", 0.70);
  }

  // 右カラム: お気に入り2チーム（前節の結果 + 次の試合）
  const side = body.addStack();
  side.layoutVertically();
  side.size = new Size(122, 0);
  side.spacing = 8;

  const favorites = Array.isArray(data.favorites) ? data.favorites : [];
  for (const fav of favorites) {
    const style = FAV_STYLES[fav.slug] || DEFAULT_FAV_STYLE;
    const card = side.addStack();
    card.layoutVertically();
    card.backgroundColor = COLORS.card;
    card.cornerRadius = 8;
    card.borderColor = new Color(style.border, 0.72);
    card.borderWidth = 1;
    card.setPadding(7, 6, 7, 6);
    card.spacing = 2;

    // 1行目: 応援クラブ正式名称を横幅いっぱいで表示
    const clubTitle = addText(card, fav.name || fav.slug || "", 10, new Color(style.accent), "bold");
    clubTitle.minimumScaleFactor = 0.68;

    // 2行目: 現在の順位・勝点
    if (Number.isFinite(fav.rank) && Number.isFinite(fav.pts)) {
      const statText = addText(card, `${fav.rank}位・勝点${fav.pts}`, 8, COLORS.sub, "semibold");
      statText.minimumScaleFactor = 0.80;
    }

    // 前節の結果
    card.addSpacer(4);
    const last = fav.last;
    if (last) {
      const lastDateLabel = last.date ? formatMatchDate(last.date, last.weekday) : "";
      const lastLabel = lastDateLabel ? `前節 ${lastDateLabel}` : "前節";
      const lastHeadText = addText(card, lastLabel, 7.5, COLORS.sub, "semibold");
      lastHeadText.minimumScaleFactor = 0.80;

      const { color: resColor } = getResultVisual(last);
      const lastText = addText(card, formatLastMatchSummary(last), 8.5, resColor, "semibold");
      lastText.minimumScaleFactor = 0.55;
    } else {
      addText(card, "前節", 7.5, COLORS.sub, "semibold");
      addText(card, "結果なし", 8, COLORS.sub, "regular");
    }

    // 次の試合（日時・対戦相手の正式名称＋H/A）
    card.addSpacer(4);
    addText(card, "次の試合", 7.5, COLORS.sub, "semibold");
    const nx = fav.next;
    if (nx) {
      const dateLabel = formatMatchDate(nx.date, nx.weekday);
      const timePart = nx.time ? nx.time : "時刻未定";
      const dtText = addText(card, `${dateLabel} ${timePart}`, 8.5, COLORS.text, "regular");
      dtText.minimumScaleFactor = 0.80;

      const oppName = nx.opponent || "未定";
      const venuePart = nx.venue ? ` (${nx.venue})` : "";
      const vsText = addText(card, `vs ${oppName}${venuePart}`, 8.5, COLORS.text, "semibold");
      vsText.minimumScaleFactor = 0.58;
    } else {
      addText(card, "日程未定", 8, COLORS.sub, "regular");
    }
  }

  // 次回更新目安: 次の05:00または21:30（JST）
  w.refreshAfterDate = nextRefreshDate(new Date());
  return w;
}

function buildErrorWidget(msg) {
  const w = new ListWidget();
  applyPitchBackground(w);
  w.setPadding(14, 16, 14, 16);
  const header = w.addStack();
  header.layoutHorizontally();
  header.centerAlignContent();
  addText(header, "J1 順位表", 13, COLORS.text, "bold");
  header.addSpacer();
  const reloadBtn = header.addStack();
  reloadBtn.layoutHorizontally();
  reloadBtn.centerAlignContent();
  reloadBtn.setPadding(2, 4, 2, 4);
  reloadBtn.url = getRunScriptUrl();
  addText(reloadBtn, "↻", 16, COLORS.sub, "semibold");
  w.addSpacer(8);
  const t = w.addText(msg);
  t.font = Font.systemFont(11);
  t.textColor = COLORS.sub;
  w.refreshAfterDate = nextRefreshDate(new Date());
  return w;
}

// ===== メイン処理 =====
async function main() {
  const cached = loadCache();
  let data = null;
  let stale = false;

  try {
    data = await fetchJ1Data();
    saveCache(data);
  } catch (e) {
    if (cached) {
      data = cached;
      stale = true;
    }
  }

  let widget;
  try {
    widget = data
      ? buildWidget(data, stale)
      : buildErrorWidget("データを取得できませんでした。\n通信環境を確認して再試行してください。");
  } catch (e) {
    widget = buildErrorWidget("表示エラー: " + (e && e.message ? e.message : String(e)));
  }

  Script.setWidget(widget);
  const isRefreshAction = (typeof args !== "undefined" && args.queryParameters && args.queryParameters.action === "refresh");
  if (!config.runsInWidget) {
    if (!isRefreshAction) {
      await widget.presentLarge();
    }
    if (typeof App !== "undefined" && App.close) {
      App.close();
    }
  }
  Script.complete();
}

await main();
