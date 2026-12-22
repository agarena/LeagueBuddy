#!/usr/bin/env python3
"""重建「客户端」样张使用的本机素材（prototype/client/assets/local/，不入库）。

用法：
    python tools/prepare-client-demo-assets.py            # 补齐缺失文件
    python tools/prepare-client-demo-assets.py --force    # 全部重新生成
    python tools/prepare-client-demo-assets.py --only images       # 只做英雄/头像/原画
    python tools/prepare-client-demo-assets.py --only cdn          # 只下载段位/技能/装备图标
    python tools/prepare-client-demo-assets.py --only audio        # 只提取并转码音效与语音
    python tools/prepare-client-demo-assets.py --out .tmp/assets-check   # 输出到别的目录做验证

前置条件（仅开发期需要，样张运行时不依赖）：
    1. Windows 上安装并登录过英雄联盟客户端（默认 C:/WeGameApps/英雄联盟，可用 --client 修改）。
    2. 本项目应用至少启动并连接过一次客户端，userdata/Cache/lcu-assets/icons 里有头像缓存
       （默认读 release/current/...，可用 --cache 指定别的路径）。
    3. Python 3.10+，执行 pip install pillow league-tools==3.0.0；ffmpeg 在 PATH 中。
    4. 下载段位/技能/装备图标时需联网访问 CommunityDragon 与 Data Dragon。

素材清单见 tools/client-demo-assets.manifest.json：
    - 英雄头像：43 个来自仓库 public/champion-icons，阿卡丽(84) 来自本机缓存。
    - 玩家头像：12 个直接复制本机缓存，3 个由缓存 JPG 转 PNG。
    - 英雄原画：20 张来自本机缓存（JPG 重新压缩为 720p 比例宽图）。
    - 段位/技能/装备/分路/符文图标：来自官方 CDN（CommunityDragon / Data Dragon 16.24.1）。
    - 音效与英雄语音：从本机客户端 WAD 提取 OGG，经 ffmpeg 响度归一后转成 MP3。
"""
import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

for _stream in (sys.stdout, sys.stderr):
    if hasattr(_stream, "reconfigure"):
        try:
            _stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:  # noqa: BLE001
            pass

ROOT = Path(__file__).resolve().parent.parent
MANIFEST = json.loads((ROOT / "tools" / "client-demo-assets.manifest.json").read_text(encoding="utf-8"))
DEFAULT_OUT = ROOT / "prototype" / "client" / "assets" / "local"


def log(msg):
    print(msg, flush=True)


def ensure_dir(path):
    path.mkdir(parents=True, exist_ok=True)


def should_write(path, force):
    return force or not path.exists()


