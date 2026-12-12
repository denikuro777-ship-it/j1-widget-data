#!/usr/bin/env python3
"""Fetch J1 League standings, top scorers, completed matchday, and favorite clubs'
last/next matches from the official J.League Data Site and write normalized JSON to j1.json.

Standard library only (no pip dependencies).
"""

from __future__ import annotations

import argparse
import html as html_lib
import json
import os
import re
import sys
import tempfile
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

JLEAGUE_BASE = "https://data.j-league.or.jp"
REQUEST_TIMEOUT_SEC = 20
SCORER_LIMIT = 20
SCORER_MAX_WITH_TIES = 50
USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) j1-widget-data/1.0"

JST = timezone(timedelta(hours=9))
# Python date.weekday(): Monday=0 .. Sunday=6
WEEKDAYS_MON0 = ("月", "火", "水", "木", "金", "土", "日")

# 応援クラブ（Jリーグ公式の恒久クラブID・公式URLスラッグ）
FAV_CLUBS: tuple[dict[str, Any], ...] = (
    {"teamId": 10, "slug": "hiroshima"},
    {"teamId": 4, "slug": "tokyov"},
)
FAV_BY_ID: dict[int, str] = {c["teamId"]: c["slug"] for c in FAV_CLUBS}
FAV_SLUGS: set[str] = {c["slug"] for c in FAV_CLUBS}


# ===== HTTP ユーティリティ =====
def fetch_text(url: str, extra_headers: dict[str, str] | None = None) -> str:
    headers = {"User-Agent": USER_AGENT}
    if extra_headers:
        headers.update(extra_headers)
    req = Request(url, headers=headers)
    try:
        with urlopen(req, timeout=REQUEST_TIMEOUT_SEC) as resp:
            status = getattr(resp, "status", 200) or 200
            raw = resp.read()
            charset = resp.headers.get_content_charset() or "utf-8"
    except HTTPError as e:
        raise RuntimeError(f"HTTP {e.code}: {url}") from e
    except URLError as e:
        raise RuntimeError(f"Network error ({e.reason}): {url}") from e

    if status >= 400 or not raw:
        raise RuntimeError(f"HTTP {status}: {url}")
    return raw.decode(charset, errors="replace")


def fetch_json(url: str) -> Any:
    text = fetch_text(url, extra_headers={"X-Requested-With": "XMLHttpRequest"})
    try:
        data = json.loads(text)
    except json.JSONDecodeError as e:
        raise RuntimeError(f"Invalid JSON from {url}: {e}") from e
    if data is None:
        raise RuntimeError(f"Empty JSON from {url}")
    return data


# ===== 文字列・HTML ユーティリティ =====
def decode_html(text: str) -> str:
    # &nbsp; は空白として扱う（j1_widget_phone_v3.js の decodeHtml と同一挙動）
    s = re.sub(r"&nbsp;", " ", text or "", flags=re.IGNORECASE)
    return html_lib.unescape(s).replace("\xa0", " ")


def strip_tags(raw_html: str) -> str:
    without_tags = re.sub(r"<[^>]+>", "", raw_html or "")
    return re.sub(r"\s+", " ", decode_html(without_tags)).strip()


def to_half_width_ascii(text: str) -> str:
    """全角英数字・記号（U+FF01〜U+FF5E）を半角化する。"""
    return re.sub(
        r"[\uFF01-\uFF5E]",
        lambda m: chr(ord(m.group(0)) - 0xFEE0),
        text or "",
    )


def normalize_club_name(raw_html: str) -> str:
    return to_half_width_ascii(strip_tags(raw_html)).strip()


