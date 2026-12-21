#!/usr/bin/env python3
"""知识库构建：把视频元数据、转写状态、解析结果汇总进 SQLite。

    sync      扫描 media/ 与投稿清单，刷新 video 表（下载/转写状态）
    import    导入 parsed/<BV>.json 的解析结果（幂等：同一视频先删后插）
    status    打印各环节计数与失败清单（数据口径一目了然）

用法：
    python -I -X utf8 scripts/build_db.py sync   --media media --list data/up_videos.jsonl --db db/knowledge.db
    python -I -X utf8 scripts/build_db.py import --media media --parsed parsed --db db/knowledge.db
    python -I -X utf8 scripts/build_db.py status --db db/knowledge.db
"""
from __future__ import annotations

import argparse
import json
import sqlite3
import sys
from datetime import datetime
from pathlib import Path

VERDICTS = ("联动生效", "不触发", "条件生效", "bug", "机制说明", "数值实测", "版本变动", "玩法技巧", "其他")
ENTITY_TYPES = ("champion", "hextech", "item", "rune", "summoner_spell", "ability", "map_mechanic", "mode", "other")
ROLES = ("subject", "object", "context")

SCHEMA = """
CREATE TABLE IF NOT EXISTS video (
  bvid TEXT PRIMARY KEY,
  list_index INTEGER,
  title TEXT, upload_date TEXT, upload_ts INTEGER, duration_s REAL,
  tags TEXT, url TEXT, view_count INTEGER, like_count INTEGER, comment_count INTEGER,
  in_window INTEGER,
  media_status TEXT, transcribe_status TEXT, transcribe_provider TEXT,
  parse_status TEXT, fact_count INTEGER DEFAULT 0, parsed_at TEXT
);
CREATE TABLE IF NOT EXISTS fact (
  id INTEGER PRIMARY KEY,
  bvid TEXT NOT NULL, upload_date TEXT,
  t_start REAL, t_end REAL, seg_from INTEGER, seg_to INTEGER,
  claim TEXT NOT NULL, verdict TEXT, question TEXT, detail TEXT, quote TEXT, numbers TEXT,
  confidence TEXT, needs_review INTEGER DEFAULT 0, note TEXT,
  parser TEXT, parsed_at TEXT
);
CREATE TABLE IF NOT EXISTS entity (
  id INTEGER PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,
  type TEXT NOT NULL,
  aliases TEXT DEFAULT '[]',
  canonical_source TEXT DEFAULT 'provisional',
  riot_id TEXT
);
CREATE TABLE IF NOT EXISTS fact_entity (
  fact_id INTEGER NOT NULL, entity_id INTEGER NOT NULL, role TEXT NOT NULL, name_raw TEXT,
  PRIMARY KEY (fact_id, entity_id, role)
);
CREATE INDEX IF NOT EXISTS idx_fact_bvid ON fact(bvid);
CREATE INDEX IF NOT EXISTS idx_fe_entity ON fact_entity(entity_id);
CREATE INDEX IF NOT EXISTS idx_fe_fact ON fact_entity(fact_id);
"""


def log(msg: str) -> None:
    print(msg, flush=True)


def connect(db: Path) -> sqlite3.Connection:
    db.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(str(db))
    con.executescript(SCHEMA)
    # 旧库补列：entity.riot_id（游戏内 ID，待游戏数据接入后回填）
    cols = {r[1] for r in con.execute("PRAGMA table_info(entity)")}
    if "riot_id" not in cols:
        con.execute("ALTER TABLE entity ADD COLUMN riot_id TEXT")
        con.commit()
    return con


def audio_file(d: Path) -> Path | None:
    for name in ("audio.m4a", "audio.mp4", "audio.webm", "audio.opus", "audio.mp3"):
        if (d / name).exists() and (d / name).stat().st_size > 0:
            return d / name
    return None


