#!/usr/bin/env python3
"""按当前进度重新划分解析分组：只收「已转写、尚未解析」的视频，排除正在被处理的小组。

    python -I -X utf8 scripts/assign_parse_groups.py                 # 排除正在跑的组用 --running 指定
    python -I -X utf8 scripts/assign_parse_groups.py --running g3 --size 38

分组文件写在 data/parse_groups/gN.txt（N 接着已有编号往下排），每行一个 BV 号。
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
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--groups-dir", default="data/parse_groups")
    ap.add_argument("--parsed", default="parsed")
    ap.add_argument("--packets", default="parse_packets")
    ap.add_argument("--list", default="data/up_videos.jsonl")
    ap.add_argument("--size", type=int, default=38)
    ap.add_argument("--running", nargs="*", default=[], help="仍在处理中的组名，如 g3；这些组的视频不重复派发")
    args = ap.parse_args()

    gdir = Path(args.groups_dir)
    gdir.mkdir(parents=True, exist_ok=True)
    done = {p.stem for p in Path(args.parsed).glob("*.json")}
    busy: set[str] = set()
    for name in args.running:
        f = gdir / f"{name}.txt"
        if f.exists():
            busy |= {l.strip() for l in f.read_text(encoding="utf-8").splitlines() if l.strip()}
    order = [json.loads(l)["bvid"] for l in Path(args.list).read_text(encoding="utf-8").splitlines() if l.strip()]
    todo = [b for b in order if (Path(args.packets) / f"{b}.txt").exists() and b not in done and b not in busy]

    existing = [int(p.stem[1:]) for p in gdir.glob("g*.txt") if p.stem[1:].isdigit()]
    start = max(existing, default=0) + 1
    groups = [todo[i:i + args.size] for i in range(0, len(todo), args.size)]
    for n, g in enumerate(groups, start):
        (gdir / f"g{n}.txt").write_text("\n".join(g) + "\n", encoding="utf-8")
    print(f"已解析 {len(done)} | 处理中（不重复派发）{len(busy)} | 本次待派发 {len(todo)} 条，"
          f"分成 {len(groups)} 组：" + "、".join(f"g{n}({len(g)})" for n, g in enumerate(groups, start)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
