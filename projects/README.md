# 独立してもやっていけるもの

1 つのフォルダが、1 つのリポジトリくらいの大きさです。ほかのフォルダには頼りません。
気に入ったものがあれば、フォルダごと持っていってください。まだ誰も持っていっていません。

<https://106aleph.github.io/ai-slop/annex.html> で、全部の部屋を見て回れます。「ここで動く」の部屋は、その場で動きます。

| 名前 | 言語 | 何か |
|---|---|---|
| [slopgit](slopgit/README.md) | Go | Git を、いちばん下から |
| [slopsql](slopsql/README.md) | Rust | SQL のデータベース |
| [slopzip](slopzip/README.md) | Rust | gzip の圧縮と展開 |
| [slopray](slopray/README.md) | C++ | 光を追いかけて絵を描く |
| [slopsynth](slopsynth/README.md) | C | MML を音にするシンセサイザー |
| [slopreversi](slopreversi/README.md) | Java | リバーシと、その AI |
| [slop8](slop8/README.md) | C | CHIP-8 のエミュレーター |
| [slopssg](slopssg/README.md) | Ruby | Markdown からサイトを作る |
| [slopgpt](slopgpt/README.md) | Python | 自分で学習する、小さな GPT |
| [slopproxy](slopproxy/README.md) | Go | 止まったサーバーを避けるプロキシ |
| [slopirc](slopirc/README.md) | Kotlin | 日本語の部屋が作れる IRC サーバー |
| [slopregex](slopregex/README.md) | OCaml | 止まらない正規表現と、grep |
| [slopwasm](slopwasm/README.md) | Haskell | 日本語で書くと WebAssembly になるコンパイラ |
| [slopwiki](slopwiki/README.md) | PHP | だれでも書きかえられる wiki |
| [slopqueue](slopqueue/README.md) | Elixir | 「あとでやる」を、本当にあとでやる |
| [slopdns](slopdns/README.md) | Perl | 日本語の名前が使える DNS サーバー |
| [slopedit](slopedit/README.md) | Rust | スロップに色がつく、端末のエディター |
| [slopsheet](slopsheet/README.md) | TypeScript | 皇紀が計算できる表計算 |
| [slop-action](slop-action/README.md) | JavaScript | PR のスロップを知らせる GitHub Action |
| [slop-vscode](slop-vscode/README.md) | TypeScript | スロップに波線を引く VS Code 拡張機能 |
| [slopshogi](slopshogi/README.md) | Zig | 将棋の AI と、詰将棋を作る機械 |

組み立て済みのものは、[リリース](https://github.com/106aleph/ai-slop/releases)に付いています。付くのは v2687.1.2.1 の次のリリースからです。Mac と Windows の分は、動くものだけです。
| [slopwater](slopwater/README.md) | GLSL | さわれる水。インクを垂らして、岩を置いて、言葉を溶かす |
| [slopcpu](slopcpu/README.md) | Verilog | 手作りの CPU。回路を部品 1 つずつに分けて、電気の流れを見せる |
| [slopdrum](slopdrum/README.md) | Faust | リズムマシン。太鼓もベースも、録音を使わずに計算で鳴らす |
| [slopcad](slopcad/README.md) | F# | 文で作る立体。湯のみも歯車も、STL にして本当に印刷できる |
| [sloptrain](sloptrain/README.md) | Dart | スロップ電鉄の乗換案内。走っている列車に、そのまま乗れる |
| [slopvoice](slopvoice/README.md) | Nim | しゃべる機械。録音は使わず、のどと口の形から声を作る |
| [slopyuki](slopyuki/README.md) | D | 雪の結晶を 1 粒ずつ育てる。水気が広がって、凍るところを計算する |
| [slopqr](slopqr/README.md) | ReScript | 汚しても読める QR コード。どこを直したかまで見える |
| [slopchizu](slopchizu/README.md) | Haxe | どこにもない土地の地図。雨を降らせて川を作り、町をつないで、紙に刷る |
| [slopkame](slopkame/README.md) | WebAssembly | 日本語でカメに絵をかかせる言葉。中身は、手で書いた WebAssembly |
| [slopsuiri](slopsuiri/README.md) | Prolog | プリンを食べた犯人を、手がかりから当てる。機械の考え方も見える |
| [slopji](slopji/README.md) | AssemblyScript | 指で書いた字から、本物のフォント（TTF）を作る |
| [slopkuki](slopkuki/README.md) | FORTRAN | 会議室の空気の流れ。風と温度と、吐いた息のたまり方を計算する |
| [slopishi](slopishi/README.md) | Agda | 石取りゲーム。機械が負けないことを、Agda で証明してある |
| [slopami](slopami/README.md) | Lua | 文で編む編みもの機。1 目ごとの色を Lua で決めて、編み図にする |
| [slopdasshutsu](slopdasshutsu/README.md) | CSS | CSS だけで動く脱出ゲーム。会議室から出る |
| [slopmuno](slopmuno/README.md) | Clojure | 言葉を教えて育てる人工無能。頭の中の、言葉のつながりも見える |
| [slopniwa](slopniwa/README.md) | SQL | データベースの中の温室。花の遺伝も、くきの伸び方も、注文も SQL |
| [slopseki](slopseki/README.md) | PureScript | 席替えを考える機械。みんなの願いがかなう並びを、全部の中からさがす |

どれも、次の 3 つがそろっています。

- `README.md`: 何ができて、どう使うか
- 本体とテスト
- `check.sh`: 組み立てて、テストして、本当に動かす。CI もこれを動かします

```bash
bash projects/どれか/check.sh
```

足りない道具があれば、`apt.txt` に書いてあります（Ubuntu の名前です）。
