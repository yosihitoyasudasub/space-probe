# 音のガイド

効果音はWeb Audio APIで合成しています。音声ファイルを使うのは、エンジン音と音楽だけです。以前使っていたHowler.jsは、バージョン3.0で外しました。

## ファイル

| 場所 | 役割 |
|---|---|
| `src/audio/sound.ts` | 効果音。すべての音の作り方がここにある |
| `src/audio/music.ts` | 音楽の再生、音量の変化、曲の一覧 |
| `src/audio/index.ts` | 共有の `sound` と `music`、音を使えるようにする `unlockAudio()` |
| `public/sounds/engine/thrust-loop.mp3` | エンジン音(ループ) |
| `public/audio/bgm/` | 音楽 |

## 鳴る場面

| 場面 | 関数 |
|---|---|
| 秒読み、点火 | `countdown` `ignition` |
| 光の粒、ゲート | `orb` `gate` |
| 惑星に到達、最接近、スイングバイ、周回 | `discovery` `periapsis` `slingshot` `lap` |
| 太陽ダイブ、彗星、速度の節目 | `sunDive` `comet` `speedMark` |
| 被弾、岩を砕く、すれ違い、爆発 | `hit` `smash` `nearMiss` `explosion` |
| コンボの上昇と低下 | `comboUp` `comboDrop` |
| 警報、通信の残り、通信途絶 | `alarm` `lastSeconds` `lostSignal` |
| 管制室の通信、ミッション達成 | `message` `mission` |
| ゴール、点数の集計、ランク | `finale` `count` `rank` |
| 画面の操作 | `click` `back` `bought` `denied` |

光の粒は、続けて取るほど音階が上がります。音階はニ短調ペンタトニックなので、どの順に重なっても濁りません。

エンジン音は常に再生していて、`flight()` が推力と速度に合わせて音量と高さを変えます。

## 音を足す

1. `sound.ts` の `Sound` クラスに関数を足す。音程のある音は `tone()`、風や爆発は `noise()`、和音は `chord()` で作る。
2. `src/engine/engine.ts` の `react()` で、対応するイベントから呼ぶ。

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
3. ブラウザのコンソールで、音声ファイルの404や `Music could not be started` を探す。

`thrust-loop.mp3` が読めないときも、エンジン音以外は鳴り、ゲームは遊べます。

## 音源の出どころ

音楽2曲とエンジン音は、入手元とライセンスの記録がありません。公開する前に確認してください。
