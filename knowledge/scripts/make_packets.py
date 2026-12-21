#!/usr/bin/env python3
"""把已转写视频打包成解析输入（标题 + 带序号和时间的转写句子），只打包尚未解析的。

用法：
    python -I -X utf8 scripts/make_packets.py --media media --parsed parsed --out parse_packets [--pick 5:0] [--limit 40]
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path


def main() -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    ap = argparse.ArgumentParser()
    ap.add_argument("--media", default="media")
    ap.add_argument("--parsed", default="parsed")
    ap.add_argument("--out", default="parse_packets")
    ap.add_argument("--list", default="data/up_videos.jsonl")
    ap.add_argument("--pick", default="1:0", help="清单序号模 N 余 K")
    ap.add_argument("--limit", type=int, default=0)
    args = ap.parse_args()
    media, parsed, out = Path(args.media), Path(args.parsed), Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    n, k = (int(x) for x in args.pick.split(":"))
    order = [json.loads(l)["bvid"] for l in Path(args.list).read_text(encoding="utf-8").splitlines() if l.strip()]
    made = []
    for i, bvid in enumerate(order):
        if i % n != k:
            continue
        d = media / bvid
        tp, ip, pp = d / "transcript.json", d / "info.json", parsed / f"{bvid}.json"
        if not (tp.exists() and ip.exists()) or pp.exists():
            continue
        try:
            tr = json.loads(tp.read_text(encoding="utf-8"))
            info = json.loads(ip.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            continue
        segs = tr.get("segments") or []
        if not segs:
            continue
        lines = [f"# {bvid}", f"标题：{info.get('title', '')}",
                 f"标签：{'、'.join(t for t in (info.get('tags') or []) if '发现《' not in t)}",
                 f"发布日期：{str(info.get('upload_date'))[:4]}-{str(info.get('upload_date'))[4:6]}-{str(info.get('upload_date'))[6:]}",
                 f"转写来源：{tr.get('provider')}（语音识别可能有同音字错误，术语以标题写法为准）", f"## 转写（共 {len(segs)} 句）"]
        for j, s in enumerate(segs, 1):
            lines.append(f"[{j}] ({s['start']:.1f}-{s['end']:.1f}) {s['text']}")
        (out / f"{bvid}.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
        made.append(bvid)
        if args.limit and len(made) >= args.limit:
            break
    print(f"已打包 {len(made)} 条：" + " ".join(made))
    return 0


if __name__ == "__main__":
    sys.exit(main())
