#!/usr/bin/env python3
"""知识库出口：给插件 / AI 问答用的 JSON、给人看的表格、以及逐层筛选检索。

    json    导出 export/knowledge.json（实体、结论、视频状态、数据口径）
    excel   导出 export/knowledge.xlsx（失败则导出 CSV）
    search  逐层筛选：kb.py search 诺手        → 诺手相关的全部结论
                          kb.py search 诺手 珠光护手 → 同时涉及两者的结论

用法：
    python -I -X utf8 scripts/kb.py json    --db db/knowledge.db --out export
    python -I -X utf8 scripts/kb.py excel   --db db/knowledge.db --out export
    python -I -X utf8 scripts/kb.py search  --db db/knowledge.db 诺手 珠光护手
"""
from __future__ import annotations

import argparse
import csv
import json
import sqlite3
import sys
from datetime import datetime
from pathlib import Path


def log(msg: str) -> None:
    print(msg, flush=True)


def open_db(db: Path) -> sqlite3.Connection:
    con = sqlite3.connect(str(db))
    con.row_factory = sqlite3.Row
    return con


def stats(con: sqlite3.Connection) -> dict:
    one = lambda sql: con.execute(sql).fetchone()[0]
    grp = lambda sql: {r[0]: r[1] for r in con.execute(sql)}
    return {
        "listed_videos": one("SELECT COUNT(*) FROM video"),
        "in_window_videos": one("SELECT COUNT(*) FROM video WHERE in_window=1"),
        "media_status": grp("SELECT media_status, COUNT(*) FROM video GROUP BY 1"),
        "transcribe_status": grp("SELECT transcribe_status, COUNT(*) FROM video GROUP BY 1"),
        "parse_status": grp("SELECT parse_status, COUNT(*) FROM video GROUP BY 1"),
        "facts": one("SELECT COUNT(*) FROM fact"),
        "facts_needs_review": one("SELECT COUNT(*) FROM fact WHERE needs_review=1"),
        "verdicts": grp("SELECT verdict, COUNT(*) FROM fact GROUP BY 1"),
    }


def load(con: sqlite3.Connection) -> dict:
    # entity.id / fact.id 只是库内自增行号（结论每次重新导入还会换号），对外一律用 key
    entities = []
    for r in con.execute("SELECT id,name,type,aliases,canonical_source,riot_id FROM entity ORDER BY type,name"):
        e = dict(r)
        e["aliases"] = json.loads(e["aliases"] or "[]")
        e["key"] = f"{e['type']}:{e['name']}"
        entities.append(e)
    ename = {e["id"]: e for e in entities}
    facts = []
    for r in con.execute("SELECT * FROM fact ORDER BY upload_date DESC, bvid, t_start"):
        f = dict(r)
        f["entities"] = []
        for fe in con.execute("SELECT entity_id, role, name_raw FROM fact_entity WHERE fact_id=?", (f["id"],)):
            e = ename.get(fe["entity_id"])
            if e:
                f["entities"].append({"id": e["id"], "key": e["key"], "name": e["name"], "type": e["type"],
                                      "role": fe["role"], "name_raw": fe["name_raw"], "riot_id": e["riot_id"]})
        subj = "+".join(e["name"] for e in f["entities"] if e["role"] == "subject") or "-"
        obj = "+".join(e["name"] for e in f["entities"] if e["role"] == "object") or "-"
        f["key"] = f"{f['bvid']}#{f['t_start']:.1f}-{f['t_end']:.1f}#{subj}>{obj}"
        f["t_url"] = jump_url(f["bvid"], f["t_start"])
        facts.append(f)
    videos = [dict(r) for r in con.execute("SELECT bvid,list_index,title,upload_date,duration_s,url,in_window,media_status,transcribe_status,parse_status,fact_count,needs_review FROM (SELECT v.*, (SELECT COUNT(*) FROM fact f WHERE f.bvid=v.bvid AND f.needs_review=1) AS needs_review FROM video v) ORDER BY list_index")]
    return {"entities": entities, "facts": facts, "videos": videos}


def jump_url(bvid: str, t) -> str:
    base = f"https://www.bilibili.com/video/{bvid}/"
    return f"{base}?t={int(t) + 1}" if isinstance(t, (int, float)) and t >= 0 else base


def cmd_json(args) -> int:
    con = open_db(Path(args.db))
    data = load(con)
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    payload = {"generated_at": datetime.now().isoformat(timespec="seconds"), "stats": stats(con), **data}
    (out / "knowledge.json").write_text(json.dumps(payload, ensure_ascii=False, indent=1), encoding="utf-8")
    log(f"已导出 {out / 'knowledge.json'}：结论 {len(data['facts'])} 条，实体 {len(data['entities'])} 个，视频 {len(data['videos'])} 条")
    return 0


