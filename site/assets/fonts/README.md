# 站内字体

- `barlow-condensed-{700,800}.woff2`：Barlow Condensed 拉丁子集，来自 `@fontsource/barlow-condensed@5.3.1`（SIL OFL 1.1）。
- `noto-sans-sc-subset.woff2`：Noto Sans SC 可变字体子集（wght 100–900），由系统字体 `NotoSansSC-VF.ttf`（2.04）按页面实际用字裁剪，SIL OFL 1.1。
- `OFL.txt`：两套字体的版权声明与完整 SIL OFL 1.1 文本。

修改 `site/index.html` 或 `site/assets/js/site.js` 的文案后，如出现新汉字且系统没有安装 Noto Sans SC，可重新生成子集（不影响回退到系统字体）：

```python
from pathlib import Path
from fontTools import subset
enc = 'utf-8'
chars = set(Path('site/index.html').read_text(encoding=enc) + Path('site/assets/js/site.js').read_text(encoding=enc))
chars.update(chr(c) for c in range(0x20, 0x7f))
chars.update('，。、；：？！「」『』（）《》【】“”‘’—…·×→↗◆©−')
text = ''.join(sorted(c for c in chars if c.isprintable() and not c.isspace()))
Path('.tmp/noto-chars.txt').write_text(text, encoding=enc)
subset.main([r'C:\Windows\Fonts\NotoSansSC-VF.ttf', '--text-file=.tmp/noto-chars.txt',
             '--output-file=site/assets/fonts/noto-sans-sc-subset.woff2',
             '--flavor=woff2', '--layout-features=*', '--no-hinting', '--desubroutinize'])
```
