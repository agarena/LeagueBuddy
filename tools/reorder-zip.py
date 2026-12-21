#!/usr/bin/env python3
"""Reorder portable zip entries for stable WAF-friendly publishing.

Rules:
- Non-PE files keep original order and come first.
- .exe/.dll/.node files go last, sorted by path slash depth ascending (deeper last).
- Every entry sets the UTF-8 filename flag (0x800).
- Contents are verified byte-for-byte before replacing the output.
"""
import argparse
import hashlib
import os
import sys
import zipfile

PE_EXTS = {'.exe', '.dll', '.node'}


class Utf8ZipInfo(zipfile.ZipInfo):
    def _encodeFilenameFlags(self):
        try:
            encoded = self.filename.encode('ascii')
        except UnicodeEncodeError:
            encoded = self.filename.encode('utf-8')
        return encoded, self.flag_bits | 0x800


def is_safe_name(name):
    if not name or '\x00' in name:
        return False
    if name.startswith('/') or '\\' in name:
        return False
    if ':' in name:
        return False
    parts = name.split('/')
    for part in parts:
        if part == '..':
            return False
    return True


def is_pe(info):
    if info.is_dir():
        return False
    _, ext = os.path.splitext(info.filename)
    return ext.lower() in PE_EXTS


def sort_key(item):
    index, info = item
    if not is_pe(info):
        return (0, 0, index)
    depth = info.filename.count('/')
    return (1, depth, index)


def entry_digest(zf, info):
    h = hashlib.sha256()
    with zf.open(info, 'r') as f:
        while True:
            chunk = f.read(1024 * 1024)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def reorder_zip(src_path, dst_path):
    if not os.path.isfile(src_path):
        raise ValueError('找不到输入压缩包：' + src_path)
    tmp_path = dst_path + '.tmp-' + str(os.getpid())
    meta = None
    with zipfile.ZipFile(src_path, 'r') as zin:
        infos = zin.infolist()
        if not infos:
            raise ValueError('压缩包为空')
        seen = set()
        for info in infos:
            if not is_safe_name(info.filename):
                raise ValueError('压缩包包含不安全路径：' + repr(info.filename))
            if info.filename in seen:
                raise ValueError('压缩包包含重复条目：' + info.filename)
            seen.add(info.filename)
            if info.filename.lower().startswith('__macosx/') or '/.ds_store' in info.filename.lower():
                raise ValueError('压缩包包含系统杂项：' + info.filename)

        before = {info.filename: entry_digest(zin, info) for info in infos}
        ordered = [info for _, info in sorted(enumerate(infos), key=sort_key)]

        try:
            with zipfile.ZipFile(tmp_path, 'w', allowZip64=True) as zout:
                for old in ordered:
                    new = Utf8ZipInfo(old.filename, old.date_time)
                    new.compress_type = zipfile.ZIP_DEFLATED
                    new.compress_level = 9
                    new.external_attr = old.external_attr
                    new.create_system = old.create_system
                    new.comment = old.comment
                    if old.is_dir():
                        zout.writestr(new, b'')
                        continue
                    with zin.open(old, 'r') as reader:
                        with zout.open(new, 'w') as writer:
                            while True:
                                chunk = reader.read(1024 * 1024)
                                if not chunk:
                                    break
                                writer.write(chunk)

            with zipfile.ZipFile(tmp_path, 'r') as check:
                out_infos = check.infolist()
                if [i.filename for i in out_infos] != [i.filename for i in ordered]:
                    raise ValueError('重排后条目顺序校验失败')
                after = {info.filename: entry_digest(check, info) for info in out_infos}
                if after != before:
                    raise ValueError('重排后文件内容校验失败')
                for info in out_infos:
                    if not (info.flag_bits & 0x800):
                        raise ValueError('重排后 UTF-8 标记缺失：' + info.filename)

        except Exception:
            if os.path.exists(tmp_path):
                try:
                    os.remove(tmp_path)
                except OSError:
                    pass
            raise

        total = len(ordered)
        pe_count = sum(1 for info in ordered if is_pe(info))
        meta = {
            'path': dst_path,
            'entries': total,
            'non_pe': total - pe_count,
            'pe': pe_count,
        }
    try:
        os.replace(tmp_path, dst_path)
    except Exception:
        if os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except OSError:
                pass
        raise
    return meta


def main(argv=None):
    try:
        sys.stdout.reconfigure(encoding='utf-8')
        sys.stderr.reconfigure(encoding='utf-8')
    except Exception:
        pass
    parser = argparse.ArgumentParser(description='按发布规则重排 LeagueBuddy 便携版 zip 条目')
    parser.add_argument('input', help='输入 zip 路径')
    parser.add_argument('output', nargs='?', help='输出 zip 路径（省略时原地替换）')
    args = parser.parse_args(argv)
    src = os.path.abspath(args.input)
    dst = os.path.abspath(args.output or args.input)
    try:
        meta = reorder_zip(src, dst)
    except Exception as exc:
        print('[reorder] 失败：' + str(exc), file=sys.stderr)
        return 1
    size = os.path.getsize(dst)
    h = hashlib.sha256()
    with open(dst, 'rb') as f:
        while True:
            chunk = f.read(1024 * 1024)
            if not chunk:
                break
            h.update(chunk)
    digest = h.hexdigest().upper()
    print('reordered=' + meta['path'])
    print('entries=%d (non_pe=%d, pe=%d)' % (meta['entries'], meta['non_pe'], meta['pe']))
    print('size=%d' % size)
    print('sha256=' + digest)
    return 0


if __name__ == '__main__':
    sys.exit(main())
