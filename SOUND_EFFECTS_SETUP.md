# 音のガイド

効果音は `tools/audio/build_sounds.py` で作り、MP3として `public/sounds/fx/` に置いています。ゲームはそれを再生するだけです。外部の素材は使っていないので、効果音にライセンスの制約はありません。

## ファイル

| 場所 | 役割 |
|---|---|
| `tools/audio/build_sounds.py` | 効果音の作り方。残響と音量もここで決める |
| `public/sounds/fx/` | できあがった効果音(39個)とループ(3個) |
| `public/sounds/engine/thrust-loop.mp3` | エンジン音の録音(ループ) |
| `src/audio/sound.ts` | どの場面で、どの高さと位置で鳴らすか |
| `src/audio/music.ts` | 音楽の再生と曲の一覧 |
| `src/audio/index.ts` | 共有の `sound` と `music`、音を使えるようにする `unlockAudio()` |
| `public/audio/bgm/` | 音楽 |

## 音を作り直す

numpyの入ったPython(Blenderに付属のものでよい)とffmpegが必要です。名前を付けると、その音だけを作り直します。

```bash
python tools/audio/build_sounds.py public/sounds/fx
python tools/audio/build_sounds.py public/sounds/fx explosion hit
```

表示される `loudness` は音量、`on a laptop` は低音の出ないスピーカーでの音量です。2つの差が大きい音は、ノートPCやスマホで弱く聞こえます。

### 作り方の決まり

- **素の波形を1本だけで鳴らさない。** 重み(低音)、本体、細部、空間の層を重ねる。
- **低音には倍音を足す。** 小さなスピーカーでも衝撃が伝わる。
- **低音は中央に置く。** 広げるのは高い音だけにする。
- **音量は `SOUNDS` の数値でそろえる。** 山場(爆発、PERFECT、ゴール)を大きく、何度も鳴る音(光の粒、クリック)を小さくする。

## 音を足す

1. `build_sounds.py` に関数を書き、`SOUNDS` に名前、音量、関数を足して実行する。
2. `sound.ts` の `EFFECTS` に同じ名前を足し、`Sound` クラスに関数を書く。
3. `src/engine/engine.ts` の `react()` で、対応するイベントから呼ぶ。

`play()` では高さ(`semitones`)、ばらつき(`vary`)、左右(`pan`)を指定できます。`duck` を付けると、その間だけエンジン音が下がり、音が前に出ます。

## 曲を足す

1. MP3を `public/audio/bgm/` に置く。
2. `music.ts` の `MUSIC_TRACKS` に名前とパスを足す。設定画面の一覧にも自動で出る。

## 守ること

- **`unlockAudio()` は、クリックやキー入力の処理の中から呼ぶ。** ブラウザは、最初の操作があるまで音を止めている。
- **iOSは、ページが裏に回ると音を止める。** 画面に戻ったときに `sound.unlock()` をもう一度呼んでいるので、この処理は消さない。
- 音楽の `<audio>` は、初めて再生するときに作る。ページを開いた時点で作ると、モバイルSafariで問題が起きる。

## 音が鳴らないとき

1. 設定画面で「効果音」「音楽」がオンか確認する。Mキーは両方をまとめて切り替える。
2. タブと端末のミュート、iPhoneの消音スイッチを確認する。
3. ブラウザのコンソールで `could not be loaded` や `Music could not be started` を探す。

読み込めない音があっても、ほかの音は鳴り、ゲームは遊べます。

## 音源の出どころ

| 音 | 作者 | 条件 |
|---|---|---|
| Cinematic、Study Buddy | yosihitoyasuda(ファイルのタグによる) | 自作曲 |
| ほかの音楽8曲 | HoliznaCC0「[Only In The Milky Way](https://freemusicarchive.org/music/holiznacc0/only-in-the-milky-way-part-1)」 | CC0。表記の義務なし |
| `thrust-loop.mp3` | Mattias "MATTIX" Lahoud「Satellite Approaching An Unknown Planet 02」(ファイルのタグによる) | CC BY。**作者の表記が必要** |

追加した8曲は、音量を約−14 LUFSにそろえてあります。曲を足すときも、これに合わせてください。表記はゲーム内の「クレジット表記」(`AboutPanel.tsx`)に書きます。
