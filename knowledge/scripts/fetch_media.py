#!/usr/bin/env python3
"""匿名抓取 UP 主视频的元数据与音频。

- 全程匿名，不使用任何登录凭据。
- 限速：每条视频之间随机休眠；yt-dlp 内部请求之间也留间隔。
- 可断点续跑：已有 info.json 的不重复取元数据，已有音频的不重复下载。
- 风控退避：遇到 412 / 352 自动休眠后重试，退避状态落盘，跨进程共享。
- 只下载发布日期 >= --since 的音频；其余只取元数据（用于界定统计口径）。

用法：
    python -I scripts/fetch_media.py --list data/up_videos.jsonl --media media --since 20251220
    python -I scripts/fetch_media.py ... --max 3        # 先试跑前 3 条
"""
from __future__ import annotations

import argparse
import json
import random
import subprocess
import sys
import time
from datetime import datetime, timedelta
from pathlib import Path

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
RISK_MARKERS = ("412", "352", "blocked by server", "rejected by server")
BACKOFF_BASE_MIN = 15          # 首次退避分钟数，逐次翻倍
BACKOFF_MAX_MIN = 120          # 单次退避上限
RISK_RETRIES = 3               # 同一条视频连续风控重试次数，超过则中止整轮


def log(msg: str) -> None:
    print(f"[{datetime.now():%H:%M:%S}] {msg}", flush=True)


def load_list(path: Path) -> list[dict]:
    out, seen = [], set()
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        row = json.loads(line)
        bvid = row.get("bvid") or row.get("id")
        if not bvid or bvid in seen:
            continue
        seen.add(bvid)
        out.append({"bvid": bvid, "index": int(row.get("playlist_index") or row.get("index") or 0)})
    return out


def run(cmd: list[str], timeout: int) -> tuple[int, str, str]:
    env = {"SYSTEMROOT": __import__("os").environ.get("SYSTEMROOT", "C:\\Windows"),
           "PATH": __import__("os").environ.get("PATH", ""),
           "TEMP": __import__("os").environ.get("TEMP", ""), "USERPROFILE": __import__("os").environ.get("USERPROFILE", ""),
           "APPDATA": __import__("os").environ.get("APPDATA", ""), "LOCALAPPDATA": __import__("os").environ.get("LOCALAPPDATA", "")}
    p = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout, env=env)
    return p.returncode, p.stdout or "", p.stderr or ""


def is_risk(err: str) -> bool:
    low = err.lower()
    return any(m.lower() in low for m in RISK_MARKERS)


def audio_file(d: Path) -> Path | None:
    for name in ("audio.m4a", "audio.mp4", "audio.webm", "audio.opus", "audio.mp3"):
        if (d / name).exists() and (d / name).stat().st_size > 0:
            return d / name
    return None


def probe_duration(path: Path) -> float:
    code, out, _ = run(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                        "-of", "default=nw=1:nk=1", str(path)], 30)
    try:
        return float(out.strip())
    except ValueError:
        return 0.0


def load_backoff(state_file: Path) -> datetime | None:
    try:
        until = json.loads(state_file.read_text(encoding="utf-8")).get("backoff_until")
        return datetime.fromisoformat(until) if until else None
    except (OSError, ValueError, json.JSONDecodeError):
        return None


def save_backoff(state_file: Path, level: int, reason: str) -> datetime:
    minutes = min(BACKOFF_BASE_MIN * 2 ** (level - 1), BACKOFF_MAX_MIN)
    until = datetime.now() + timedelta(minutes=minutes)
    state_file.parent.mkdir(parents=True, exist_ok=True)
    state_file.write_text(json.dumps(
        {"backoff_until": until.isoformat(timespec="seconds"), "level": level,
         "minutes": minutes, "reason": reason, "updated_at": datetime.now().isoformat(timespec="seconds")},
        ensure_ascii=False, indent=2), encoding="utf-8")
    return until