def format_player_name(raw_html: str) -> str:
    """公式表記の選手名をウィジェット向けに整形する。
    例: "レオ セアラ" → "レオ・セアラ", "長倉 幹樹" → "長倉幹樹", "ラファエル エリアス" → "ラファエル・エリアス"
    """
    s = to_half_width_ascii(strip_tags(raw_html)).replace("\u3000", " ")
    s = re.sub(r"\s+", " ", s).strip()
    prev = ""
    while prev != s:
        prev = s
        s = re.sub(r"([ァ-ヶーヴ])\s+([ァ-ヶーヴ])", r"\1・\2", s)
        s = re.sub(r"([A-Za-z\.])\s+([ァ-ヶーヴ])", r"\1・\2", s)
    s = re.sub(r"([^A-Za-z])\s+([^A-Za-z])", r"\1\2", s)
    return s


def parse_int(text: str) -> int | None:
    """JavaScript の parseInt(str, 10) 相当で先頭の符号付き整数を抽出する。"""
    m = re.match(r"^\s*([+-]?\d+)", text or "")
    return int(m.group(1)) if m else None


def extract_club_slug(cell_html: str) -> str:
    m = re.search(r"jleague\.jp/club/([a-z0-9_-]+)/", cell_html or "", flags=re.IGNORECASE)
    return m.group(1).lower() if m else ""


def extract_first_tbody(page_html: str, table_pattern: str) -> str | None:
    tm = re.search(table_pattern, page_html or "", flags=re.IGNORECASE)
    if not tm:
        return None
    bm = re.search(r"<tbody[^>]*>([\s\S]*?)</tbody>", tm.group(0), flags=re.IGNORECASE)
    return bm.group(1) if bm else None


def extract_rows(tbody_html: str) -> list[str]:
    return re.findall(r"<tr[^>]*>([\s\S]*?)</tr>", tbody_html or "", flags=re.IGNORECASE)


def extract_cells(row_html: str) -> list[str]:
    return re.findall(r"<td[^>]*>([\s\S]*?)</td>", row_html or "", flags=re.IGNORECASE)


def get_jst_weekday(year: int, month: int, day: int) -> str:
    return WEEKDAYS_MON0[date(year, month, day).weekday()]


# ===== シーズン自動解決 =====
def get_candidate_years(now_jst: datetime) -> list[int]:
    """秋春制（2026/27〜）対応: 7月以降は当年優先、1〜6月は前年優先。"""
    y = now_jst.year
    m = now_jst.month
    return [y, y - 1] if m >= 7 else [y - 1, y]


def resolve_competition_for_year(year_id: int) -> dict[str, int] | None:
    url = f"{JLEAGUE_BASE}/SFRT09/createSubCompetitions?competition_year_id={year_id}&competition_id=1"
    data = fetch_json(url)
    sub_list = data.get("subCompetitionList") if isinstance(data, dict) else None
    if not isinstance(sub_list, list) or not sub_list:
        return None
    latest = sub_list[-1]
    if not isinstance(latest, dict) or not latest.get("selectValue"):
        return None
    comp_id = parse_int(str(latest["selectValue"]))
    if comp_id is None:
        return None
    return {"yearId": int(year_id), "competitionId": comp_id}


# ===== パーサー =====
def parse_standings_html(page_html: str) -> list[dict[str, Any]]:
    tbody = extract_first_tbody(
        page_html,
        r"<table[^>]*id=[\"']search_result[\"'][^>]*>[\s\S]*?</table>",
    )
    if tbody is None:
        return []

    entries: list[dict[str, Any]] = []
    for row_html in extract_rows(tbody):
        cells = extract_cells(row_html)
        if len(cells) < 11:
            continue

        tid_match = re.search(r"teamId=(\d+)", row_html, flags=re.IGNORECASE)
        team_id = int(tid_match.group(1)) if tid_match else None
        slug = extract_club_slug(cells[2])
        rank = parse_int(to_half_width_ascii(strip_tags(cells[1])))
        full_name = normalize_club_name(cells[2])
        pts = parse_int(to_half_width_ascii(strip_tags(cells[3])))
        gd_raw = re.sub(r"^\+", "", to_half_width_ascii(strip_tags(cells[10])))
        gd = parse_int(gd_raw)

        if rank is None or pts is None or gd is None:
            continue

        fav: str | None = None
        if team_id is not None and team_id in FAV_BY_ID:
            fav = FAV_BY_ID[team_id]
        elif slug in FAV_SLUGS:
            fav = slug

        entries.append(
            {
                "rank": rank,
                "teamId": team_id,
                "slug": slug,
                "name": full_name,
                "pts": pts,
                "gd": gd,
                "fav": fav,
            }
        )

    entries.sort(key=lambda e: e["rank"])
    return entries