def cmd_excel(args) -> int:
    con = open_db(Path(args.db))
    data = load(con)
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    cols = [("key", "结论键"), ("verdict", "结论类型"), ("claim", "结论"), ("detail", "条件与说明"), ("numbers", "实测数值"),
            ("upload_date", "发布日期"), ("bvid", "BV号"), ("t_start", "起始秒"), ("t_end", "结束秒"), ("t_url", "跳转链接"),
            ("confidence", "把握度"), ("needs_review", "待复核"), ("note", "存疑说明"), ("question", "观众提问"), ("quote", "原话")]
    def ents(f, role):
        return "、".join(f"{e['name']}({e['type']})" for e in f["entities"] if e["role"] == role)
    rows = [dict(f, subjects=ents(f, "subject"), objects=ents(f, "object"), contexts=ents(f, "context")) for f in data["facts"]]
    try:
        import openpyxl
        wb = openpyxl.Workbook()
        s1 = wb.active
        s1.title = "结论"
        head = [("subjects", "英雄/主体"), ("objects", "联动对象")] + cols + [("contexts", "相关背景")]
        s1.append([c[1] for c in head])
        for r in rows:
            s1.append([r.get(k) for k, _ in head])
        s2 = wb.create_sheet("实体")
        s2.append(["实体键", "名称", "类型", "别名", "游戏内ID", "规范名来源"])
        for e in data["entities"]:
            s2.append([e["key"], e["name"], e["type"], "、".join(e["aliases"]), e["riot_id"], e["canonical_source"]])
        s3 = wb.create_sheet("视频状态")
        s2cols = ["list_index", "bvid", "title", "upload_date", "in_window", "media_status", "transcribe_status", "parse_status", "fact_count", "needs_review"]
        s3.append(["清单序号", "BV号", "标题", "发布日期", "近一年内", "下载状态", "转写状态", "解析状态", "结论数", "待复核数"])
        for v in data["videos"]:
            s3.append([v.get(k) for k in s2cols])
        for ws in wb.worksheets:
            ws.freeze_panes = "A2"
        wb.save(out / "knowledge.xlsx")
        log(f"已导出 {out / 'knowledge.xlsx'}")
        return 0
    except ImportError:
        pass
    # 没有 openpyxl 时导出带 BOM 的 CSV，Excel 可直接打开
    for name, head, rs in [("结论", [("subjects", "英雄/主体"), ("objects", "联动对象")] + cols + [("contexts", "相关背景")], rows),
                           ("实体", [("id", "编号"), ("name", "名称"), ("type", "类型")], data["entities"])]:
        p = out / f"knowledge_{name}.csv"
        with p.open("w", encoding="utf-8-sig", newline="") as fh:
            w = csv.writer(fh)
            w.writerow([c[1] for c in head])
            for r in rs:
                w.writerow([r.get(k) for k, _ in head])
        log(f"已导出 {p}")
    return 0


def cmd_search(args) -> int:
    con = open_db(Path(args.db))
    data = load(con)
    terms = [t for t in args.terms if t]
    names = []
    for t in terms:
        hit = [e for e in data["entities"] if t == e["name"] or t in e["aliases"] or (len(t) >= 2 and t in e["name"])]
        if not hit:
            log(f"没有找到实体「{t}」")
            return 1
        names.append((t, frozenset(e["id"] for e in hit), hit[0]["type"]))
    for t, ids, ty in names:
        log(f"实体「{t}」→ {ty}，匹配规范名：{'、'.join(e['name'] for e in data['entities'] if e['id'] in ids)}")
    hits = []
    for f in data["facts"]:
        ents = f["entities"]
        ids = {e["id"] for e in ents}
        if not all(ids & want for _, want, _ in names):
            continue
        if args.role == "so":       # 默认：英雄/海克斯必须是结论的主体或对象，排除仅背景提及
            if not all(any(e["id"] in want and e["role"] in ("subject", "object") for e in ents) for _, want, _ in names):
                continue
        elif args.role == "subject":
            if not all(any(e["id"] in want and e["role"] == "subject" for e in ents) for _, want, _ in names):
                continue
        hits.append(f)
    scope = {"so": "作为主体或对象", "subject": "作为主体", "any": "任意提及"}[args.role]
    log(f"同时涉及 {' + '.join(t for t, _, _ in names)}（{scope}）的结论：共 {len(hits)} 条"
        + (f"（其中待复核 {sum(1 for f in hits if f['needs_review'])} 条）" if hits else ""))
    for f in hits:
        tag = " ⚠待复核" if f["needs_review"] else ""
        log(f"  [{f['verdict']}] {f['claim']}{tag}\n      {f['upload_date']} | {f['bvid']} {f['t_start']:.0f}-{f['t_end']:.0f}s | {f['t_url']}"
            + (f"\n      说明：{f['detail']}" if f.get("detail") else ""))
    return 0


def main() -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name, fn in (("json", cmd_json), ("excel", cmd_excel)):
        p = sub.add_parser(name)
        p.add_argument("--db", default="db/knowledge.db")
        p.add_argument("--out", default="export")
        p.set_defaults(fn=fn)
    p = sub.add_parser("search")
    p.add_argument("--db", default="db/knowledge.db")
    p.add_argument("--role", default="so", choices=["so", "subject", "any"],
                   help="so=主体或对象（默认）；subject=仅主体；any=任意提及（含背景）")
    p.add_argument("terms", nargs="+")
    p.set_defaults(fn=cmd_search)
    args = ap.parse_args()
    return args.fn(args)


if __name__ == "__main__":
    sys.exit(main())