def clear_backoff(state_file: Path) -> None:
    if state_file.exists():
        state_file.unlink()


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--list", required=True, help="投稿清单 jsonl（含 bvid）")
    ap.add_argument("--media", required=True, help="媒体根目录，每条视频一个子目录")
    ap.add_argument("--since", default="", help="只下载该日期（YYYYMMDD，含）之后发布的音频；留空则全部下载")
    ap.add_argument("--max", type=int, default=0, help="本轮最多处理多少条（0 = 不限）")
    ap.add_argument("--sleep-min", type=float, default=4.0, help="视频之间最小休眠秒数")
    ap.add_argument("--sleep-max", type=float, default=8.0, help="视频之间最大休眠秒数")
    args = ap.parse_args()

    media = Path(args.media)
    state_file = media / "_state" / "risk_backoff.json"
    report_file = media / "_state" / "fetch_report.json"
    videos = load_list(Path(args.list))
    if args.max:
        videos = videos[: args.max]
    log(f"清单 {len(videos)} 条 | since={args.since or '不限'}")

    stat = {"meta_fetched": 0, "meta_cached": 0, "audio_downloaded": 0, "audio_cached": 0,
            "out_of_window": 0, "failed": [], "processed": 0}
    risk_level = 0
    pending = load_backoff(state_file)
    if pending and pending > datetime.now():
        log(f"处于风控退避期，至 {pending:%m-%d %H:%M}；本轮不执行")
        return 3

    common = ["--no-warnings", "--no-progress", "--no-playlist", "--socket-timeout", "20",
              "--retries", "3", "--user-agent", UA]
    finished_marker = media / "_state" / "finished"     # 本轮结束才写，本地转写的跟随模式见到它即退出
    finished_marker.unlink(missing_ok=True)
    aborted = False
    for v in videos:
        bvid, d = v["bvid"], media / v["bvid"]
        d.mkdir(parents=True, exist_ok=True)
        stat["processed"] += 1
        worked = False          # 本条是否发生了网络请求；没有就不必休眠（增量重跑时几乎全是已完成的条目）
        try:
            # 1) 元数据
            info_path = d / "info.json"
            if info_path.exists():
                stat["meta_cached"] += 1
            else:
                for attempt in range(RISK_RETRIES):
                    code, out, err = run(["yt-dlp", *common, "--sleep-requests", "1.5",
                                          "--skip-download", "-j", f"https://www.bilibili.com/video/{bvid}"], 180)
                    worked = True
                    if code == 0 and out.strip():
                        info = json.loads(out.strip().splitlines()[-1])
                        info_path.write_text(json.dumps(info, ensure_ascii=False, indent=1), encoding="utf-8")
                        stat["meta_fetched"] += 1
                        risk_level, _ = 0, clear_backoff(state_file)
                        break
                    if is_risk(err):
                        risk_level += 1
                        until = save_backoff(state_file, risk_level, err.strip().splitlines()[-1][:200])
                        log(f"[{bvid}] 风控 {risk_level}/{RISK_RETRIES}，退避至 {until:%H:%M}")
                        if risk_level >= RISK_RETRIES:
                            log("连续风控，中止本轮；稍后重新运行即可续跑")
                            stat["failed"].append({"bvid": bvid, "stage": "meta", "error": "risk_control"})
                            aborted = True
                            break
                        time.sleep(max(1.0, (until - datetime.now()).total_seconds()))
                        continue
                    (d / "failed.json").write_text(json.dumps(
                        {"stage": "meta", "code": code, "error": err.strip()[-600:]}, ensure_ascii=False, indent=1), encoding="utf-8")
                    stat["failed"].append({"bvid": bvid, "stage": "meta", "error": err.strip().splitlines()[-1][:160] if err.strip() else f"exit {code}"})
                    log(f"[{bvid}] 元数据失败：{(err.strip().splitlines() or ['?'])[-1][:120]}")
                    break
                if risk_level >= RISK_RETRIES:
                    break

            # 2) 音频（仅窗口内）
            if info_path.exists():
                info = json.loads(info_path.read_text(encoding="utf-8"))
                upload = str(info.get("upload_date") or "")
                if args.since and upload and upload < args.since:
                    stat["out_of_window"] += 1
                elif audio_file(d):
                    stat["audio_cached"] += 1
                else:
                    for attempt in range(RISK_RETRIES):
                        code, out, err = run(["yt-dlp", *common, "--load-info-json", str(info_path),
                                              "-f", "bestaudio/best", "-o", str(d / "audio.%(ext)s")], 300)
                        worked = True
                        audio = audio_file(d)
                        if code == 0 and audio:
                            dur = probe_duration(audio)
                            if dur <= 0:
                                audio.unlink(missing_ok=True)
                                raise RuntimeError("音频时长为 0")
                            stat["audio_downloaded"] += 1
                            (d / "failed.json").unlink(missing_ok=True)
                            break
                        if is_risk(err):
                            risk_level += 1
                            until = save_backoff(state_file, risk_level, err.strip().splitlines()[-1][:200])
                            log(f"[{bvid}] 下载风控 {risk_level}/{RISK_RETRIES}，退避至 {until:%H:%M}")
                            if risk_level >= RISK_RETRIES:
                                log("连续风控，中止本轮；稍后重新运行即可续跑")
                                aborted = True
                                break
                            time.sleep(max(1.0, (until - datetime.now()).total_seconds()))
                            continue
                        (d / "failed.json").write_text(json.dumps(
                            {"stage": "audio", "code": code, "error": err.strip()[-600:]}, ensure_ascii=False, indent=1), encoding="utf-8")
                        stat["failed"].append({"bvid": bvid, "stage": "audio", "error": err.strip().splitlines()[-1][:160] if err.strip() else f"exit {code}"})
                        log(f"[{bvid}] 音频失败：{(err.strip().splitlines() or ['?'])[-1][:120]}")
                        break
                    if risk_level >= RISK_RETRIES:
                        break
        except subprocess.TimeoutExpired:
            stat["failed"].append({"bvid": bvid, "stage": "?", "error": "timeout"})
            log(f"[{bvid}] 超时")
        except Exception as e:  # 单条异常不中断整轮
            stat["failed"].append({"bvid": bvid, "stage": "?", "error": str(e)[:200]})
            log(f"[{bvid}] 异常：{e}")
        if worked:
            time.sleep(random.uniform(args.sleep_min, args.sleep_max))

    if not aborted:   # 整轮跑完（含中途单条失败）才算结束；被风控中止的不写标记
        finished_marker.parent.mkdir(parents=True, exist_ok=True)
        finished_marker.write_text("FINISHED " + datetime.now().isoformat(timespec="seconds"), encoding="utf-8")
    report_file.parent.mkdir(parents=True, exist_ok=True)
    stat["finished_at"] = datetime.now().isoformat(timespec="seconds")
    stat["list_total"] = len(videos)
    stat["aborted_by_risk_control"] = aborted
    report_file.write_text(json.dumps(stat, ensure_ascii=False, indent=1), encoding="utf-8")
    log(f"完成：处理 {stat['processed']} | 元数据新取 {stat['meta_fetched']} / 已有 {stat['meta_cached']} | "
        f"音频新下 {stat['audio_downloaded']} / 已有 {stat['audio_cached']} | 窗口外 {stat['out_of_window']} | "
        f"失败 {len(stat['failed'])}")
    for f in stat["failed"][:20]:
        log(f"  失败 {f['bvid']} [{f['stage']}] {f['error'][:100]}")
    if len(stat["failed"]) > 20:
        log(f"  ……共 {len(stat['failed'])} 条失败，完整清单见 {report_file}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
