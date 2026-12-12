// J1リーグ ホーム画面ウィジェット（Scriptable 全サイズ対応・サーバー配信方式）
// - Large: 左=J1全20クラブ順位表（公式正式名称・広島/東京Vハイライト・完了節表示）
//          右=応援クラブ2カード（順位/勝点・前節結果・次戦）＋ 得点ランキング（残り高さ最大化）
// - Medium: 2カラム得点ランキング専用表示（入るだけ最大化・クラブ略称付き）
// - Small: 1カラム得点ランキング専用表示（入るだけ最大化）
// - ExtraLarge: 3カラム表示（左=全20クラブ順位表 / 中=応援クラブ2カード / 右=得点ランキング最大化）
//
// データソース: GitHub Actions で定期生成された整形済み JSON（1リクエストのみ）
// - HTML解析や公式サイトへの直接アクセスは一切行わない
// - 背景: DrawContext によるサッカーピッチ芝（刈り込み縦縞＋ピッチライン）
// - 更新目安: 次の05:00または21:30 JST（ListWidget.refreshAfterDate）

// ===== 設定 =====
const DATA_URL = "https://raw.githubusercontent.com/denikuro777-ship-it/j1-widget-data/main/j1.json";
const CACHE_FILENAME = "j1_widget_cache_v3.json";
const REQUEST_TIMEOUT_SEC = 20;

// iOS Scriptable (SF Pro + ヒラギノ角ゴシック) の1行あたり実効高さ係数
// 現行Large順位表（9pt×20行＋上下パディング2pt＋行間1pt）が標準Largeに収まる実測に安全側マージンを加えた値
const LINE_HEIGHT_RATIO = 1.35;
const SAFETY_MARGIN_PT = 4;

