# 交互音效

全部来自 Kenney 的 **Interface Sounds (1.0)**（CC0 1.0），原始页面：https://kenney.nl/assets/interface-sounds
源码镜像：https://github.com/Calinou/kenney-interface-sounds（`addons/kenney_interface_sounds/`）。

| 站内文件 | 原始文件 | 用途 | 处理 |
|---|---|---|---|
| `click.mp3` | `click_001.wav` | 切换模块、章节跳转 | ffmpeg 转单声道 44.1 kHz MP3 56 kbps |
| `select.mp3` | `select_002.wav` | 筛选、开关交互音效 | 同上 |
| `confirm.mp3` | `confirmation_001.wav` | 复制 SHA256 成功 | 同上（64 kbps） |
| `launch.mp3` | `maximize_001.wav` | 点击下载 | 同上（64 kbps） |

- 音频只在用户打开「声音」开关后，于对应操作时播放；默认静音，不预加载、不自动播放。
- CC0 不要求署名，这里保留来源与许可证便于核查。许可证全文见同目录 `LICENSE.txt`。