def parse_scorers_html(page_html: str, full_by_slug: dict[str, str]) -> list[dict[str, Any]]:
    tbody = extract_first_tbody(
        page_html,
        r"<table[^>]*id=[\"']search_result[\"'][^>]*>[\s\S]*?</table>",
    )
    if tbody is None:
        raise RuntimeError("得点ランキングのテーブル (id=search_result) が見つかりませんでした")

    scorers: list[dict[str, Any]] = []
    for row_html in extract_rows(tbody):
        cells = extract_cells(row_html)
        if len(cells) < 4:
            continue

        rank = parse_int(to_half_width_ascii(strip_tags(cells[0])))
        name = format_player_name(cells[1])
        club_slug = extract_club_slug(cells[2])
        club_fallback = normalize_club_name(cells[2])
        club = full_by_slug.get(club_slug) or club_fallback
        goals = parse_int(to_half_width_ascii(strip_tags(cells[3])))

        if not name or goals is None:
            continue

        fav: str | None = club_slug if club_slug in FAV_SLUGS else None

        scorers.append(
            {
                "rank": rank if rank is not None else len(scorers) + 1,
                "name": name,
                "club": club,
                "clubSlug": club_slug,
                "fav": fav,
                "goals": goals,
            }
        )

    if len(scorers) <= SCORER_LIMIT:
        return scorers

    # SCORER_LIMIT 番目の選手と同率順位の選手は切らずにすべて含める
    # （シーズン序盤などで同率が極端に多い場合のみ SCORER_MAX_WITH_TIES で上限保護し、
    #  上限超過時は応援クラブ所属選手を優先して残す）
    cutoff_rank = scorers[SCORER_LIMIT - 1]["rank"]
    cutoff_goals = scorers[SCORER_LIMIT - 1]["goals"]
    end = SCORER_LIMIT
    while (
        end < len(scorers)
        and scorers[end]["rank"] == cutoff_rank
        and scorers[end]["goals"] == cutoff_goals
    ):
        end += 1

    if end <= SCORER_MAX_WITH_TIES:
        return scorers[:end]

    tie_start = SCORER_LIMIT - 1
    while (
        tie_start > 0
        and scorers[tie_start - 1]["rank"] == cutoff_rank
        and scorers[tie_start - 1]["goals"] == cutoff_goals
    ):
        tie_start -= 1
    head = scorers[:tie_start]
    tied = scorers[tie_start:end]
    remaining = max(0, SCORER_MAX_WITH_TIES - len(head))
    tied_prioritized = [s for s in tied if s["fav"]] + [s for s in tied if not s["fav"]]
    return head + tied_prioritized[:remaining]