def build_images(out, cache_dir, force):
    repo_champs = ROOT / "public" / "champion-icons"
    counts = {"champions": 0, "profiles": 0, "splashes": 0}
    ensure_dir(out / "champions")
    ensure_dir(out / "profiles")
    ensure_dir(out / "splashes")

    # 1) 英雄头像
    for cid in MANIFEST["champions"]["fromRepo"]:
        src = repo_champs / f"{cid}.png"
        dst = out / "champions" / f"{cid}.png"
        if not should_write(dst, force):
            continue
        if not src.exists():
            log(f"  [跳过] 仓库里没有 public/champion-icons/{cid}.png")
            continue
        shutil.copyfile(src, dst)
        counts["champions"] += 1
    for cid, cache_name in MANIFEST["champions"]["fromCache"].items():
        src = cache_dir / cache_name
        dst = out / "champions" / f"{cid}.png"
        if not should_write(dst, force):
            continue
        if not src.exists():
            log(f"  [缺少] 缓存中没有阿卡丽头像 {cache_name}（需要先运行应用连接一次客户端）")
            continue
        shutil.copyfile(src, dst)
        counts["champions"] += 1

    # 2) 玩家头像：直接复制 + JPG 转 PNG
    for name, cache_name in MANIFEST["profiles"]["copyFromCache"].items():
        src = cache_dir / cache_name
        dst = out / "profiles" / name
        if not should_write(dst, force):
            continue
        if not src.exists():
            log(f"  [缺少] 缓存中没有头像 {cache_name}（{name}）")
            continue
        shutil.copyfile(src, dst)
        counts["profiles"] += 1

    jpg_profiles = MANIFEST["profiles"]["convertJpgFromCache"]
    if any(should_write(out / "profiles" / n, force) for n in jpg_profiles):
        try:
            from PIL import Image
        except ImportError:
            log("  [错误] 需要 Pillow：pip install pillow")
            return counts
        for name, cache_name in jpg_profiles.items():
            src = cache_dir / cache_name
            dst = out / "profiles" / name
            if not should_write(dst, force):
                continue
            if not src.exists():
                log(f"  [缺少] 缓存中没有头像 {cache_name}（{name}）")
                continue
            Image.open(src).convert("RGB").save(dst, "PNG", optimize=True)
            counts["profiles"] += 1

    # 3) 英雄原画（缓存 JPG 重新压缩，体积更小）
    pending = [(n, h) for n, h in MANIFEST["splashes"].items() if should_write(out / "splashes" / n, force)]
    if pending:
        try:
            from PIL import Image
        except ImportError:
            log("  [错误] 需要 Pillow：pip install pillow")
            return counts
        for name, cache_name in pending:
            src = cache_dir / cache_name
            dst = out / "splashes" / name
            if not src.exists():
                log(f"  [缺少] 缓存中没有原画 {cache_name}（{name}）")
                continue
            Image.open(src).convert("RGB").save(dst, "JPEG", quality=88, optimize=True)
            counts["splashes"] += 1

    log(f"  图片：英雄头像 {counts['champions']}、玩家头像 {counts['profiles']}、原画 {counts['splashes']} 已生成")
    return counts


def download(url, dst, force, retries=3):
    if not should_write(dst, force):
        return False
    ensure_dir(dst.parent)
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (LeagueBuddy demo asset fetch)"})
            with urllib.request.urlopen(req, timeout=30) as resp:
                data = resp.read()
            if len(data) < 100:
                raise ValueError("返回内容过小")
            dst.write_bytes(data)
            return True
        except Exception as err:  # noqa: BLE001
            if attempt == retries - 1:
                log(f"  [失败] {url} -> {err}")
                return False
            time.sleep(1.2 * (attempt + 1))
    return False


def build_cdn(out, force):
    ok = 0
    total = 0
    for tier, url in MANIFEST["ranks"].items():
        total += 1
        if download(url, out / "ranks" / tier, force):
            ok += 1
    for key, url in MANIFEST["spells"].items():
        total += 1
        if download(url, out / "spells" / f"{key}.png", force):
            ok += 1
    for item_id, url in MANIFEST["items"].items():
        total += 1
        if download(url, out / "items" / f"{item_id}.png", force):
            ok += 1
    for role, url in MANIFEST.get("roles", {}).items():
        total += 1
        if download(url, out / "roles" / f"{role}.svg", force):
            ok += 1
    for rune, url in MANIFEST.get("runes", {}).items():
        total += 1
        if download(url, out / "runes" / f"{rune}.png", force):
            ok += 1
    for tree, url in MANIFEST.get("runeTrees", {}).items():
        total += 1
        if download(url, out / "runes" / f"{tree}.png", force):
            ok += 1
    log(f"  CDN 图标：本次下载 {ok} 个（共 {total} 个）")