def cmd_sync(args) -> int:
    con = connect(Path(args.db))
    media = Path(args.media)
    listed = {}
    if args.list and Path(args.list).exists():
        for line in Path(args.list).read_text(encoding="utf-8").splitlines():
            if line.strip():
                r = json.loads(line)
                listed[r["bvid"]] = int(r.get("index") or 0)
    rows = []
    for bvid, idx in listed.items():
        d = media / bvid
        ip, tp = d / "info.json", d / "transcript.json"
        info, tr = None, None
        if ip.exists():
            try:
                info = json.loads(ip.read_text(encoding="utf-8"))
            except json.JSONDecodeError:
                info = None
        if tp.exists():
            try:
                tr = json.loads(tp.read_text(encoding="utf-8"))
            except json.JSONDecodeError:
                tr = None
        if info is None:
            media_status = "failed" if (d / "failed.json").exists() else "pending"
            rows.append((bvid, idx, None, None, None, None, None, None, None, None, None, None, media_status, "none", None, "pending", 0, None))
            continue
        upload = str(info.get("upload_date") or "")
        in_window = int(bool(upload) and upload >= args.since) if args.since else 1
        shown = f"{upload[:4]}-{upload[4:6]}-{upload[6:]}" if len(upload) == 8 else upload   # 统一成 YYYY-MM-DD
        if tr is None:
            tstat = "failed" if (d / "transcript_failed.json").exists() else "none"
        elif tr.get("segments"):
            tstat = "ok"
        else:
            tstat = "empty"
        rows.append((
            bvid, idx, info.get("title"), shown or None, info.get("timestamp"), info.get("duration"),
            json.dumps(info.get("tags") or [], ensure_ascii=False), info.get("webpage_url"),
            info.get("view_count"), info.get("like_count"), info.get("comment_count"), in_window,
            # 音频可在转写后清理以减小工作区；已有转写即视为素材可用
            "ok" if (audio_file(d) or tr is not None) else ("skipped" if not in_window else "pending"), tstat,
            tr.get("provider") if tr else None, "pending", 0, None))
    con.executemany("""INSERT INTO video(bvid,list_index,title,upload_date,upload_ts,duration_s,tags,url,view_count,
                        like_count,comment_count,in_window,media_status,transcribe_status,transcribe_provider,parse_status,fact_count,parsed_at)
                      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                      ON CONFLICT(bvid) DO UPDATE SET list_index=excluded.list_index, title=excluded.title,
                        upload_date=excluded.upload_date, upload_ts=excluded.upload_ts, duration_s=excluded.duration_s,
                        tags=excluded.tags, url=excluded.url, view_count=excluded.view_count, like_count=excluded.like_count,
                        comment_count=excluded.comment_count, in_window=excluded.in_window, media_status=excluded.media_status,
                        transcribe_status=excluded.transcribe_status, transcribe_provider=excluded.transcribe_provider""",
                      rows)
    con.execute("UPDATE video SET fact_count=(SELECT COUNT(*) FROM fact f WHERE f.bvid=video.bvid)")
    con.commit()
    log(f"同步 {len(rows)} 条视频")
    return 0


def validate(parsed: dict, n_seg: int) -> tuple[list[str], set[int]]:
    """返回 (问题列表, 未被任何条目覆盖的句子序号)。"""
    problems, covered = [], set()
    items = parsed.get("items") or []
    for k, it in enumerate(items):
        tag = f"第{k + 1}条"
        if not str(it.get("claim") or "").strip():
            problems.append(f"{tag} 缺 claim")
        if it.get("verdict") not in VERDICTS:
            problems.append(f"{tag} verdict 非法：{it.get('verdict')}")
        ents = it.get("entities") or []
        if not ents:
            problems.append(f"{tag} 没有实体")
        if not any(e.get("role") == "subject" for e in ents):
            problems.append(f"{tag} 缺 subject 实体")
        for e in ents:
            if not str(e.get("name") or "").strip():
                problems.append(f"{tag} 实体缺 name")
            if e.get("type") not in ENTITY_TYPES:
                problems.append(f"{tag} 实体 type 非法：{e.get('type')}")
            if e.get("role") not in ROLES:
                problems.append(f"{tag} 实体 role 非法：{e.get('role')}")
        a, b = it.get("seg_from"), it.get("seg_to")
        if not (isinstance(a, int) and isinstance(b, int) and 1 <= a <= b <= n_seg):
            problems.append(f"{tag} 句序号非法：{a}-{b}（全文 {n_seg} 句）")
        else:
            covered.update(range(a, b + 1))
    for nf in parsed.get("non_fact") or []:
        a, b = nf.get("seg_from"), nf.get("seg_to")
        if isinstance(a, int) and isinstance(b, int) and 1 <= a <= b <= n_seg:
            covered.update(range(a, b + 1))
        else:
            problems.append(f"non_fact 句序号非法：{a}-{b}")
    return problems, set(range(1, n_seg + 1)) - covered