def parse_matches_html(
    page_html: str,
    now_jst: datetime,
    full_by_slug: dict[str, str],
) -> tuple[int | None, dict[int, dict[str, Any]], dict[int, dict[str, Any]]]:
    tbody = extract_first_tbody(
        page_html,
        r"<table[^>]*class=[\"'][^\"']*search-table[^\"']*[\"'][^>]*>[\s\S]*?</table>",
    )
    if tbody is None:
        raise RuntimeError("試合日程のテーブル (class=search-table) が見つかりませんでした")

    upcoming_by_slug: dict[str, tuple[datetime, dict[str, Any]]] = {}
    last_by_slug: dict[str, tuple[tuple[datetime, int], dict[str, Any]]] = {}
    matchday_total: dict[int, int] = {}
    matchday_scored: dict[int, int] = {}
    parsed_match_rows = 0
    parsed_slug_rows = 0

    for row_html in extract_rows(tbody):
        cells = extract_cells(row_html)
        if len(cells) < 8:
            continue

        sec_text = to_half_width_ascii(strip_tags(cells[2]))
        sec_m = re.search(r"第(\d+)節", sec_text)
        matchday = int(sec_m.group(1)) if sec_m else None

        score_text = to_half_width_ascii(strip_tags(cells[6]))
        score_m = re.match(r"^(\d+)\s*-\s*(\d+)$", score_text)

        if matchday is not None:
            matchday_total[matchday] = matchday_total.get(matchday, 0) + 1
            if score_m is not None:
                matchday_scored[matchday] = matchday_scored.get(matchday, 0) + 1

        home_slug = extract_club_slug(cells[5])
        away_slug = extract_club_slug(cells[7])
        home_short = normalize_club_name(cells[5])
        away_short = normalize_club_name(cells[7])

        date_text = to_half_width_ascii(strip_tags(cells[3]))
        dm = re.match(r"^(\d{2})/(\d{2})/(\d{2})", date_text)
        if not dm:
            continue

        parsed_match_rows += 1
        if home_slug or away_slug:
            parsed_slug_rows += 1

        year = 2000 + int(dm.group(1))
        month = int(dm.group(2))
        day = int(dm.group(3))
        wd = get_jst_weekday(year, month, day)
        date_iso = f"{year:04d}-{month:02d}-{day:02d}"

        ko_text = to_half_width_ascii(strip_tags(cells[4]))
        km = re.match(r"^(\d{1,2}):(\d{2})$", ko_text)
        ko: str | None = f"{int(km.group(1)):02d}:{km.group(2)}" if km else None

        # 完了済み試合（最終スコア確定済み）→ お気に入りクラブの直近結果候補
        if score_m is not None:
            home_score = int(score_m.group(1))
            away_score = int(score_m.group(2))
            if ko is not None:
                hh, mm = (int(p) for p in ko.split(":"))
                last_sort_dt = datetime(year, month, day, hh, mm, 0, tzinfo=JST)
            else:
                last_sort_dt = datetime(year, month, day, 0, 0, 0, tzinfo=JST)
            last_sort_key = (last_sort_dt, matchday or 0)

            completed_candidates = (
                (home_slug, away_slug, away_short, True, home_score, away_score),
                (away_slug, home_slug, home_short, False, away_score, home_score),
            )
            for slug, opp_slug, opp_short, is_home, sf, sa in completed_candidates:
                if slug not in FAV_SLUGS:
                    continue
                prev = last_by_slug.get(slug)
                if prev is None or last_sort_key > prev[0]:
                    opponent = full_by_slug.get(opp_slug) or opp_short or "未定"
                    if sf > sa:
                        result = "W"
                    elif sf < sa:
                        result = "L"
                    else:
                        result = "D"
                    last_by_slug[slug] = (
                        last_sort_key,
                        {
                            "date": date_iso,
                            "weekday": wd,
                            "opponent": opponent,
                            "home": is_home,
                            "scoreFor": sf,
                            "scoreAgainst": sa,
                            "result": result,
                        },
                    )
            continue

        # 結果済み・中止・延期を除外（未実施は "vs" または空）
        score_lower = score_text.lower()
        if score_lower and score_lower != "vs":
            continue

        # JST 基準で未完了かどうか判定（キックオフ後3時間以内は当日試合として保持）
        if ko is not None:
            hh, mm = (int(p) for p in ko.split(":"))
            sort_dt = datetime(year, month, day, hh, mm, 0, tzinfo=JST)
            cutoff_dt = sort_dt + timedelta(hours=3)
        else:
            sort_dt = datetime(year, month, day, 23, 59, 59, tzinfo=JST)
            cutoff_dt = sort_dt

        if cutoff_dt < now_jst:
            continue

        candidates = (
            (home_slug, away_slug, away_short, "H"),
            (away_slug, home_slug, home_short, "A"),
        )
        for slug, opp_slug, opp_short, venue in candidates:
            if slug not in FAV_SLUGS:
                continue
            prev = upcoming_by_slug.get(slug)
            if prev is None or sort_dt < prev[0]:
                opponent = full_by_slug.get(opp_slug) or opp_short or "未定"
                upcoming_by_slug[slug] = (
                    sort_dt,
                    {
                        "date": date_iso,
                        "weekday": wd,
                        "time": ko,
                        "opponent": opponent,
                        "venue": venue,
                    },
                )

    if parsed_match_rows == 0 or parsed_slug_rows == 0:
        raise RuntimeError("試合日程の行またはクラブ識別子を解析できませんでした")
    if not matchday_total:
        raise RuntimeError("試合日程の節番号を解析できませんでした")

    completed_matchdays = [
        md
        for md, total in matchday_total.items()
        if total > 0 and matchday_scored.get(md, 0) == total
    ]
    completed_matchday: int | None = max(completed_matchdays) if completed_matchdays else None

    last_by_team_id: dict[int, dict[str, Any]] = {}
    next_by_team_id: dict[int, dict[str, Any]] = {}
    for fav in FAV_CLUBS:
        found_last = last_by_slug.get(fav["slug"])
        if found_last is not None:
            last_by_team_id[fav["teamId"]] = found_last[1]
        found_next = upcoming_by_slug.get(fav["slug"])
        if found_next is not None:
            next_by_team_id[fav["teamId"]] = found_next[1]
    return completed_matchday, last_by_team_id, next_by_team_id