// 応援クラブの配色（芝背景上で判別しやすい高コントラスト配色）
const FAV_STYLES = {
  hiroshima: {
    accent: "#d8c2ff",
    highlight: "#6836d9",
    hlAlpha: 0.84,
    border: "#c8adff",
    borderAlpha: 0.92
  },
  tokyov: {
    accent: "#67f5a8",
    highlight: "#007a4b",
    hlAlpha: 0.88,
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

// 応援クラブ公式名称フォールバック（古いキャッシュJSONでも確実にハイライトするため）
const FAV_CLUB_NAMES = {
  "サンフレッチェ広島": "hiroshima",
  "東京ヴェルディ": "tokyov"
};

// Medium / ExtraLarge の得点ランキング用クラブ略称（未知クラブは公式名称にフォールバック）
const CLUB_SHORT_BY_SLUG = {
  kashima: "鹿島",
  mito: "水戸",
  urawa: "浦和",
  chiba: "千葉",
  kashiwa: "柏",
  ftokyo: "FC東京",
  tokyov: "東京V",
  machida: "町田",
  kawasakif: "川崎F",
  yokohamafm: "横浜FM",
  yokohamafc: "横浜FC",
  shonan: "湘南",
  shimizu: "清水",
  iwata: "磐田",
  nagoya: "名古屋",
  kyoto: "京都",
  gosaka: "G大阪",
  cosaka: "C大阪",
  kobe: "神戸",
  okayama: "岡山",
  hiroshima: "広島",
  fukuoka: "福岡",
  tosu: "鳥栖",
  nagasaki: "長崎",
  sapporo: "札幌",
  sendai: "仙台",
  niigata: "新潟",
  yamagata: "山形",
  kofu: "甲府",
  oita: "大分",
  tokushima: "徳島",
  iwaki: "いわき",
  omiya: "大宮",
  kumamoto: "熊本",
  akita: "秋田",
  yamaguchi: "山口",
  ehime: "愛媛",
  toyama: "富山",
  imabari: "今治"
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
  gold: new Color("#fde047"),
  win: new Color("#86efac"),
  draw: new Color("#fde047"),
  loss: new Color("#fda4af"),
  acl: new Color("#8ad8ff"),
  rel: new Color("#fda4af"),
  card: new Color("#061a0d", 0.56),
  cardBorder: new Color("#ffffff", 0.18)
};

// ===== サイズ別レイアウト定数（計算ロジックと描画ロジックで共通使用） =====
const SCORER_TIERS_COMPACT = [
  { name: "8.5pt", fontSize: 8.5, rankFontSize: 8.0, clubFontSize: 7.0, rowPadV: 0.5, rowSpacing: 1.0 },
  { name: "8.0pt", fontSize: 8.0, rankFontSize: 7.5, clubFontSize: 6.5, rowPadV: 0.5, rowSpacing: 0.5 },
  { name: "7.5pt", fontSize: 7.5, rankFontSize: 7.0, clubFontSize: 6.5, rowPadV: 0.5, rowSpacing: 0.5 }
];

const SCORER_TIERS_XL = [
  { name: "9.0pt", fontSize: 9.0, rankFontSize: 8.5, clubFontSize: 7.5, rowPadV: 1.0, rowSpacing: 1.0 },
  { name: "8.5pt", fontSize: 8.5, rankFontSize: 8.0, clubFontSize: 7.0, rowPadV: 0.5, rowSpacing: 1.0 },
  { name: "8.0pt", fontSize: 8.0, rankFontSize: 7.5, clubFontSize: 6.5, rowPadV: 0.5, rowSpacing: 0.5 }
];

// 同率順位で切れる場合のみ発動する救済ティア（可読性を保ちつつ同率全員を収める）
const SCORER_RESCUE_TIER = {
  name: "7.0pt(同率救済)",
  fontSize: 7.0,
  rankFontSize: 6.5,
  clubFontSize: 6.0,
  rowPadV: 0.25,
  rowSpacing: 0.5
};

const SCORER_RESCUE_TIER_XL = {
  name: "7.5pt(同率救済)",
  fontSize: 7.5,
  rankFontSize: 7.0,
  clubFontSize: 6.5,
  rowPadV: 0.5,
  rowSpacing: 0.5
};

const LAYOUT_CFG = {
  large: {
    padV: 8,
    padH: 10,
    widgetSpacing: 4,
    headerTitleSize: 12.5,
    headerReloadSize: 14,
    headerReloadPadV: 0,
    bodySpacing: 7,
    sideWidth: 122,
    sideSpacing: 4,
    favCard: {
      padV: 4,
      padH: 6,
      spacing: 1,
      sectionGap: 1.5,
      clubSize: 9.5,
      statSize: 7.5,
      labelSize: 7.5,
      detailSize: 8.0
    },
    scBox: {
      padV: 4,
      padLeft: 2,
      padRight: 4,
      titleSize: 8.0,
      titleGap: 1.5,
      rankWidth: 19
    }
  },
  medium: {
    padV: 7,
    padH: 8,
    widgetSpacing: 4,
    headerTitleSize: 11.5,
    headerReloadSize: 13.5,
    headerReloadPadV: 0,
    bodySpacing: 6,
    colCard: {
      padV: 3,
      padLeft: 2,
      padRight: 5,
      rankWidth: 19
    }
  },
  small: {
    padV: 6,
    padH: 7,
    widgetSpacing: 3,
    headerTitleSize: 10.0,
    headerReloadSize: 12.0,
    headerReloadPadV: 0,
    scBox: {
      padV: 3,
      padLeft: 2,
      padRight: 4,
      rankWidth: 19
    }
  },
  extraLarge: {
    padV: 8,
    padH: 10,
    widgetSpacing: 4,
    headerTitleSize: 12.5,
    headerReloadSize: 14,
    headerReloadPadV: 0,
    bodySpacing: 8,
    midWidth: 136,
    midSpacing: 8,
    favCard: {
      padV: 6,
      padH: 7,
      spacing: 2,
      sectionGap: 3,
      clubSize: 10.0,
      statSize: 8.0,
      labelSize: 7.5,
      detailSize: 8.5
    },
    scBox: {
      padV: 5,
      padLeft: 3,
      padRight: 6,
      titleSize: 9.0,
      titleGap: 2.5,
      rankWidth: 21
    }
  }
};

// ===== デバイス別ウィジェット寸法（Apple HIG 準拠） =====
function resolveWidgetFamily() {
  if (typeof config !== "undefined" && config && config.widgetFamily) {
    return config.widgetFamily;
  }
  if (typeof args !== "undefined" && args && args.queryParameters && args.queryParameters.family) {
    return String(args.queryParameters.family);
  }
  return "large";
}

function getWidgetDimensions(family) {
  let minDim = 375;
  let maxDim = 812;
  try {
    if (typeof Device !== "undefined" && typeof Device.screenSize === "function") {
      const s = Device.screenSize();
      if (s && Number.isFinite(s.width) && Number.isFinite(s.height) && s.width > 0 && s.height > 0) {
        minDim = Math.round(Math.min(s.width, s.height));
        maxDim = Math.round(Math.max(s.width, s.height));
      }
    }
  } catch (e) {}

  let dims;
  if (minDim >= 744) {
    // iPad（安全側の標準寸法）
    dims = {
      small: { width: 155, height: 155 },
      medium: { width: 329, height: 155 },
      large: { width: 329, height: 345 },
      extraLarge: { width: 686, height: 345 }
    };
  } else if (minDim >= 428) {
    // iPhone 12/13/14/15/16 Pro Max, 14/15/16 Plus (428×926, 430×932, 440×956)
    dims = {
      small: { width: 170, height: 170 },
      medium: { width: 364, height: 170 },
      large: { width: 364, height: 382 },
      extraLarge: { width: 364, height: 382 }
    };
  } else if (minDim >= 414 && maxDim >= 896) {
    // iPhone XR, 11, XS Max, 11 Pro Max (414×896)
    dims = {
      small: { width: 169, height: 169 },
      medium: { width: 360, height: 169 },
      large: { width: 360, height: 379 },
      extraLarge: { width: 360, height: 379 }
    };
  } else if (minDim >= 414) {
    // iPhone 6+/7+/8+ (414×736)
    dims = {
      small: { width: 159, height: 159 },
      medium: { width: 348, height: 159 },
      large: { width: 348, height: 357 },
      extraLarge: { width: 348, height: 357 }
    };
  } else if (minDim >= 390) {
    // iPhone 12/13/14/15/16, 12/13/14/15/16 Pro (390×844, 393×852, 402×874)
    dims = {
      small: { width: 158, height: 158 },
      medium: { width: 338, height: 158 },
      large: { width: 338, height: 354 },
      extraLarge: { width: 338, height: 354 }
    };
  } else if (minDim >= 375 && maxDim >= 812) {
    // iPhone X, XS, 11 Pro, 12/13 mini (375×812)
    dims = {
      small: { width: 155, height: 155 },
      medium: { width: 329, height: 155 },
      large: { width: 329, height: 345 },
      extraLarge: { width: 329, height: 345 }
    };
  } else if (minDim >= 375) {
    // iPhone SE (2nd/3rd), 6/7/8 (375×667)
    dims = {
      small: { width: 148, height: 148 },
      medium: { width: 321, height: 148 },
      large: { width: 321, height: 324 },
      extraLarge: { width: 321, height: 324 }
    };
  } else {
    // iPhone SE (1st) / Display Zoom 最小サイズ (320×568, 320×693)
    dims = {
      small: { width: 141, height: 141 },
      medium: { width: 292, height: 141 },
      large: { width: 292, height: 311 },
      extraLarge: { width: 292, height: 311 }
    };
  }
  return dims[family] || dims.large;
}

// ===== 行高・最大行数計算 & 同率順位配慮ロジック =====
function estimateLineHeight(fontSize) {
  return fontSize * LINE_HEIGHT_RATIO;
}

function estimateHeaderHeight(titleSize, reloadSize, reloadPadV) {
  const titleH = estimateLineHeight(titleSize);
  const reloadH = estimateLineHeight(reloadSize) + reloadPadV * 2;
  return Math.max(titleH, reloadH);
}

function calcMaxRows(availHeight, fontSize, rowPadV, rowSpacing) {
  const rowH = estimateLineHeight(fontSize) + rowPadV * 2;
  if (availHeight < rowH) return 0;
  return Math.floor((availHeight + rowSpacing) / (rowH + rowSpacing));
}

function calcRowsTotalHeight(rowCount, fontSize, rowPadV, rowSpacing) {
  if (rowCount <= 0) return 0;
  const rowH = estimateLineHeight(fontSize) + rowPadV * 2;
  return rowCount * rowH + (rowCount - 1) * rowSpacing;
}

function estimateFavCardHeight(fav, cfg) {
  const hasStat = Boolean(fav && Number.isFinite(fav.rank) && Number.isFinite(fav.pts));
  const lineSizes = [cfg.clubSize];
  if (hasStat) lineSizes.push(cfg.statSize);
  // 前節(2行) + 次戦(2行)
  lineSizes.push(cfg.labelSize, cfg.detailSize, cfg.labelSize, cfg.detailSize);

  let textH = 0;
  for (const s of lineSizes) {
    textH += estimateLineHeight(s);
  }
  // 子要素数 = テキスト行数 + セクション間スペーサー2個
  const childCount = lineSizes.length + 2;
  const spacingH = Math.max(0, childCount - 1) * cfg.spacing;
  const spacersH = cfg.sectionGap * 2;
  return cfg.padV * 2 + textH + spacersH + spacingH;
}

// 得点ランキングの表示計画を作成:
// 1. まず利用可能高さ availHeight に収まる最大行数（レイアウトが崩れないギリギリ）を算出
// 2. 同率順位の途中で切れる場合:
//    (a) 可読下限の救済ティア（rescueTier）で同率グループ全員を崩さず収められるなら全員を含める
//    (b) 同率人数が多すぎて物理的に全員入らない場合は、最大行数を維持したうえで
//        同率グループ内では応援クラブ（広島・東京V）所属選手を優先し、残りを公式順で表示しつつ
//        ヘッダーに省略件数（例: 12位他+13）を出せるようメタ情報を返す
// 3. 決定した行数が収まるティアのうち、最も視認性の高い（フォント・余白の大きい）ティアを採用
function planScorerDisplay(scorers, availHeight, columns, stdTiers, rescueTier, getFavKey) {
  const list = Array.isArray(scorers) ? scorers : [];
  const defaultTier = stdTiers[0];
  if (list.length === 0) {
    return {
      items: [],
      tier: defaultTier,
      rowsPerCol: 0,
      omittedTieRank: null,
      omittedTieCount: 0,
      rescuedTie: false,
      usedHeight: 0
    };
  }

  const stdCaps = stdTiers.map((t) => {
    const r = calcMaxRows(availHeight, t.fontSize, t.rowPadV, t.rowSpacing);
    return { tier: t, rowsPerCol: r, capacity: r * columns };
  });

  let bestStd = stdCaps[0];
  for (const c of stdCaps) {
    if (c.capacity > bestStd.capacity) bestStd = c;
  }

  if (bestStd.capacity <= 0) {
    const fbTier = rescueTier || stdTiers[stdTiers.length - 1];
    const items = list.slice(0, 1);
    return {
      items,
      tier: fbTier,
      rowsPerCol: 1,
      omittedTieRank: null,
      omittedTieCount: 0,
      rescuedTie: false,
      usedHeight: calcRowsTotalHeight(1, fbTier.fontSize, fbTier.rowPadV, fbTier.rowSpacing)
    };
  }

  const pickMostReadableTier = (neededRows, allowRescue) => {
    for (const c of stdCaps) {
      if (c.rowsPerCol >= neededRows) return c.tier;
    }
    if (allowRescue && rescueTier) {
      const r = calcMaxRows(availHeight, rescueTier.fontSize, rescueTier.rowPadV, rescueTier.rowSpacing);
      if (r >= neededRows) return rescueTier;
    }
    return stdTiers[stdTiers.length - 1];
  };

  if (list.length <= bestStd.capacity) {
    const neededRows = Math.ceil(list.length / columns);
    const tier = pickMostReadableTier(neededRows, false);
    return {
      items: list.slice(),
      tier,
      rowsPerCol: neededRows,
      omittedTieRank: null,
      omittedTieCount: 0,
      rescuedTie: false,
      usedHeight: calcRowsTotalHeight(neededRows, tier.fontSize, tier.rowPadV, tier.rowSpacing)
    };
  }

  const targetCap = bestStd.capacity;
  const lastIncluded = list[targetCap - 1];
  const firstExcluded = list[targetCap];

  // 同率順位で切れない場合
  if (!lastIncluded || !firstExcluded || lastIncluded.rank !== firstExcluded.rank) {
    const selected = list.slice(0, targetCap);
    const neededRows = Math.ceil(selected.length / columns);
    const tier = pickMostReadableTier(neededRows, false);
    return {
      items: selected,
      tier,
      rowsPerCol: neededRows,
      omittedTieRank: null,
      omittedTieCount: 0,
      rescuedTie: false,
      usedHeight: calcRowsTotalHeight(neededRows, tier.fontSize, tier.rowPadV, tier.rowSpacing)
    };
  }

  // 同率順位で切れる場合
  const tieRank = lastIncluded.rank;
  let tieStart = targetCap - 1;
  while (tieStart > 0 && list[tieStart - 1].rank === tieRank) {
    tieStart--;
  }
  let tieEnd = targetCap;
  while (tieEnd < list.length && list[tieEnd].rank === tieRank) {
    tieEnd++;
  }

  // (a) 救済ティアで同率順位グループ全員を崩さず収められるか確認
  if (rescueTier) {
    const rescueRows = calcMaxRows(availHeight, rescueTier.fontSize, rescueTier.rowPadV, rescueTier.rowSpacing);
    const rescueCap = rescueRows * columns;
    if (tieEnd <= rescueCap) {
      const selected = list.slice(0, tieEnd);
      const neededRows = Math.ceil(selected.length / columns);
      const tier = pickMostReadableTier(neededRows, true);
      return {
        items: selected,
        tier,
        rowsPerCol: neededRows,
        omittedTieRank: null,
        omittedTieCount: 0,
        rescuedTie: true,
        usedHeight: calcRowsTotalHeight(neededRows, tier.fontSize, tier.rowPadV, tier.rowSpacing)
      };
    }
  }

  // (b) 全員は物理的に入らない場合: 最大行数を維持しつつ同率内で応援クラブ選手を優先
  const head = list.slice(0, tieStart);
  const tied = list.slice(tieStart, tieEnd);
  const slots = Math.max(0, targetCap - head.length);
  const favTied = [];
  const otherTied = [];
  for (const s of tied) {
    if (getFavKey(s)) {
      favTied.push(s);
    } else {
      otherTied.push(s);
    }
  }
  const selected = head.concat(favTied.concat(otherTied).slice(0, slots));
  const neededRows = Math.ceil(selected.length / columns);
  const tier = pickMostReadableTier(neededRows, false);
  return {
    items: selected,
    tier,
    rowsPerCol: neededRows,
    omittedTieRank: tieRank,
    omittedTieCount: Math.max(0, tied.length - slots),
    rescuedTie: false,
    usedHeight: calcRowsTotalHeight(neededRows, tier.fontSize, tier.rowPadV, tier.rowSpacing)
  };
}

// ===== ピッチ背景画像生成（DrawContext・縦横比自動対応） =====
function createPitchBackground(dims) {
  try {
    const W = Math.max(140, Math.round((dims && dims.width) || 360));
    const H = Math.max(140, Math.round((dims && dims.height) || 380));
    const isLandscape = W > H * 1.35;

    const dc = new DrawContext();
    dc.size = new Size(W, H);
    dc.opaque = true;
    dc.respectScreenScale = true;

    // 芝の刈り込み縦縞（奇数本で左右対称に配置）
    const stripeCount = W >= 500 ? 13 : (W >= 280 ? 9 : 7);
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

    const m = Math.max(5, Math.round(Math.min(W, H) * 0.02));
    dc.strokeRect(new Rect(m, m, W - m * 2, H - m * 2));

    const halfPath = new Path();
    if (isLandscape) {
      // 横長ピッチ（Medium / ExtraLarge）: 中央に縦のハーフウェーライン
      halfPath.move(new Point(W / 2, m));
      halfPath.addLine(new Point(W / 2, H - m));
      dc.addPath(halfPath);
      dc.strokePath();

      const r = Math.round(Math.min(W, H) * 0.22);
      dc.strokeEllipse(new Rect(W / 2 - r, H / 2 - r, r * 2, r * 2));
      dc.setFillColor(COLORS.pitchSpot);
      dc.fillEllipse(new Rect(W / 2 - 2.2, H / 2 - 2.2, 4.4, 4.4));

      const boxW = Math.round(W * 0.11);
      const boxH = Math.round(H * 0.48);
      dc.strokeRect(new Rect(m, (H - boxH) / 2, boxW, boxH));
      dc.strokeRect(new Rect(W - m - boxW, (H - boxH) / 2, boxW, boxH));
    } else {
      // 縦長・正方形ピッチ（Large / Small）: 中央に横のハーフウェーライン
      halfPath.move(new Point(m, H / 2));
      halfPath.addLine(new Point(W - m, H / 2));
      dc.addPath(halfPath);
      dc.strokePath();

      const r = Math.round(Math.min(W, H) * 0.13);
      dc.strokeEllipse(new Rect(W / 2 - r, H / 2 - r, r * 2, r * 2));
      dc.setFillColor(COLORS.pitchSpot);
      dc.fillEllipse(new Rect(W / 2 - 2.5, H / 2 - 2.5, 5, 5));

      const boxW = Math.round(W * 0.38);
      const boxH = Math.round(H * 0.10);
      dc.strokeRect(new Rect((W - boxW) / 2, m, boxW, boxH));
      dc.strokeRect(new Rect((W - boxW) / 2, H - m - boxH, boxW, boxH));
    }

    return dc.getImage();
  } catch (e) {
    return null;
  }
}

function applyPitchBackground(widget, dims) {
  const img = createPitchBackground(dims);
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
    "User-Agent": "Scriptable-J1Widget/3.1",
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

// ===== 応援クラブ・クラブ略称ヘルパー =====
function buildClubIndex(data) {
  const favByName = Object.assign({}, FAV_CLUB_NAMES);
  const slugByName = {};

  if (Array.isArray(data.standings)) {
    for (const t of data.standings) {
      if (!t || !t.name) continue;
      if (t.slug) slugByName[t.name] = t.slug;
      const fk = (t.fav && FAV_STYLES[t.fav]) ? t.fav : (t.slug && FAV_STYLES[t.slug] ? t.slug : null);
      if (fk) favByName[t.name] = fk;
    }
  }
  if (Array.isArray(data.favorites)) {
    for (const f of data.favorites) {
      if (!f || !f.name || !f.slug) continue;
      slugByName[f.name] = f.slug;
      if (FAV_STYLES[f.slug]) favByName[f.name] = f.slug;
    }
  }
  return { favByName, slugByName };
}

function resolveScorerFavKey(scorer, clubIndex) {
  if (!scorer) return null;
  if (scorer.fav && FAV_STYLES[scorer.fav]) return scorer.fav;
  const slug = scorer.clubSlug || scorer.slug || (scorer.club && clubIndex.slugByName[scorer.club]) || "";
  if (slug && FAV_STYLES[slug]) return slug;
  if (scorer.club && clubIndex.favByName[scorer.club]) return clubIndex.favByName[scorer.club];
  return null;
}

function getShortClubName(scorer, clubIndex) {
  if (!scorer) return "";
  const slug = scorer.clubSlug || scorer.slug || (scorer.club && clubIndex.slugByName[scorer.club]) || "";
  if (slug && CLUB_SHORT_BY_SLUG[slug]) {
    return CLUB_SHORT_BY_SLUG[slug];
  }
  return scorer.club || "";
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

function addReloadButton(header, size, padV, padH) {
  const reloadBtn = header.addStack();
  reloadBtn.layoutHorizontally();
  reloadBtn.centerAlignContent();
  reloadBtn.setPadding(padV, padH, padV, padH);
  reloadBtn.url = getRunScriptUrl();
  addText(reloadBtn, "↻", size, COLORS.sub, "semibold");
  return reloadBtn;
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

// ===== 共通コンポーネント: 順位表（既存表示を維持） =====
function renderStandingsTable(parent, standings) {
  const table = parent.addStack();
  table.layoutVertically();
  table.spacing = 1;

  for (const team of standings) {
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
    row.addSpacer();
    const ptsText = addText(row, String(team.pts), 9, COLORS.text, "semibold");
    ptsText.rightAlignText();
    ptsText.minimumScaleFactor = 0.80;

    // 得失点差（符号＋最大2桁 "+28" / "-15": 8pt Spacer + 20pt = 28pt）
    const gdStr = (team.gd > 0 ? "+" : "") + String(team.gd);
    const gdColor = favStyle ? COLORS.favSub : COLORS.sub;
    addRightCell(row, gdStr, 28, 8.5, gdColor, "regular", 0.70);
  }
  return table;
}

// ===== 共通コンポーネント: お気に入りクラブカード =====
function renderFavoriteCard(parent, fav, cfg) {
  const style = FAV_STYLES[fav.slug] || DEFAULT_FAV_STYLE;
  const card = parent.addStack();
  card.layoutVertically();
  card.backgroundColor = COLORS.card;
  card.cornerRadius = 8;
  card.borderColor = new Color(style.border, 0.72);
  card.borderWidth = 1;
  card.setPadding(cfg.padV, cfg.padH, cfg.padV, cfg.padH);
  card.spacing = cfg.spacing;

  // 1行目: 応援クラブ正式名称
  const clubTitle = addText(card, fav.name || fav.slug || "", cfg.clubSize, new Color(style.accent), "bold");
  clubTitle.minimumScaleFactor = 0.68;

  // 2行目: 現在の順位・勝点
  if (Number.isFinite(fav.rank) && Number.isFinite(fav.pts)) {
    const statText = addText(card, `${fav.rank}位・勝点${fav.pts}`, cfg.statSize, COLORS.sub, "semibold");
    statText.minimumScaleFactor = 0.80;
  }

  // 前節の結果（2行構成）
  card.addSpacer(cfg.sectionGap);
  const last = fav.last;
  if (last) {
    const lastDateLabel = last.date ? formatMatchDate(last.date, last.weekday) : "";
    const lastLabel = lastDateLabel ? `前節 ${lastDateLabel}` : "前節";
    const lastHeadText = addText(card, lastLabel, cfg.labelSize, COLORS.sub, "semibold");
    lastHeadText.minimumScaleFactor = 0.75;

    const { color: resColor } = getResultVisual(last);
    const lastText = addText(card, formatLastMatchSummary(last), cfg.detailSize, resColor, "semibold");
    lastText.minimumScaleFactor = 0.55;
  } else {
    addText(card, "前節", cfg.labelSize, COLORS.sub, "semibold");
    addText(card, "結果なし", cfg.detailSize, COLORS.sub, "regular");
  }

  // 次の試合（前節と揃えた2行構成: 「次戦 日時」＋「vs 対戦相手 (H/A)」）
  card.addSpacer(cfg.sectionGap);
  const nx = fav.next;
  if (nx) {
    const dateLabel = formatMatchDate(nx.date, nx.weekday);
    const timePart = nx.time ? nx.time : "時刻未定";
    const nextHead = dateLabel ? `次戦 ${dateLabel} ${timePart}` : `次戦 ${timePart}`;
    const dtText = addText(card, nextHead, cfg.labelSize, COLORS.sub, "semibold");
    dtText.minimumScaleFactor = 0.72;

    const oppName = nx.opponent || "未定";
    const venuePart = nx.venue ? ` (${nx.venue})` : "";
    const vsText = addText(card, `vs ${oppName}${venuePart}`, cfg.detailSize, COLORS.text, "semibold");
    vsText.minimumScaleFactor = 0.56;
  } else {
    addText(card, "次戦", cfg.labelSize, COLORS.sub, "semibold");
    addText(card, "日程未定", cfg.detailSize, COLORS.sub, "regular");
  }
  return card;
}

// ===== 共通コンポーネント: 得点ランキング1行 =====
// 応援クラブ（広島・東京V）所属選手はクラブカラーの背景＋枠線＋金★＋太字で視認性を最大化
function renderScorerRow(parent, scorer, opts) {
  const { tier, rankWidth, showClub, clubIndex } = opts;
  const favKey = resolveScorerFavKey(scorer, clubIndex);
  const favStyle = favKey ? FAV_STYLES[favKey] : null;

  const row = parent.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();
  row.setPadding(tier.rowPadV, 0, tier.rowPadV, 4);
  row.cornerRadius = 3.5;

  if (favStyle) {
    row.backgroundColor = new Color(favStyle.highlight, favStyle.hlAlpha);
    row.borderColor = new Color(favStyle.border, favStyle.borderAlpha);
    row.borderWidth = 1;
  }

  // 順位セル（2桁 "20" 対応: 8pt Spacer + テキスト幅）
  const rkColor = favStyle
    ? COLORS.text
    : (scorer.rank === 1 ? COLORS.gold : COLORS.sub);
  addRightCell(
    row,
    String(scorer.rank),
    rankWidth,
    tier.rankFontSize,
    rkColor,
    favStyle || scorer.rank === 1 ? "bold" : "semibold",
    0.72
  );
  row.addSpacer(2);

  // 応援クラブ所属選手の強調バッジ（★）
  if (favStyle) {
    const star = addText(row, "★", Math.max(6.5, tier.fontSize - 0.5), COLORS.gold, "bold");
    star.minimumScaleFactor = 0.85;
    row.addSpacer(1);
  }

  // 選手名
  const nameText = addText(
    row,
    scorer.name || "",
    tier.fontSize,
    COLORS.text,
    favStyle ? "bold" : "regular"
  );
  nameText.minimumScaleFactor = showClub ? 0.62 : 0.60;

  // クラブ略称（Medium / ExtraLarge）
  if (showClub) {
    const clubShort = getShortClubName(scorer, clubIndex);
    if (clubShort) {
      row.addSpacer(3);
      const clubColor = favStyle ? new Color(favStyle.accent) : COLORS.sub;
      const clubText = addText(
        row,
        clubShort,
        tier.clubFontSize,
        clubColor,
        favStyle ? "semibold" : "regular"
      );
      clubText.minimumScaleFactor = 0.68;
    }
  }

  // 得点数（右端揃え）
  row.addSpacer();
  const goalColor = favStyle ? COLORS.text : (scorer.rank === 1 ? COLORS.gold : COLORS.text);
  const gText = addText(
    row,
    String(scorer.goals),
    tier.fontSize,
    goalColor,
    favStyle || scorer.rank === 1 ? "bold" : "semibold"
  );
  gText.rightAlignText();
  gText.minimumScaleFactor = 0.80;

  return row;
}

function renderScorerList(parent, items, opts) {
  const listStack = parent.addStack();
  listStack.layoutVertically();
  listStack.spacing = opts.tier.rowSpacing;
  for (const s of items) {
    renderScorerRow(listStack, s, opts);
  }
  return listStack;
}

// ===== 共通ヘッダー =====
function renderDashboardHeader(w, data, stale, cfg, titleStr) {
  const header = w.addStack();
  header.layoutHorizontally();
  header.centerAlignContent();

  const titleText = addText(header, titleStr, cfg.headerTitleSize, COLORS.text, "bold");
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
  header.addSpacer(5);
  addReloadButton(header, cfg.headerReloadSize, cfg.headerReloadPadV, 4);
  return header;
}

// ===== Large ウィジェット構築 =====
// 左: 全20クラブ順位表（既存維持） / 右上: 応援クラブ2カード / 右下: 得点ランキング（残り高さ最大化）
function buildLargeWidget(data, stale, dims, clubIndex) {
  const cfg = LAYOUT_CFG.large;
  const w = new ListWidget();
  applyPitchBackground(w, dims);
  w.setPadding(cfg.padV, cfg.padH, cfg.padV, cfg.padH);
  w.spacing = cfg.widgetSpacing;

  renderDashboardHeader(w, data, stale, cfg, "J1 順位表");

  const body = w.addStack();
  body.layoutHorizontally();
  body.topAlignContent();
  body.spacing = cfg.bodySpacing;

  // 左カラム: 順位表（既存構造をそのまま維持）
  renderStandingsTable(body, data.standings);

  // 右カラム: 応援クラブカード + 得点ランキング
  const side = body.addStack();
  side.layoutVertically();
  side.size = new Size(cfg.sideWidth, 0);
  side.spacing = cfg.sideSpacing;

  const favorites = Array.isArray(data.favorites) ? data.favorites : [];
  let favTotalH = 0;
  for (const fav of favorites) {
    renderFavoriteCard(side, fav, cfg.favCard);
    favTotalH += estimateFavCardHeight(fav, cfg.favCard);
  }

  // 右下「得点ランキング」カードに使える残り高さを厳密計算
  const headerH = estimateHeaderHeight(cfg.headerTitleSize, cfg.headerReloadSize, cfg.headerReloadPadV);
  const availBodyH = dims.height - cfg.padV * 2 - headerH - cfg.widgetSpacing;
  const sideGapsH = favorites.length * cfg.sideSpacing;
  const scFrameH = cfg.scBox.padV * 2 + estimateLineHeight(cfg.scBox.titleSize) + cfg.scBox.titleGap;
  const availScorerRowsH = Math.max(0, availBodyH - favTotalH - sideGapsH - scFrameH - SAFETY_MARGIN_PT);

  const scorers = Array.isArray(data.scorers) ? data.scorers : [];
  const plan = planScorerDisplay(
    scorers,
    availScorerRowsH,
    1,
    SCORER_TIERS_COMPACT,
    SCORER_RESCUE_TIER,
    (s) => resolveScorerFavKey(s, clubIndex)
  );

  // 得点ランキングカード
  const scBox = side.addStack();
  scBox.layoutVertically();
  scBox.backgroundColor = COLORS.card;
  scBox.cornerRadius = 8;
  scBox.borderColor = COLORS.cardBorder;
  scBox.borderWidth = 1;
  scBox.setPadding(cfg.scBox.padV, cfg.scBox.padLeft, cfg.scBox.padV, cfg.scBox.padRight);
  scBox.spacing = cfg.scBox.titleGap;

  const scHead = scBox.addStack();
  scHead.layoutHorizontally();
  scHead.centerAlignContent();
  scHead.setPadding(0, 4, 0, 0);
  addText(scHead, "得点ランキング", cfg.scBox.titleSize, COLORS.sub, "bold");
  scHead.addSpacer();
  if (plan.omittedTieCount > 0) {
    const tieBadge = addText(scHead, `${plan.omittedTieRank}位他+${plan.omittedTieCount}`, 6.8, COLORS.sub, "regular");
    tieBadge.minimumScaleFactor = 0.72;
  } else if (plan.items.length > 0) {
    const cntBadge = addText(scHead, `上位${plan.items.length}名`, 6.8, COLORS.sub, "regular");
    cntBadge.minimumScaleFactor = 0.75;
  }

  if (plan.items.length > 0) {
    renderScorerList(scBox, plan.items, {
      tier: plan.tier,
      rankWidth: cfg.scBox.rankWidth,
      showClub: false,
      clubIndex
    });
  } else {
    const emptyRow = scBox.addStack();
    emptyRow.setPadding(2, 4, 2, 0);
    addText(emptyRow, "データなし", 8, COLORS.sub, "regular");
  }

  w.refreshAfterDate = nextRefreshDate(new Date());
  return w;
}

// ===== Medium ウィジェット構築 =====
// 2カラム得点ランキング専用（最大16〜22名＋クラブ略称＋応援クラブ強調）
function buildMediumWidget(data, stale, dims, clubIndex) {
  const cfg = LAYOUT_CFG.medium;
  const w = new ListWidget();
  applyPitchBackground(w, dims);
  w.setPadding(cfg.padV, cfg.padH, cfg.padV, cfg.padH);
  w.spacing = cfg.widgetSpacing;

  const headerH = estimateHeaderHeight(cfg.headerTitleSize, cfg.headerReloadSize, cfg.headerReloadPadV);
  const availRowsH = Math.max(
    0,
    dims.height - cfg.padV * 2 - headerH - cfg.widgetSpacing - cfg.colCard.padV * 2 - SAFETY_MARGIN_PT
  );

  const scorers = Array.isArray(data.scorers) ? data.scorers : [];
  const plan = planScorerDisplay(
    scorers,
    availRowsH,
    2,
    SCORER_TIERS_COMPACT,
    SCORER_RESCUE_TIER,
    (s) => resolveScorerFavKey(s, clubIndex)
  );

  // ヘッダー
  const header = w.addStack();
  header.layoutHorizontally();
  header.centerAlignContent();
  const titleText = addText(header, "J1 得点ランキング", cfg.headerTitleSize, COLORS.text, "bold");
  titleText.minimumScaleFactor = 0.85;
  if (Number.isInteger(data.completedMatchday) && data.completedMatchday > 0) {
    header.addSpacer(5);
    const mdText = addText(header, `第${data.completedMatchday}節`, 8.0, COLORS.sub, "semibold");
    mdText.minimumScaleFactor = 0.78;
  }
  header.addSpacer();

  let rightMeta = "";
  let rightColor = COLORS.sub;
  if (stale) {
    rightMeta = "キャッシュ表示";
    rightColor = COLORS.warn;
  } else if (plan.omittedTieCount > 0) {
    rightMeta = `${plan.omittedTieRank}位同率 他${plan.omittedTieCount}名`;
  } else {
    const stamp = formatUpdatedStamp(data.generatedAt);
    rightMeta = stamp ? `${stamp} 更新` : `上位${plan.items.length}名`;
  }
  const metaText = addText(header, rightMeta, 7.8, rightColor, "regular");
  metaText.minimumScaleFactor = 0.70;
  header.addSpacer(4);
  addReloadButton(header, cfg.headerReloadSize, cfg.headerReloadPadV, 3);

  // 本体（2カラム: 左=1〜N番目 / 右=N+1〜2N番目）
  if (plan.items.length === 0) {
    const emptyCard = w.addStack();
    emptyCard.layoutVertically();
    emptyCard.backgroundColor = COLORS.card;
    emptyCard.cornerRadius = 8;
    emptyCard.borderColor = COLORS.cardBorder;
    emptyCard.borderWidth = 1;
    emptyCard.setPadding(8, 10, 8, 10);
    addText(emptyCard, "得点ランキングデータなし", 9, COLORS.sub, "regular");
    w.refreshAfterDate = nextRefreshDate(new Date());
    return w;
  }

  const leftItems = plan.items.slice(0, plan.rowsPerCol);
  const rightItems = plan.items.slice(plan.rowsPerCol);

  const body = w.addStack();
  body.layoutHorizontally();
  body.topAlignContent();
  body.spacing = cfg.bodySpacing;

  const colW = Math.floor((dims.width - cfg.padH * 2 - cfg.bodySpacing) / 2);
  const columnsData = rightItems.length > 0 ? [leftItems, rightItems] : [leftItems];

  for (const colItems of columnsData) {
    const colCard = body.addStack();
    colCard.layoutVertically();
    colCard.size = new Size(columnsData.length === 2 ? colW : dims.width - cfg.padH * 2, 0);
    colCard.backgroundColor = COLORS.card;
    colCard.cornerRadius = 8;
    colCard.borderColor = COLORS.cardBorder;
    colCard.borderWidth = 1;
    colCard.setPadding(cfg.colCard.padV, cfg.colCard.padLeft, cfg.colCard.padV, cfg.colCard.padRight);

    renderScorerList(colCard, colItems, {
      tier: plan.tier,
      rankWidth: cfg.colCard.rankWidth,
      showClub: true,
      clubIndex
    });
  }

  w.refreshAfterDate = nextRefreshDate(new Date());
  return w;
}

// ===== Small ウィジェット構築 =====
// 1カラム得点ランキング専用（最大9〜12名＋応援クラブ強調）
function buildSmallWidget(data, stale, dims, clubIndex) {
  const cfg = LAYOUT_CFG.small;
  const w = new ListWidget();
  applyPitchBackground(w, dims);
  w.setPadding(cfg.padV, cfg.padH, cfg.padV, cfg.padH);
  w.spacing = cfg.widgetSpacing;

  const headerH = estimateHeaderHeight(cfg.headerTitleSize, cfg.headerReloadSize, cfg.headerReloadPadV);
  const availRowsH = Math.max(
    0,
    dims.height - cfg.padV * 2 - headerH - cfg.widgetSpacing - cfg.scBox.padV * 2 - SAFETY_MARGIN_PT
  );

  const scorers = Array.isArray(data.scorers) ? data.scorers : [];
  const plan = planScorerDisplay(
    scorers,
    availRowsH,
    1,
    SCORER_TIERS_COMPACT,
    SCORER_RESCUE_TIER,
    (s) => resolveScorerFavKey(s, clubIndex)
  );

  // ヘッダー
  const header = w.addStack();
  header.layoutHorizontally();
  header.centerAlignContent();
  const titleText = addText(header, "J1 得点", cfg.headerTitleSize, COLORS.text, "bold");
  titleText.minimumScaleFactor = 0.85;
  header.addSpacer();

  if (stale) {
    const staleText = addText(header, "キャッシュ", 7.2, COLORS.warn, "semibold");
    staleText.minimumScaleFactor = 0.72;
  } else if (plan.omittedTieCount > 0) {
    const tieText = addText(header, `${plan.omittedTieRank}位+${plan.omittedTieCount}`, 7.2, COLORS.sub, "regular");
    tieText.minimumScaleFactor = 0.72;
  } else if (Number.isInteger(data.completedMatchday) && data.completedMatchday > 0) {
    const mdText = addText(header, `第${data.completedMatchday}節`, 7.2, COLORS.sub, "semibold");
    mdText.minimumScaleFactor = 0.75;
  }
  header.addSpacer(2);
  addReloadButton(header, cfg.headerReloadSize, cfg.headerReloadPadV, 2);

  // 得点リストカード
  const scBox = w.addStack();
  scBox.layoutVertically();
  scBox.backgroundColor = COLORS.card;
  scBox.cornerRadius = 8;
  scBox.borderColor = COLORS.cardBorder;
  scBox.borderWidth = 1;
  scBox.setPadding(cfg.scBox.padV, cfg.scBox.padLeft, cfg.scBox.padV, cfg.scBox.padRight);

  if (plan.items.length > 0) {
    renderScorerList(scBox, plan.items, {
      tier: plan.tier,
      rankWidth: cfg.scBox.rankWidth,
      showClub: false,
      clubIndex
    });
  } else {
    const emptyRow = scBox.addStack();
    emptyRow.setPadding(4, 4, 4, 0);
    addText(emptyRow, "データなし", 8, COLORS.sub, "regular");
  }

  w.refreshAfterDate = nextRefreshDate(new Date());
  return w;
}

// ===== ExtraLarge ウィジェット構築（iPad向け3カラム） =====
function buildExtraLargeWidget(data, stale, dims, clubIndex) {
  const cfg = LAYOUT_CFG.extraLarge;
  const w = new ListWidget();
  applyPitchBackground(w, dims);
  w.setPadding(cfg.padV, cfg.padH, cfg.padV, cfg.padH);
  w.spacing = cfg.widgetSpacing;

  renderDashboardHeader(w, data, stale, cfg, "J1 順位表・得点ランキング");

  const body = w.addStack();
  body.layoutHorizontally();
  body.topAlignContent();
  body.spacing = cfg.bodySpacing;

  // 左: 全20クラブ順位表
  renderStandingsTable(body, data.standings);

  // 中: 応援クラブ2カード
  const mid = body.addStack();
  mid.layoutVertically();
  mid.size = new Size(cfg.midWidth, 0);
  mid.spacing = cfg.midSpacing;
  const favorites = Array.isArray(data.favorites) ? data.favorites : [];
  for (const fav of favorites) {
    renderFavoriteCard(mid, fav, cfg.favCard);
  }

  // 右: フル高さの得点ランキングパネル（20名超を表示可能）
  const headerH = estimateHeaderHeight(cfg.headerTitleSize, cfg.headerReloadSize, cfg.headerReloadPadV);
  const availBodyH = dims.height - cfg.padV * 2 - headerH - cfg.widgetSpacing;
  const scFrameH = cfg.scBox.padV * 2 + estimateLineHeight(cfg.scBox.titleSize) + cfg.scBox.titleGap;
  const availScorerRowsH = Math.max(0, availBodyH - scFrameH - SAFETY_MARGIN_PT);

  const scorers = Array.isArray(data.scorers) ? data.scorers : [];
  const plan = planScorerDisplay(
    scorers,
    availScorerRowsH,
    1,
    SCORER_TIERS_XL,
    SCORER_RESCUE_TIER_XL,
    (s) => resolveScorerFavKey(s, clubIndex)
  );

  const scBox = body.addStack();
  scBox.layoutVertically();
  scBox.backgroundColor = COLORS.card;
  scBox.cornerRadius = 8;
  scBox.borderColor = COLORS.cardBorder;
  scBox.borderWidth = 1;
  scBox.setPadding(cfg.scBox.padV, cfg.scBox.padLeft, cfg.scBox.padV, cfg.scBox.padRight);
  scBox.spacing = cfg.scBox.titleGap;

  const scHead = scBox.addStack();
  scHead.layoutHorizontally();
  scHead.centerAlignContent();
  scHead.setPadding(0, 4, 0, 0);
  addText(scHead, "得点ランキング", cfg.scBox.titleSize, COLORS.sub, "bold");
  scHead.addSpacer();
  if (plan.omittedTieCount > 0) {
    addText(scHead, `${plan.omittedTieRank}位同率 他${plan.omittedTieCount}名`, 7.5, COLORS.sub, "regular");
  } else if (plan.items.length > 0) {
    addText(scHead, `上位${plan.items.length}名`, 7.5, COLORS.sub, "regular");
  }

  if (plan.items.length > 0) {
    renderScorerList(scBox, plan.items, {
      tier: plan.tier,
      rankWidth: cfg.scBox.rankWidth,
      showClub: true,
      clubIndex
    });
  } else {
    const emptyRow = scBox.addStack();
    emptyRow.setPadding(4, 4, 4, 0);
    addText(emptyRow, "データなし", 8.5, COLORS.sub, "regular");
  }

  w.refreshAfterDate = nextRefreshDate(new Date());
  return w;
}

// ===== ウィジェット構築ルーター（config.widgetFamily 分岐） =====
function buildWidget(data, stale, family) {
  const widgetFamily = family || resolveWidgetFamily();
  const dims = getWidgetDimensions(widgetFamily);
  const clubIndex = buildClubIndex(data);

  if (widgetFamily === "small") {
    return buildSmallWidget(data, stale, dims, clubIndex);
  }
  if (widgetFamily === "medium") {
    return buildMediumWidget(data, stale, dims, clubIndex);
  }
  if (widgetFamily === "extraLarge") {
    return buildExtraLargeWidget(data, stale, dims, clubIndex);
  }
  return buildLargeWidget(data, stale, dims, clubIndex);
}

function buildErrorWidget(msg, family) {
  const widgetFamily = family || resolveWidgetFamily();
  const dims = getWidgetDimensions(widgetFamily);
  const w = new ListWidget();
  applyPitchBackground(w, dims);
  w.setPadding(12, 14, 12, 14);
  const header = w.addStack();
  header.layoutHorizontally();
  header.centerAlignContent();
  addText(header, widgetFamily === "large" ? "J1 順位表" : "J1 得点", 12, COLORS.text, "bold");
  header.addSpacer();
  addReloadButton(header, 15, 2, 4);
  w.addSpacer(8);
  const t = w.addText(msg);
  t.font = Font.systemFont(10.5);
  t.textColor = COLORS.sub;
  w.refreshAfterDate = nextRefreshDate(new Date());
  return w;
}

// ===== メイン処理 =====
async function main() {
  const family = resolveWidgetFamily();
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
      ? buildWidget(data, stale, family)
      : buildErrorWidget("データを取得できませんでした。\n通信環境を確認して再試行してください。", family);
  } catch (e) {
    widget = buildErrorWidget("表示エラー: " + (e && e.message ? e.message : String(e)), family);
  }

  Script.setWidget(widget);
  const isRefreshAction = (typeof args !== "undefined" && args.queryParameters && args.queryParameters.action === "refresh");
  if (!config.runsInWidget) {
    if (!isRefreshAction) {
      if (family === "small") {
        await widget.presentSmall();
      } else if (family === "medium") {
        await widget.presentMedium();
      } else if (family === "extraLarge" && typeof widget.presentExtraLarge === "function") {
        await widget.presentExtraLarge();
      } else {
        await widget.presentLarge();
      }
    }
    if (typeof App !== "undefined" && App.close) {
      App.close();
    }
  }
  Script.complete();
}

await main();