def build_audio(out, client_dir, force):
    try:
        from league_tools import WAD
    except ImportError:
        log("  [错误] 需要 league-tools：pip install league-tools==3.0.0")
        return
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        log("  [错误] PATH 里找不到 ffmpeg")
        return
    plugins = client_dir / "LeagueClient" / "Plugins"
    if not plugins.exists():
        log(f"  [错误] 找不到客户端插件目录：{plugins}（用 --client 指定英雄联盟安装目录）")
        return
    ensure_dir(out / "audio")
    made = 0
    wad_cache = {}
    with tempfile.TemporaryDirectory(prefix="lb-audio-") as tmp:
        tmp_path = Path(tmp)
        for cue, meta in MANIFEST["audio"].items():
            dst = out / "audio" / f"{cue}.mp3"
            if not should_write(dst, force):
                continue
            wad_file = plugins / meta["wad"]
            if not wad_file.exists():
                log(f"  [缺少] 找不到 WAD：{wad_file}")
                continue
            if meta["wad"] not in wad_cache:
                wad_cache[meta["wad"]] = WAD(str(wad_file))
            wad = wad_cache[meta["wad"]]
            raw_dir = tmp_path / cue
            ensure_dir(raw_dir)
            try:
                paths = wad.extract([meta["path"]], str(raw_dir))
            except Exception as err:  # noqa: BLE001
                log(f"  [失败] 提取 {cue}：{err}")
                continue
            extracted = paths[0] if paths else None
            if not extracted or not Path(extracted).exists():
                log(f"  [失败] WAD 中没有 {meta['path']}（{cue}）")
                continue
            cmd = [
                ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
                "-i", str(extracted),
                "-af", "loudnorm=I=-16:TP=-1.5:LRA=11",
                "-ac", "1", "-ar", "44100",
                "-codec:a", "libmp3lame", "-q:a", "4",
                str(dst),
            ]
            res = subprocess.run(cmd, capture_output=True, text=True)
            if res.returncode != 0:
                log(f"  [失败] 转码 {cue}：{res.stderr.strip()[:200]}")
                continue
            made += 1
        for wad in wad_cache.values():
            try:
                wad.close()
            except Exception:  # noqa: BLE001
                pass
    log(f"  音频：本次生成 {made} 个 MP3（共 {len(MANIFEST['audio'])} 个提示音/语音）")


def count_files(out):
    total = 0
    for sub in ("champions", "profiles", "splashes", "ranks", "spells", "items", "roles", "runes", "audio"):
        d = out / sub
        if d.exists():
            total += sum(1 for p in d.iterdir() if p.is_file())
    return total


def main():
    defaults = MANIFEST["defaults"]
    ap = argparse.ArgumentParser(description="重建客户端样张的本机素材")
    ap.add_argument("--out", default=str(DEFAULT_OUT), help="输出目录（默认 prototype/client/assets/local）")
    ap.add_argument("--client", default=defaults["lcuClient"], help="英雄联盟安装目录")
    ap.add_argument("--cache", default=str(ROOT / defaults["lcuCache"]), help="lcu-assets/icons 缓存目录")
    ap.add_argument("--only", choices=["images", "cdn", "audio"], help="只生成某一类素材")
    ap.add_argument("--force", action="store_true", help="覆盖已有文件（默认只补齐缺失）")
    args = ap.parse_args()

    out = Path(args.out)
    if not out.is_absolute():
        out = (ROOT / out).resolve()
    cache_dir = Path(args.cache)
    log(f"输出目录：{out}")
    if args.only in (None, "images"):
        log("\n[1/3] 英雄头像、玩家头像、英雄原画（来自仓库与本机缓存）")
        if not args.only and not cache_dir.exists():
            log(f"  [提示] 缓存目录不存在：{cache_dir}")
        build_images(out, cache_dir, args.force)
    if args.only in (None, "cdn"):
        log("\n[2/3] 段位、召唤师技能、装备图标（官方 CDN）")
        build_cdn(out, args.force)
    if args.only in (None, "audio"):
        log("\n[3/3] 客户端提示音与英雄语音（本机 WAD -> MP3）")
        build_audio(out, Path(args.client), args.force)
    log(f"\n完成：{out} 现有素材文件 {count_files(out)} 个。")
    log("校验样张：node prototype/client/validate-data.mjs")
    return 0


if __name__ == "__main__":
    sys.exit(main())
