#!/usr/bin/env python3
"""用匿名搜索找出投稿清单里遗漏的视频，并合并进清单。

适用场景：空间投稿列表接口被风控（412）拉不到时，改走搜索接口。
搜索按发布时间倒序，按作者名过滤，只收不在清单里、且发布日期在窗口内的视频。

    python -I -X utf8 scripts/find_missing_by_search.py
    python -I -X utf8 scripts/find_missing_by_search.py --keywords 琛哥 海斗 --sleep 5

退出码：0 = 跑完；2 = 中途被风控或出错（已找到的部分照常合并，重跑可继续）。
搜索有覆盖率上限：标题里不含关键词的视频搜不到，所以它是补漏手段，不替代空间列表接口。
"""
from __future__ import annotations

import argparse
import http.cookiejar
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime
from pathlib import Path

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")


def log(msg: str) -> None:
    print(msg, flush=True)


def new_session() -> tuple[http.cookiejar.CookieJar, urllib.request.OpenerDirector]:
    cj = http.cookiejar.CookieJar()
    op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))
    spi = json.loads(op.open(urllib.request.Request(
        "https://api.bilibili.com/x/frontend/finger/spi", headers={"User-Agent": UA}), timeout=15).read())["data"]
    for name, value in (("buvid3", spi["b_3"]), ("buvid4", spi["b_4"]), ("b_nut", str(int(time.time())))):
        cj.set_cookie(http.cookiejar.Cookie(0, name, value, None, False, ".bilibili.com", True, False, "/",
                                            True, True, int(time.time()) + 86400, False, None, None, {}))
    return cj, op


def search(op, keyword: str, page: int) -> dict:
    q = urllib.parse.urlencode({"search_type": "video", "keyword": keyword, "order": "pubdate",
                                "page": page, "page_size": 42})
    req = urllib.request.Request("https://api.bilibili.com/x/web-interface/search/type?" + q,
                                 headers={"User-Agent": UA, "Referer": "https://search.bilibili.com/",
                                          "Origin": "https://search.bilibili.com"})
    try:
        return json.loads(op.open(req, timeout=15).read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        return {"code": e.code, "message": e.read()[:100].decode("utf-8", "replace")}


def main() -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--mid", default="3546677692598404")
    ap.add_argument("--author", default="琛哥诺手", help="按作者名过滤")
    ap.add_argument("--keywords", nargs="+", default=["琛哥", "海斗", "琛哥诺手"])
    ap.add_argument("--since", default="20251220", help="窗口起点 YYYYMMDD；早于它的结果不再翻页")
    ap.add_argument("--sleep", type=float, default=4.0, help="每次搜索请求之间的休眠秒数")
    ap.add_argument("--max-pages", type=int, default=30, help="每个关键词最多翻多少页")
    ap.add_argument("--list", default="data/up_videos.jsonl")
    ap.add_argument("--dry-run", action="store_true", help="只报告，不写清单")
    args = ap.parse_args()

    lst = Path(args.list)
    rows = [json.loads(l) for l in lst.read_text(encoding="utf-8").splitlines() if l.strip()]
    known = {r["bvid"] for r in rows}
    since_ts = time.mktime(datetime.strptime(args.since, "%Y%m%d").timetuple())
    cj, op = new_session()
    found: dict[str, dict] = {}
    stopped = False
    for kw in args.keywords:
        for page in range(1, args.max_pages + 1):
            d = search(op, kw, page)
            if d.get("code") != 0:
                log(f"关键词「{kw}」第 {page} 页：接口返回 code={d.get('code')} {str(d.get('message'))[:50]}，停止该关键词")
                stopped = True
                break
            res = (d.get("data") or {}).get("result") or []
            if not res:
                break
            mine = [r for r in res if r.get("author") == args.author]
            new = [r for r in mine if r.get("bvid") not in known and r.get("bvid") not in found]
            for r in new:
                found[r["bvid"]] = {"bvid": r["bvid"], "pubdate": r.get("pubdate"),
                                    "title": re.sub(r"<[^>]+>", "", r.get("title") or ""),
                                    "url": f"https://www.bilibili.com/video/{r['bvid']}", "found_by": kw}
            log(f"关键词「{kw}」第 {page} 页：{len(res)} 条结果，本作者 {len(mine)} 条，新发现 {len(new)} 条")
            oldest = min(int(r.get("pubdate") or 0) for r in res)
            if oldest < since_ts:
                break
            time.sleep(args.sleep)
        log(f"关键词「{kw}」结束，累计新发现 {len(found)} 条")
        time.sleep(args.sleep)

    new_rows = sorted(found.values(), key=lambda r: -(int(r.get("pubdate") or 0)))
    log(f"共发现不在清单里的视频 {len(new_rows)} 条：")
    for r in new_rows:
        log(f"  {datetime.fromtimestamp(int(r.get('pubdate') or 0)):%Y-%m-%d}  {r['bvid']}  {r['title'][:44]}")
    if args.dry_run or not new_rows:
        return 2 if stopped else 0
    next_index = max((int(r.get("index") or 0) for r in rows), default=0) + 1
    for r in new_rows:
        r["index"] = next_index      # 追加在清单末尾；序号只用于分工，不代表发布时间位置
        r["source"] = "search"
        next_index += 1
        rows.append(r)
    lst.write_text("\n".join(json.dumps(r, ensure_ascii=False) for r in rows) + "\n", encoding="utf-8")
    log(f"已合并进 {lst}，清单现有 {len(rows)} 条")
    return 2 if stopped else 0


if __name__ == "__main__":
    sys.exit(main())
