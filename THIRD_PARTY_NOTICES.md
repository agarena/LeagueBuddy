# Third-Party Notices

## Website download page (`site/`)

The static download page bundles the following third-party assets; icons are original inline SVGs authored for this page.

- **Barlow Condensed** (weights 700 and 800, Latin WOFF2 subset), Copyright 2017 The Barlow Project Authors (https://github.com/jpt/barlow), SIL Open Font License 1.1. Source package: `@fontsource/barlow-condensed@5.3.1`. Files: `site/assets/fonts/barlow-condensed-{700,800}.woff2`.
- **Noto Sans SC** (variable font, subsetted with fontTools `pyftsubset` for the page's own copy), Copyright 2014-2021 Adobe (http://www.adobe.com/), with Reserved Font Name 'Source', SIL Open Font License 1.1. Source: Noto Sans SC variable font version 2.04 (https://github.com/notofonts/noto-cjk). File: `site/assets/fonts/noto-sans-sc-subset.woff2`.
- The full SIL Open Font License text and copyright notices for both fonts are in `site/assets/fonts/OFL.txt`; subsetting notes are in `site/assets/fonts/README.md`.
- **Kenney Interface Sounds 1.0**, created/distributed by Kenney (https://kenney.nl/assets/interface-sounds), CC0 1.0. Four short cues are converted to mono MP3: `site/assets/audio/{click,select,confirm,launch}.mp3`. License text and source mapping are in `site/assets/audio/LICENSE.txt` and `site/assets/audio/README.md`.

## Demo champion portraits (`public/loot-avatars/`)

- Only used by the offline demo (`?mock=1`) and UI checks; the real application loads champion portraits from the user's local League client.
- Portrait images were fetched from CommunityDragon (https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/champion-icons/), Riot's community asset mirror.
- League of Legends and all related assets are trademarks or registered trademarks of Riot Games, Inc. This project is not endorsed by Riot Games.

## League Akari selected modules

- Project: https://github.com/LeagueAkari/LeagueAkari
- Vendored commit: `def10653d491959597f41e06c6e9b4fd7a227646`
- Copyright (c) 2026 Hanxven
- License: MIT (full text below and in `vendor/league-akari/LICENSE`)
- Source root: `vendor/league-akari/`

Selected source files are copied from the pinned commit. The SGP match-history
HTTP client and types, pure match-history adapters/predicates/analysis and
relationship analysis, LCU chat API/types, in-game send executor, and Windows
Node-API/C++17 input addon sources are included. Vue, Pinia, MobX, Naive UI, and
the Akari Shard framework are not vendored or bundled.

Integration-only additions/adaptations:

- `vendor/league-akari/src/{sgp-entry,analysis-entry}.ts`: bundle entry barrels.
- `vendor/league-akari/src/main/native/input-only.ts`: exposes only the input
  addon; requiring it does not install a keyboard hook.
- `native/win32-x64/binding.gyp`: the tools target is omitted because tools
  sources are outside this task's minimal input-only scope.
- `native/win32-x64/scripts/build.js`: TypeScript emit is omitted; the compiled
  `.node` is also copied beside the generated `core/vendor/akari/native-types.js`.
- `native/win32-x64/package.json`: exports only the input binding.
- `src/shared/constants/common.ts`: unused Akari API URL re-exports are removed
  to avoid pulling in the Akari Shard framework; `EMPTY_PUUID` is unchanged.
- `src/main/shards/in-game-send/{context,send-executor}.ts`: in-game sending is
  delegated to an injected safety gate and no longer types messages character by
  character; sending fails closed when the gate is absent.
- `native/win32-x64/src/input/input.cc`: adds low-level mouse button tracking,
  filters this addon's injected events, tags `SendInput` events, and exposes a
  foreground-process query.
- `native/win32-x64/lib/{bindings,input/index}.ts`: declares and wraps the
  foreground-process query.

The generated CommonJS bundles are in `core/vendor/akari/`. Their `UPSTREAM.json`
records the exact entry points and commit.

## Kotone (琴音) in-game send and voice settings

- Project: https://github.com/l1veIn/kotone
- License: MIT (full text below).
- Reference: the in-game chat send sequence (global input lock, send window
  that swallows stray keys, waiting for modifiers to release, Unicode typing
  or clipboard paste transaction, foreground check, 65 ms line interval, no
  retry) and voice input settings (speech modes, hold-to-talk hotkey,
  hotwords, blocklist, recognition records) are adapted to this project's
  Electron main-process and native Win32 input module. No Tauri/Rust shell or
  Kotone source files are bundled.
- Local data files derived in structure from Kotone's starter lists:
  `data/voice-hotwords.txt` (League of Legends champion/item names and
  terms) and `data/voice-blocklist.csv` (friendly mask list).

## Game data sources

- Riot Data Dragon 16.24.1 zh_CN (https://developer.riotgames.com/docs/lol#data-dragon):
  champion real names and item panel stats/prices in `data/champion-names.json`,
  `data/item-stats.json`. League of Legends assets are trademarks of Riot Games.
- OP.GG public champion statistics (KR, `https://lol-api-champion.op.gg/`):
  cached locally for 12 hours under user data; no bulk redistribution.

## Local speech recognition

- Runtime: `sherpa-onnx-node` 2.0.4 and its Windows x64 package
  `sherpa-onnx-win-x64` 2.0.4, https://github.com/k2-fsa/sherpa-onnx
  (Apache-2.0).
- Model: `sherpa-onnx-x-asr-480ms-streaming-zipformer-transducer-zh-en-punct-int8-2026-06-05`, int8 variant, Apache-2.0.
- Provenance, original filenames, source revision, official release URL and SHA-256:
  `resources/models/asr-zh/MODEL.json`.
- License text for the runtime and model: `resources/models/asr-zh/LICENSE-2.0.txt`.
- Audio is processed locally by default. Optional online providers upload only the active recording when explicitly selected.

## ws

- Project: ws, https://github.com/websockets/ws
- Copyright (c) 2011 Einar Otto Stangvik
- Copyright (c) 2013 Arnout Kazemier and contributors
- Copyright (c) 2016 Luigi Pinca and contributors
- License: MIT License (full text below).
- ws is used for optional online speech-recognition WebSocket connections.

## Chart.js

- Project: Chart.js 4.4.7, https://github.com/chartjs/Chart.js
- Copyright (c) 2014-2024 Chart.js Contributors
- License: MIT License (full text below).
- Chart.js is bundled into the renderer by Vite; no local source modifications are made.

## axios

- Project: axios, https://github.com/axios/axios
- Copyright (c) 2014-present Matt Zabriskie & Collaborators
- License: MIT License (full text below).
- axios is bundled into the renderer by Vite; no local source modifications are made.

## React and ReactDOM

- Projects: React and ReactDOM, https://github.com/facebook/react
- Copyright (c) Facebook, Inc. and its affiliates.
- License: MIT License (full text below).
- React and ReactDOM are bundled into the renderer by Vite; no local source modifications are made.

## react-chartjs-2

- Project: react-chartjs-2, https://github.com/reactchartjs/react-chartjs-2
- Copyright 2020 Jeremy Ayerst
- License: MIT License (full text below).
- react-chartjs-2 is bundled into the renderer by Vite; no local source modifications are made.

## chartjs-chart-matrix

- Project: chartjs-chart-matrix, https://github.com/kurkle/chartjs-chart-matrix
- Copyright (c) 2019-2021 Jukka Kurkela
- License: MIT License (full text below).
- chartjs-chart-matrix is bundled into the renderer by Vite; no local source modifications are made.

## Electron

- Project: Electron, https://github.com/electron/electron
- Copyright (c) Electron contributors
- Copyright (c) 2013-2020 GitHub Inc.
- License: MIT License (full text below).
- Electron is distributed as the desktop runtime; no local source modifications are made.

## Brand icon

- Project: Coolicons, https://github.com/krystonschwarze/coolicons
- Copyright (c) Kryston Schwarze
- License: MIT License (full text below).
- Only the `dog` outline glyph geometry is reused as the app logo and the in-app
  brand mark (`build/icon.svg`, `src/components/BrandLogo.jsx`); no icon font or
  runtime package is bundled.

## MIT License texts

### Kotone

MIT License

Copyright (c) l1veIn

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

### Coolicons

MIT License

Copyright (c) Kryston Schwarze

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

### League Akari

MIT License

Copyright (c) 2026 Hanxven

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

### axios

The MIT License (MIT)

Copyright (c) 2014-present Matt Zabriskie & Collaborators

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

### React and ReactDOM

MIT License

Copyright (c) Facebook, Inc. and its affiliates.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

### react-chartjs-2

The MIT License (MIT)

Copyright 2020 Jeremy Ayerst

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

### chartjs-chart-matrix

MIT License

Copyright (c) 2019-2021 Jukka Kurkela

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

### Electron

MIT License

Copyright (c) Electron contributors
Copyright (c) 2013-2020 GitHub Inc.

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
"Software"), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE
LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION
OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION
WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

### Chart.js

The MIT License (MIT)

Copyright (c) 2014-2024 Chart.js Contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

### ws

Copyright (c) 2011 Einar Otto Stangvik <einaros@gmail.com>
Copyright (c) 2013 Arnout Kazemier and contributors
Copyright (c) 2016 Luigi Pinca and contributors

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies
of the Software, and to permit persons to whom the Software is furnished to do
so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS
FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