def cmd_import(args) -> int:
    con = connect(Path(args.db))
    # 别名表（别名 → 规范名）与游戏 ID 表（规范名 → 游戏 ID）：改表后重新导入即生效，无需重新解析
    aliases, riot_ids = {}, {}
    for src, dst in ((args.aliases, "aliases"), (args.riot_ids, "riot_ids")):
        if src and Path(src).exists():
            try:
                loaded = json.loads(Path(src).read_text(encoding="utf-8"))
            except json.JSONDecodeError as e:
                log(f"{src} 不是合法 JSON，忽略：{e}")
                continue
            if dst == "aliases":
                aliases = loaded
            else:
                riot_ids = loaded
    alias_groups: dict[str, list[str]] = {}
    for a, c in aliases.items():
        alias_groups.setdefault(c, []).append(a)
    mapped = 0
    files = sorted(Path(args.parsed).glob("*.json"))
    ok = flagged = bad = 0
    now = datetime.now().isoformat(timespec="seconds")
    for f in files:
        bvid = f.stem
        try:
            parsed = json.loads(f.read_text(encoding="utf-8"))
        except json.JSONDecodeError as e:
            log(f"[{bvid}] JSON 损坏：{e}")
            bad += 1
            continue
        tp = Path(args.media) / bvid / "transcript.json"
        n_seg = len(json.loads(tp.read_text(encoding="utf-8")).get("segments") or []) if tp.exists() else 0
        problems, gaps = validate(parsed, n_seg)
        if problems:
            log(f"[{bvid}] 校验未通过：{'；'.join(problems[:4])}")
            bad += 1
            con.execute("UPDATE video SET parse_status='failed' WHERE bvid=?", (bvid,))
            continue
        upload = con.execute("SELECT upload_date FROM video WHERE bvid=?", (bvid,)).fetchone()
        upload = upload[0] if upload and upload[0] else None
        parser = parsed.get("parser") or "unknown"
        con.execute("DELETE FROM fact_entity WHERE fact_id IN (SELECT id FROM fact WHERE bvid=?)", (bvid,))
        con.execute("DELETE FROM fact WHERE bvid=?", (bvid,))
        for it in parsed.get("items") or []:
            needs_review = 1 if (gaps or it.get("confidence") == "low") else 0
            cur = con.execute("""INSERT INTO fact(bvid,upload_date,t_start,t_end,seg_from,seg_to,claim,verdict,question,detail,quote,numbers,
                                 confidence,needs_review,note,parser,parsed_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                              (bvid, upload, it.get("t_start"), it.get("t_end"), it.get("seg_from"), it.get("seg_to"),
                               str(it.get("claim")).strip(), it.get("verdict"), it.get("question"), it.get("detail"),
                               it.get("quote"), it.get("numbers"), it.get("confidence") or "medium", needs_review,
                               it.get("note"), parser, now))
            fid = cur.lastrowid
            for e in it.get("entities") or []:
                raw_name = str(e.get("name")).strip()
                name, etype = aliases.get(raw_name, raw_name), e.get("type")
                rid = riot_ids.get(f"{etype}:{name}", riot_ids.get(name))   # 可按「类型:名称」或仅按名称匹配
                if rid is not None:
                    mapped += 1
                al = json.dumps([name] + alias_groups.get(name, []), ensure_ascii=False)
                row = con.execute("SELECT id FROM entity WHERE name=?", (name,)).fetchone()
                if row:
                    eid = row[0]
                    con.execute("""UPDATE entity SET aliases=?,
                                   type=CASE WHEN canonical_source='provisional' AND ?=1 THEN ? ELSE type END,
                                   riot_id=COALESCE(?, riot_id) WHERE id=?""",
                                (al, 1 if args.retype else 0, etype, None if rid is None else str(rid), eid))
                else:
                    eid = con.execute("INSERT INTO entity(name,type,aliases,canonical_source,riot_id) VALUES (?,?,?,?,?)",
                                      (name, etype, al, "game_data" if rid is not None else "provisional",
                                       None if rid is None else str(rid))).lastrowid
                try:
                    con.execute("INSERT OR IGNORE INTO fact_entity(fact_id,entity_id,role,name_raw) VALUES (?,?,?,?)",
                                (fid, eid, e.get("role"), e.get("name_raw") or raw_name))
                except sqlite3.IntegrityError:
                    pass
        n_items = len(parsed.get("items") or [])
        con.execute("UPDATE video SET parse_status=?, parsed_at=? WHERE bvid=?",
                    ("ok" if n_items else "no_facts", now, bvid))
        con.execute("UPDATE video SET fact_count=(SELECT COUNT(*) FROM fact f WHERE f.bvid=video.bvid) WHERE bvid=?", (bvid,))
        ok += 1
        flagged += bool(gaps)
        if gaps:
            log(f"[{bvid}] 有 {len(gaps)} 句未被覆盖，已标记待复核：{sorted(gaps)[:12]}")
    # 清掉已无结论引用的实体（别名合并后留下的旧名）
    gone = con.execute("DELETE FROM entity WHERE id NOT IN (SELECT DISTINCT entity_id FROM fact_entity)").rowcount
    con.commit()
    total_e = con.execute("SELECT COUNT(*) FROM entity").fetchone()[0]
    with_rid = con.execute("SELECT COUNT(*) FROM entity WHERE riot_id IS NOT NULL").fetchone()[0]
    log(f"导入完成：成功 {ok}（其中 {flagged} 条有未覆盖句子）| 校验失败 {bad}")
    log(f"实体 {total_e} 个（别名合并后清理旧名 {gone} 个）| 别名 {len(aliases)} 条 | 已填游戏 ID 的实体引用 {mapped} 处，"
        f"实体 {with_rid}/{total_e} 个")
    return 0


def cmd_status(args) -> int:
    con = connect(Path(args.db))
    q = lambda sql: con.execute(sql).fetchall()
    log("== 数据口径 ==")
    for label, sql in [
        ("投稿清单条数", "SELECT COUNT(*) FROM video"),
        ("近一年窗口内", "SELECT COUNT(*) FROM video WHERE in_window=1"),
        ("已取到元数据", "SELECT COUNT(*) FROM video WHERE title IS NOT NULL"),
    ]:
        log(f"{label}：{q(sql)[0][0]}")
    log("下载状态：" + "，".join(f"{k} {v}" for k, v in q("SELECT media_status, COUNT(*) FROM video GROUP BY 1 ORDER BY 2 DESC")))
    log("转写状态：" + "，".join(f"{k} {v}" for k, v in q("SELECT transcribe_status, COUNT(*) FROM video GROUP BY 1 ORDER BY 2 DESC")))
    log("转写来源：" + "，".join(f"{k} {v}" for k, v in q("SELECT transcribe_provider, COUNT(*) FROM video WHERE transcribe_status='ok' GROUP BY 1")))
    log("解析状态：" + "，".join(f"{k} {v}" for k, v in q("SELECT parse_status, COUNT(*) FROM video GROUP BY 1 ORDER BY 2 DESC")))
    log(f"机制结论条数：{q('SELECT COUNT(*) FROM fact')[0][0]}（其中待复核 {q('SELECT COUNT(*) FROM fact WHERE needs_review=1')[0][0]}）")
    log("结论类型：" + "，".join(f"{k} {v}" for k, v in q("SELECT verdict, COUNT(*) FROM fact GROUP BY 1 ORDER BY 2 DESC")))
    log("实体类型：" + "，".join(f"{k} {v}" for k, v in q("SELECT type, COUNT(*) FROM entity GROUP BY 1 ORDER BY 2 DESC")))
    for k, v in q("SELECT parse_status, COUNT(*) FROM video WHERE parse_status='failed' GROUP BY 1"):
        log(f"解析失败 {v} 条：" + " ".join(r[0] for r in q("SELECT bvid FROM video WHERE parse_status='failed' LIMIT 20")))
    for k, v in q("SELECT 1, COUNT(*) FROM video WHERE transcribe_status='failed'"):
        log(f"转写失败 {v} 条：" + " ".join(r[0] for r in q("SELECT bvid FROM video WHERE transcribe_status='failed' LIMIT 20")))
    for k, v in q("SELECT 1, COUNT(*) FROM video WHERE media_status='failed'"):
        log(f"下载失败 {v} 条：" + " ".join(r[0] for r in q("SELECT bvid FROM video WHERE media_status='failed' LIMIT 20")))
    return 0


def main() -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("sync")
    p.add_argument("--media", default="media")
    p.add_argument("--list", default="data/up_videos.jsonl")
    p.add_argument("--db", default="db/knowledge.db")
    p.add_argument("--since", default="20251220", help="近一年窗口起点（YYYYMMDD）")
    p.set_defaults(fn=cmd_sync)
    p = sub.add_parser("import")
    p.add_argument("--media", default="media")
    p.add_argument("--parsed", default="parsed")
    p.add_argument("--db", default="db/knowledge.db")
    p.add_argument("--retype", action="store_true", help="用解析结果更新已有 provisional 实体的类型")
    p.add_argument("--aliases", default="data/aliases.json", help="别名表：{别名: 规范名}")
    p.add_argument("--riot-ids", default="data/riot_ids.json", help="游戏 ID 表：{规范名 或 类型:规范名: 游戏 ID}")
    p.set_defaults(fn=cmd_import)
    p = sub.add_parser("status")
    p.add_argument("--db", default="db/knowledge.db")
    p.set_defaults(fn=cmd_status)
    args = ap.parse_args()
    return args.fn(args)


if __name__ == "__main__":
    sys.exit(main())
