// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: green; icon-glyph: futbol;

// J1ウィジェット用ローダー（iPhone側に置くのはこのファイルだけ）
// 本体コード j1_main.js は GitHub にあり、実行のたびに最新版を取得して動かす。
// 取得に失敗したときは、前回保存したキャッシュで動かす。
// → UI・データとも GitHub 側のファイル更新だけで反映される。

const CODE_URL = "https://raw.githubusercontent.com/denikuro777-ship-it/j1-widget-data/main/j1_main.js";
const CODE_MARKER = "fetchJ1Data"; // 本体コードに必ず含まれる目印（別ファイルの誤配防止）
const CACHE_NAME = "j1_main_cached.js";

const fm = FileManager.local();
const cachePath = fm.joinPath(fm.documentsDirectory(), CACHE_NAME);

async function fetchLatestCode() {
  const req = new Request(CODE_URL + "?t=" + Date.now());
  req.timeoutInterval = 10;
  req.headers = {
    "Cache-Control": "no-cache"
  };
  const text = await req.loadString();
  const status = req.response && req.response.statusCode ? req.response.statusCode : 200;
  if (status < 400 && text && text.includes(CODE_MARKER)) {
    fm.writeString(cachePath, text);
    return text;
  }
  return null;
}

async function loadMainCode() {
  try {
    const fresh = await fetchLatestCode();
    if (fresh) return fresh;
  } catch (e) {
    // 通信失敗時はキャッシュにフォールバックする
  }
  if (fm.fileExists(cachePath)) {
    return fm.readString(cachePath);
  }
  return null;
}

const mainCode = await loadMainCode();

if (mainCode) {
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  await new AsyncFunction(mainCode)();
} else {
  const w = new ListWidget();
  w.url = "scriptable:///run?scriptName=j1_widget";
  const t = w.addText("J1ウィジェット：コードを取得できませんでした。Wi-Fi接続後にScriptableで開き直してください。");
  t.font = Font.systemFont(11);
  if (config.runsInWidget) {
    Script.setWidget(w);
  } else {
    await w.presentLarge();
    App.close();
  }
  Script.complete();
}