# ===== データ取得・構築オーケストレーション =====
def build_j1_payload(now_jst: datetime | None = None) -> dict[str, Any]:
    now = (now_jst or datetime.now(JST)).astimezone(JST)

    # 1. シーズン解決 + SFRT01 順位表取得
    season: dict[str, int] | None = None
    standings: list[dict[str, Any]] = []
    for year_id in get_candidate_years(now):
        cand = resolve_competition_for_year(year_id)
        if cand is None:
            continue
        standings_url = (
            f"{JLEAGUE_BASE}/SFRT01/"
            f"?yearId={cand['yearId']}&competitionId={cand['competitionId']}"
            f"&competitionSectionId=0&search=search"
        )
        standings_html = fetch_text(standings_url)
        parsed = parse_standings_html(standings_html)
        if parsed:
            season = cand
            standings = parsed
            break

    if season is None or not standings:
        raise RuntimeError("順位表データ (SFRT01) を取得・解析できませんでした")

    # 2. SFRT01 から公式正式名称の索引（slug / teamId）を構築
    full_by_slug: dict[str, str] = {}
    full_by_team_id: dict[int, str] = {}
    standing_by_team_id: dict[int, dict[str, Any]] = {}
    standing_by_slug: dict[str, dict[str, Any]] = {}
    for entry in standings:
        if entry["slug"] and entry["name"]:
            full_by_slug[entry["slug"]] = entry["name"]
        if entry["teamId"] is not None and entry["name"]:
            full_by_team_id[entry["teamId"]] = entry["name"]
        if entry["teamId"] is not None:
            standing_by_team_id[entry["teamId"]] = entry
        if entry["slug"]:
            standing_by_slug[entry["slug"]] = entry

    # 3. SFRT09/search 得点ランキング上位取得（SCORER_LIMIT連動・同率順位含む。失敗時は例外送出し既存JSONを守る）
    scorers_url = (
        f"{JLEAGUE_BASE}/SFRT09/search"
        f"?competition_year_id={season['yearId']}&competition_id=1"
        f"&sub_competition_id={season['competitionId']}&section_id=0&number={SCORER_LIMIT}"
    )
    scorers_html = fetch_text(scorers_url)
    scorers = parse_scorers_html(scorers_html, full_by_slug)
    if not scorers:
        raise RuntimeError("得点ランキング (SFRT09) の解析結果が0件でした")

    # 4. SFMS01/search 全試合日程・結果取得（完了節算出 + 応援クラブの直近結果/次戦抽出）
    matches_url = (
        f"{JLEAGUE_BASE}/SFMS01/search"
        f"?competition_years={season['yearId']}&competition_frame_ids=1"
        f"&competition_ids={season['competitionId']}"
        f"&home_away_select=0&tv_relay_station_name="
    )
    matches_html = fetch_text(matches_url)
    completed_matchday, last_by_team_id, next_by_team_id = parse_matches_html(
        matches_html, now, full_by_slug
    )

    # 5. favorites 構築（広島・東京V）
    favorites: list[dict[str, Any]] = []
    for fav in FAV_CLUBS:
        team_id = fav["teamId"]
        slug = fav["slug"]
        st = standing_by_team_id.get(team_id) or standing_by_slug.get(slug)
        name = (
            (st["name"] if st and st.get("name") else None)
            or full_by_team_id.get(team_id)
            or full_by_slug.get(slug)
            or slug
        )
        favorites.append(
            {
                "teamId": team_id,
                "slug": slug,
                "name": name,
                "rank": st["rank"] if st else None,
                "pts": st["pts"] if st else None,
                "last": last_by_team_id.get(team_id),
                "next": next_by_team_id.get(team_id),
            }
        )

    return {
        "generatedAt": now.replace(microsecond=0).isoformat(),
        "season": season,
        "completedMatchday": completed_matchday,
        "standings": standings,
        "scorers": scorers,
        "favorites": favorites,
    }


