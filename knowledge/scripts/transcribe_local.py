#!/usr/bin/env python3
"""本地转写音频（faster-whisper，优先显卡，失败回退 CPU），带资源保护。

- 输入：媒体根目录下每条视频一个子目录（audio.*）。
- 输出：同目录 transcript.json，含逐句时间戳。
- 可断点续跑：已有 transcript.json 的条目跳过。
- 资源保护：内存或 CPU 占用超过阈值时停下并释放模型，降下来后自动继续。
- 不访问网络：模型只用本机已缓存的。

用法：
    python -I scripts/transcribe_local.py --media media --list data/up_videos.jsonl --model medium --loop
    python -I scripts/transcribe_local.py --media out/scout --model small --force     # 对照测试
"""
from __future__ import annotations

import argparse
import gc
import json
import site
import sys
import time
from datetime import datetime
from pathlib import Path


def log(msg: str) -> None:
    print(f"[{datetime.now():%H:%M:%S}] {msg}", flush=True)


def audio_file(d: Path) -> Path | None:
    for name in ("audio.m4a", "audio.mp4", "audio.webm", "audio.opus", "audio.mp3"):
        if (d / name).exists() and (d / name).stat().st_size > 0:
            return d / name
    return None


_DLL_HANDLES: list = []   # 必须持有：os.add_dll_directory 返回的句柄一旦被回收，登记的目录立即失效


def default_dll_dirs() -> list[str]:
    """pip 安装的 nvidia 运行库（cuBLAS / cuDNN / CUDA 运行时等）所在目录。"""
    out = []
    for base in site.getsitepackages():
        root = Path(base) / "nvidia"
        if root.is_dir():
            out += [str(p) for p in sorted(root.glob("*/bin")) if p.is_dir()]
    return out


def ensure_cuda_path() -> None:
    """ctranslate2 加载 cuBLAS 时不走 os.add_dll_directory，只认进程启动时的 PATH。
    把运行库目录加进 PATH 后重启自身（只重启一次）。"""
    import os
    if os.environ.get("SGE_CUDA_PATH_PATCHED"):
        return
    dirs = default_dll_dirs()
    if not dirs or all(d in os.environ.get("PATH", "") for d in dirs):
        return
    os.environ["PATH"] = os.pathsep.join(dirs + [os.environ.get("PATH", "")])
    os.environ["SGE_CUDA_PATH_PATCHED"] = "1"
    flags = (["-I"] if sys.flags.isolated else []) + (["-X", "utf8"] if sys.flags.utf8_mode else [])
    os.execv(sys.executable, [sys.executable, *flags, *sys.argv])


def load_model(model_name: str, device: str, dll_dirs: list[str], compute: str, threads: int):
    import os
    for p in dll_dirs:
        if p and Path(p).is_dir():
            _DLL_HANDLES.append(os.add_dll_directory(p))
    from faster_whisper import WhisperModel
    return WhisperModel(model_name, device=device, compute_type=compute, cpu_threads=threads,
                        num_workers=1, local_files_only=True)


def resources() -> tuple[float, float]:
    """返回 (内存占用%, CPU 占用%)，均为全系统口径。"""
    import psutil
    vm = psutil.virtual_memory().percent
    cpu = psutil.cpu_percent(interval=1.0)
    return vm, cpu


def load_order(list_path: Path | None, media: Path) -> list[str]:
    if list_path and list_path.exists():
        rows = [json.loads(l) for l in list_path.read_text(encoding="utf-8").splitlines() if l.strip()]
        return [r["bvid"] for r in rows]
    return sorted(p.name for p in media.iterdir() if p.is_dir() and not p.name.startswith("_"))


def claim_taken(d: Path, me: str) -> bool:
    """别的转写通道（云端批处理）已认领该条则跳过；认领 30 分钟后视为过期。"""
    f = d / ".claim"
    if not f.exists():
        return False
    try:
        age = time.time() - f.stat().st_mtime
        return age < 1800 and f.read_text(encoding="utf-8").strip() != me
    except OSError:
        return False


