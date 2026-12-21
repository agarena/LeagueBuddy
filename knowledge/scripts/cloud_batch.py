#!/usr/bin/env python3
"""云端转写的批量拼装与拆回。

云端转写只能由会话内的工具逐个文件调用；这里把多条短音频拼成一个批次文件，
转写后再按时间偏移拆回每条视频，调用量按批计而不是按条计。

    plan   选出待转写条目 → 拼成 cloud_batches/batch_NNN.mp3，写清单并认领
    apply  读取 batch_NNN.transcript.json → 按偏移拆回 media/<BV>/transcript.json

用法：
    python -I scripts/cloud_batch.py plan  --media media --list data/up_videos.jsonl --pick 2:0
    python -I scripts/cloud_batch.py apply --media media --batches cloud_batches
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path

GAP_SEC = 2.0
SAMPLE_RATE = 16000


def log(msg: str) -> None:
    print(f"[{datetime.now():%H:%M:%S}] {msg}", flush=True)


def run(cmd: list[str], timeout: int = 300) -> tuple[int, bytes, str]:
    p = subprocess.run(cmd, capture_output=True, timeout=timeout)
    return p.returncode, p.stdout, p.stderr.decode("utf-8", "replace")


def audio_file(d: Path) -> Path | None:
    for name in ("audio.m4a", "audio.mp4", "audio.webm", "audio.opus", "audio.mp3"):
        if (d / name).exists() and (d / name).stat().st_size > 0:
            return d / name
    return None


def decoded_duration(path: Path) -> float:
    """按拼接时同样的解码/重采样口径（16k 单声道 16bit）量出的精确时长。"""
    code, out, err = run(["ffmpeg", "-v", "error", "-i", str(path), "-ac", "1", "-ar", str(SAMPLE_RATE),
                          "-f", "s16le", "-"], 120)
    if code != 0:
        raise RuntimeError(err[-200:])
    return len(out) / (SAMPLE_RATE * 2)


def load_order(list_path: Path | None, media: Path) -> list[str]:
    if list_path and list_path.exists():
        rows = [json.loads(l) for l in list_path.read_text(encoding="utf-8").splitlines() if l.strip()]
        return [r["bvid"] for r in rows]
    return sorted(p.name for p in media.iterdir() if p.is_dir() and not p.name.startswith("_"))


def claim_taken(d: Path) -> bool:
    f = d / ".claim"
    if not f.exists():
        return False
    try:
        return time.time() - f.stat().st_mtime < 1800
    except OSError:
        return False


def has_transcript(d: Path) -> bool:
    t = d / "transcript.json"
    if not t.exists():
        return False
    try:
        return bool(json.loads(t.read_text(encoding="utf-8")).get("segments"))
    except (OSError, json.JSONDecodeError):
        return False


def silence_wav(out_dir: Path) -> Path:
    p = out_dir / "_silence.wav"
    if not p.exists():
        code, _, err = run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i",
                            f"anullsrc=r={SAMPLE_RATE}:cl=mono", "-t", str(GAP_SEC), "-c:a", "pcm_s16le", str(p)])
        if code != 0:
            raise RuntimeError(err[-200:])
    return p


def cmd_plan(args) -> int:
    media, out_dir = Path(args.media), Path(args.batches)
    out_dir.mkdir(parents=True, exist_ok=True)
    order = load_order(Path(args.list) if args.list else None, media)
    n, k = (int(x) for x in args.pick.split(":"))
    import re
    existing = sorted(out_dir.glob("batch_*.manifest.json"))
    next_no = max([int(re.search(r"batch_(\d+)", p.name).group(1)) for p in existing] + [0]) + 1
    sil = silence_wav(out_dir)

    cands = []
    for i, bvid in enumerate(order):
        if i % n != k:
            continue
        d = media / bvid
        if audio_file(d) is None or has_transcript(d) or claim_taken(d):
            continue
        cands.append((i, d))

    # 超长条目单独成批
    batches: list[list[tuple[int, Path, float]]] = []
    cur, cur_sec = [], 0.0
    for i, d in cands:
        if len(batches) >= args.limit:
            break
        dur = decoded_duration(audio_file(d))
        if cur and (cur_sec + dur > args.max_sec or len(cur) >= args.max_clips):
            batches.append(cur)
            cur, cur_sec = [], 0.0
        cur.append((i, d, dur))
        cur_sec += dur + GAP_SEC
    if cur and len(batches) < args.limit:
        batches.append(cur)
    if not batches:
        log("没有待拼装的条目")
        return 0

    # 拼接复用器要求各片段格式完全一致：先把每条音频统一成 16k 单声道 WAV，再与静音拼接
    tmp_dir = out_dir / "_tmp"
    tmp_dir.mkdir(parents=True, exist_ok=True)
    sil = silence_wav(out_dir)

    def to_wav(p: Path, bvid: str) -> Path:
        w = tmp_dir / f"{bvid}.wav"
        if not w.exists():
            code, _, err = run(["ffmpeg", "-y", "-v", "error", "-i", str(p), "-ac", "1", "-ar", str(SAMPLE_RATE),
                                "-c:a", "pcm_s16le", str(w)], 120)
            if code != 0:
                raise RuntimeError(err[-200:])
        return w

    planned = []
    for clips in batches:
        bno = next_no
        next_no += 1
        bid = f"batch_{bno:03d}"
        mp3 = out_dir / f"{bid}.mp3"
        lst = out_dir / f"{bid}.txt"
        lines, offset, manifest_clips = [], 0.0, []
        for i, d, dur in clips:
            w = to_wav(audio_file(d), d.name)
            lines.append("file '%s'" % str(w.resolve()).replace("\\", "/").replace("'", "'\\''"))
            manifest_clips.append({"bvid": d.name, "index": i, "offset": round(offset, 3), "duration": round(dur, 3)})
            offset += dur
            lines.append("file '%s'" % str(sil.resolve()).replace("\\", "/"))
            offset += GAP_SEC
        lst.write_text("\n".join(lines) + "\n", encoding="utf-8")
        code, _, err = run(["ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", str(lst),
                            "-ac", "1", "-ar", str(SAMPLE_RATE), "-c:a", "libmp3lame", "-b:a", "64k", str(mp3)], 600)
        for i, d, dur in clips:   # 中间 WAV 用完即删，避免占磁盘
            (tmp_dir / f"{d.name}.wav").unlink(missing_ok=True)
        if code != 0:
            log(f"{bid} 拼接失败：{err[-160:]}")
            continue
        actual = decoded_duration(mp3)
        skew = abs(actual - offset)
        (out_dir / f"{bid}.manifest.json").write_text(json.dumps(
            {"batch_id": bid, "file": str(mp3), "gap": GAP_SEC, "planned_duration": round(offset, 3),
             "actual_duration": round(actual, 3), "skew": round(skew, 3), "clips": manifest_clips,
             "created_at": datetime.now().isoformat(timespec="seconds")}, ensure_ascii=False, indent=1), encoding="utf-8")
        for c in manifest_clips:
            (media / c["bvid"] / ".claim").write_text(f"cloud:{bid}", encoding="utf-8")
        planned.append(str(mp3))
        log(f"{bid}：{len(clips)} 条，{actual:.0f}s，时长偏差 {skew:.2f}s")
    print("PLANNED " + json.dumps(planned, ensure_ascii=False))
    return 0


def cmd_apply(args) -> int:
    media, bdir = Path(args.media), Path(args.batches)
    total_clips = empty_clips = 0
    for mf in sorted(bdir.glob("batch_*.manifest.json")):
        bid = mf.name.split(".")[0]
        tf, applied = bdir / f"{bid}.transcript.json", bdir / f"{bid}.applied"
        if not tf.exists() or applied.exists():
            continue
        try:
            tr = json.loads(tf.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            log(f"{bid} 转写结果损坏，跳过")
            continue
        man = json.loads(mf.read_text(encoding="utf-8"))
        segs = tr.get("segments") or []
        unassigned = 0
        for c in man["clips"]:
            d = media / c["bvid"]
            off, dur = c["offset"], c["duration"]
            mine = [s for s in segs if off <= (float(s.get("start", 0)) + float(s.get("end", 0))) / 2 < off + dur]
            out = [{"start": round(max(0.0, float(s["start"]) - off), 2), "end": round(float(s["end"]) - off, 2),
                    "text": str(s.get("text", "")).strip()} for s in mine]
            out = [s for s in out if s["text"]]
            (d / "transcript.json").write_text(json.dumps({
                "provider": "cloud_asr", "batch": bid, "source_media": audio_file(d).name if audio_file(d) else None,
                "audio_duration_seconds": dur, "text": "".join(s["text"] for s in out),
                "segment_count": len(out), "segments": out, "empty": not out,
                "transcribed_at": datetime.now().isoformat(timespec="seconds"),
            }, ensure_ascii=False, indent=1), encoding="utf-8")
            (d / ".claim").unlink(missing_ok=True)
            total_clips += 1
            empty_clips += not out
        unassigned = len(segs) - sum(1 for c in man["clips"] for s in segs
                                     if c["offset"] <= (float(s.get("start", 0)) + float(s.get("end", 0))) / 2 < c["offset"] + c["duration"])
        applied.write_text(datetime.now().isoformat(timespec="seconds"), encoding="utf-8")
        log(f"{bid}：拆回 {len(man['clips'])} 条 | 未识别到语音 {sum(1 for c in man['clips'] if not has_transcript(media / c['bvid']))} 条 | 落在间隔里的句子 {unassigned}")
    log(f"拆回完成：共 {total_clips} 条，其中未识别到语音 {empty_clips} 条")
    return 0


def main() -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("plan")
    p.add_argument("--media", required=True)
    p.add_argument("--list", default="")
    p.add_argument("--batches", default="cloud_batches")
    p.add_argument("--pick", default="2:0", help="处理清单序号模 N 余 K 的条目")
    p.add_argument("--max-sec", type=float, default=600)
    p.add_argument("--max-clips", type=int, default=12)
    p.add_argument("--limit", type=int, default=3, help="本次最多拼几个批次")
    p.set_defaults(fn=cmd_plan)
    q = sub.add_parser("apply")
    q.add_argument("--media", required=True)
    q.add_argument("--batches", default="cloud_batches")
    q.set_defaults(fn=cmd_apply)
    args = ap.parse_args()
    return args.fn(args)


if __name__ == "__main__":
    sys.exit(main())