def write_json_atomic(output_path: Path, payload: dict[str, Any]) -> None:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    serialized = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
    fd, tmp_name = tempfile.mkstemp(
        prefix=".j1_json_",
        suffix=".tmp",
        dir=str(output_path.parent),
    )
    tmp_path = Path(tmp_name)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as f:
            f.write(serialized)
            f.flush()
            os.fsync(f.fileno())
        os.chmod(tmp_path, 0o644)
        os.replace(tmp_path, output_path)
    except Exception:
        try:
            tmp_path.unlink(missing_ok=True)
        except OSError:
            pass
        raise


def default_output_path() -> Path:
    return Path(__file__).resolve().parent.parent / "j1.json"


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Fetch J1 League data from data.j-league.or.jp and output j1.json."
    )
    parser.add_argument(
        "output",
        nargs="?",
        default=None,
        help="Output JSON file path (default: <repo>/j1.json)",
    )
    parser.add_argument(
        "-o",
        "--output",
        dest="output_opt",
        default=None,
        help="Output JSON file path (alternative flag form)",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(sys.argv[1:] if argv is None else argv)
    raw_out = args.output_opt or args.output
    output_path = Path(raw_out).resolve() if raw_out else default_output_path()

    try:
        payload = build_j1_payload()
        write_json_atomic(output_path, payload)
    except Exception as exc:
        print(f"[ERROR] Failed to update {output_path}: {exc}", file=sys.stderr)
        print("[ERROR] Existing j1.json was not modified.", file=sys.stderr)
        return 1

    print(
        f"[OK] Wrote {output_path} "
        f"(season={payload['season']['yearId']}/{payload['season']['competitionId']}, "
        f"completedMatchday={payload['completedMatchday']}, "
        f"standings={len(payload['standings'])}, "
        f"scorers={len(payload['scorers'])}, "
        f"favorites={len(payload['favorites'])})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
