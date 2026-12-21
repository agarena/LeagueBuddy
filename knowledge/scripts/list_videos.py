#!/usr/bin/env python3
"""拉取 UP 主投稿清单（全程匿名、全新会话、限速），并与已有清单合并。

- 不使用任何登录凭据：不传 cookies，每次都是全新匿名会话（旧会话被风控标记后会一直 412）。
- 幂等：重复运行只补充新投稿；已有条目保留。
- 清单序号是「按发布时间倒序的位置」，有新投稿时会整体后移，只用于排序和分工，不是标识；标识用 BV 号。
- 完整性如实报告：拉取过程中遇到风控（412 / 352）时退出码为 2，并打印缺失位置的区间。

用法：
    python -I -X utf8 scripts/list_videos.py --mid 3546677692598404
    python -I -X utf8 scripts/list_videos.py --mid 3546677692598404 --sleep 6     # 被风控时放慢
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
RISK = re.compile(r"\b(412|352)\b|blocked by server|rejected by server")


def log(msg: str) -> None:
    print(msg, flush=True)


def ranges(nums: list[int]) -> str:
    out: list[list[int]] = []
    for i in sorted(nums):
        if out and i == out[-1][1] + 1:
            out[-1][1] = i
        else:
            out.append([i, i])
    return "、".join(f"{a}-{b}" if a != b else str(a) for a, b in out) or "无"


def main() -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--mid", default="3546677692598404", help="UP 主的 mid（空间地址里那串数字）")
    ap.add_argument("--out", default="data/up_videos.jsonl", help="合并后的清单")
    ap.add_argument("--raw", default="data/up_videos.raw.jsonl", help="本次 yt-dlp 原始输出，留作凭证")
    ap.add_argument("--sleep", type=float, default=4.0, help="yt-dlp 每次请求之间的休眠秒数")
    args = ap.parse_args()

    url = f"https://space.bilibili.com/{args.mid}/video"
    cmd = ["yt-dlp", "--user-agent", UA, "--flat-playlist", "--sleep-requests", str(args.sleep),
           "--no-warnings", "--ignore-errors", "--no-progress", "-j", url]
    try:
        p = subprocess.run(cmd, capture_output=True, timeout=2400)
    except subprocess.TimeoutExpired:
        log("拉取超时，清单未更新")
        return 2
    out = p.stdout.decode("utf-8", "replace")
    err = p.stderr.decode("utf-8", "replace")

    fetched: dict[str, dict] = {}
    total = 0
    for line in out.splitlines():
        line = line.strip()
        if not line.startswith("{"):
            continue
        try:
            d = json.loads(line)
        except json.JSONDecodeError:
            continue
        bvid = str(d.get("id") or "")
        if not bvid.startswith("BV"):
            continue
        total = max(total, int(d.get("playlist_count") or 0))
        fetched[bvid] = {"index": int(d.get("playlist_index") or 0), "bvid": bvid,
                         "url": d.get("webpage_url") or f"https://www.bilibili.com/video/{bvid}"}

    from pathlib import Path
    raw_p, out_p = Path(args.raw), Path(args.out)
    raw_p.parent.mkdir(parents=True, exist_ok=True)
    out_p.parent.mkdir(parents=True, exist_ok=True)
    if fetched:
        raw_p.write_text(out, encoding="utf-8")

    merged: dict[str, dict] = {}
    if out_p.exists():
        for line in out_p.read_text(encoding="utf-8").splitlines():
            if line.strip():
                r = json.loads(line)
                merged[r["bvid"]] = r
    merged.update(fetched)
    rows = sorted(merged.values(), key=lambda r: (r.get("index") or 10**9))
    for i, r in enumerate(rows, 1):     # 重新编号：只保证相对顺序，序号本身不代表固定含义
        r["index"] = i
    if rows:
        out_p.write_text("\n".join(json.dumps(r, ensure_ascii=False) for r in rows) + "\n", encoding="utf-8")

    risk_hits = [l for l in err.splitlines() if RISK.search(l)]
    missing = sorted(set(range(1, total + 1)) - {r["index"] for r in fetched.values()}) if total else []
    log(f"本次拉取 {len(fetched)} 条 | 接口报告投稿总数 {total or '未知'} | 合并后清单共 {len(rows)} 条")
    if total and len(fetched) < total:
        log(f"本次未拉到的位置 {len(missing)} 个：{ranges(missing)}")
    if not fetched:
        log("没有拉到任何条目。" + ("遇到风控，稍后用全新会话重试并放慢 --sleep。" if risk_hits else "检查网络或 yt-dlp 版本。"))
        return 2
    if risk_hits:
        log(f"拉取过程中遇到风控 {len(risk_hits)} 次，清单可能不完整；稍后重跑本命令即可补齐（幂等）。")
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