def main() -> int:
    ensure_cuda_path()
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--media", required=True, help="媒体根目录")
    ap.add_argument("--list", default="", help="投稿清单 jsonl，决定处理顺序")
    ap.add_argument("--model", default="medium", help="faster-whisper 模型：small/medium/large-v3")
    ap.add_argument("--device", default="auto", help="auto / cuda / cpu")
    ap.add_argument("--dll-dir", action="append", default=[], help="额外 DLL 目录（默认自动找 pip 的 nvidia 运行库）")
    ap.add_argument("--threads", type=int, default=4, help="CPU 线程数（VAD、特征提取、CPU 回退时用）")
    ap.add_argument("--force", action="store_true", help="忽略已有 transcript.json 重新转写")
    ap.add_argument("--max", type=int, default=0, help="本次运行最多转写多少条（0 = 不限）")
    ap.add_argument("--pick", default="1:0", help="只处理清单序号模 N 余 K 的条目，写作 N:K；1:0 = 全部")
    ap.add_argument("--mem-limit", type=float, default=90.0, help="内存占用超过该百分比即暂停")
    ap.add_argument("--cpu-limit", type=float, default=90.0, help="CPU 占用超过该百分比即暂停")
    ap.add_argument("--mem-start", type=float, default=85.0, help="启动/恢复要求的内存占用上限（留余量防抖）")
    ap.add_argument("--loop", action="store_true", help="跟随模式：没有待处理条目时等待新音频，直到下载结束")
    ap.add_argument("--done-marker", default="", help="该文件出现 FINISHED 标记即视为下载结束，跟随模式退出")
    ap.add_argument("--stop-file", default="", help="该文件出现即退出")
    args = ap.parse_args()

    media = Path(args.media)
    state_dir = media / "_state"
    state_dir.mkdir(parents=True, exist_ok=True)
    stop_file = Path(args.stop_file) if args.stop_file else state_dir / "stop_local"
    done_marker = Path(args.done_marker) if args.done_marker else None
    dll_dirs = args.dll_dir or default_dll_dirs()
    n, k = (int(x) for x in args.pick.split(":"))
    order = load_order(Path(args.list) if args.list else None, media)
    pos = {b: i for i, b in enumerate(order)}
    me = "local"

    def downloader_finished() -> bool:
        return bool(done_marker and done_marker.exists() and "FINISHED" in done_marker.read_text(encoding="utf-8", errors="replace"))

    def over_limit(starting: bool) -> tuple[bool, float, float]:
        vm, cpu = resources()
        mem_cap = args.mem_start if starting else args.mem_limit
        return (vm > mem_cap or cpu > args.cpu_limit), vm, cpu

    def pending() -> list[Path]:
        out = []
        for bvid in order:
            i = pos[bvid]
            if i % n != k:
                continue
            d = media / bvid
            audio = audio_file(d)
            if audio is None or claim_taken(d, me):
                continue
            t = d / "transcript.json"
            if t.exists() and not args.force:
                try:
                    if json.loads(t.read_text(encoding="utf-8")).get("segments"):
                        continue    # 已有任意来源的转写（本地或云端）即跳过，不覆盖
                except (OSError, json.JSONDecodeError):
                    pass
            out.append(d)
        return out

    device = args.device
    if device == "auto":
        try:
            import ctranslate2
            device = "cuda" if ctranslate2.get_cuda_device_count() > 0 else "cpu"
        except Exception:
            device = "cpu"
    log(f"模型 {args.model} | 设备 {device} | 分工 pick={args.pick} | 资源阈值 内存 {args.mem_limit:.0f}% / CPU {args.cpu_limit:.0f}%（启动要求内存 ≤ {args.mem_start:.0f}%）")

    model, model_device = None, None
    waiting_logged = False
    done_total = 0
    while True:
        if stop_file.exists():
            log("检测到停止文件，退出")
            return 0
        # 模型未加载时按启动线判断（留余量）；已加载后只看 90% 硬线，避免在阈值附近反复卸载重载
        blocked, vm, cpu = over_limit(starting=(model is None))
        if blocked:
            if model is not None:
                log(f"资源超限（内存 {vm:.0f}% / CPU {cpu:.0f}%），释放模型并暂停")
                model, model_device = None, None
                gc.collect()
            if not waiting_logged:
                log(f"资源未达标（内存 {vm:.0f}% / CPU {cpu:.0f}%），等待中，每 30 秒复查")
                waiting_logged = True
            time.sleep(30)
            continue
        waiting_logged = False
        todo = pending()
        if not todo:
            if downloader_finished() or not args.loop:
                break
            if model is not None:   # 空闲时释放模型，把内存让出来
                model, model_device = None, None
                gc.collect()
            time.sleep(30)
            continue
        if model is None:
            use = device
            compute = "float16" if use == "cuda" else "int8"
            try:
                model = load_model(args.model, use, dll_dirs, compute, args.threads)
                model_device = use
                log(f"模型已加载到 {use}（{compute}）")
            except Exception as e:
                if use == "cuda":
                    log(f"cuda 初始化失败（{str(e)[:140]}），回退 CPU")
                    model = load_model(args.model, "cpu", dll_dirs, "int8", args.threads)
                    model_device = "cpu"
                else:
                    raise
        blocked, vm, cpu = over_limit(starting=False)
        if blocked:
            continue    # 下一轮循环会释放模型并进入等待
        d = todo[0]
        audio = audio_file(d)
        (d / ".claim").write_text(me, encoding="utf-8")
        t0 = time.time()
        try:
            segments, info = model.transcribe(str(audio), language="zh", beam_size=5, vad_filter=True,
                                              initial_prompt="以下是英雄联盟游戏机制的普通话讲解。")
            segs = [{"start": round(s.start, 2), "end": round(s.end, 2), "text": s.text.strip()} for s in segments]
            text = "".join(s["text"] for s in segs)
            (d / "transcript.json").write_text(json.dumps({
                "provider": "faster-whisper", "model": args.model, "device": model_device,
                "language": info.language, "language_probability": round(info.language_probability, 4),
                "audio_duration_seconds": round(info.duration, 2), "source_media": audio.name,
                "text": text, "segment_count": len(segs), "segments": segs,
                "transcribed_at": datetime.now().isoformat(timespec="seconds"),
            }, ensure_ascii=False, indent=1), encoding="utf-8")
            done_total += 1
            (d / ".claim").unlink(missing_ok=True)
            log(f"[{d.name}] {info.duration:.0f}s → {len(segs)} 句，{time.time() - t0:.1f}s | 已完成 {done_total} 条 | 剩余 {len(todo) - 1}")
        except Exception as e:
            (d / ".claim").unlink(missing_ok=True)
            log(f"[{d.name}] 转写失败：{str(e)[:200]}")
            (d / "transcript_failed.json").write_text(json.dumps(
                {"provider": "faster-whisper", "error": str(e)[:300], "at": datetime.now().isoformat(timespec="seconds")},
                ensure_ascii=False, indent=1), encoding="utf-8")
            if any(k in str(e).lower() for k in ("cublas", "cudnn", "cudart", "cuda")):
                log("显卡运行库加载失败，继续重试只会逐条失败；本进程退出，请用 --dll-dir 指定运行库目录后重启")
                return 5
        if args.max and done_total >= args.max:
            break
    log(f"本地转写结束：本次完成 {done_total} 条")
    return 0


if __name__ == "__main__":
    sys.exit(main())
