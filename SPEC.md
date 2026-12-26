# SPEC.md - 宇宙探査機シミュレーションゲーム 仕様書兼設計書

バージョン: 3.0.0
最終更新日: 2026-12-25
プロジェクト: space-probe-game-next

> **いまのゲームの仕様は「バージョン3.0」の章です。** バージョン3.0でコードをほぼ全面的に書き直しました。1章から10章はバージョン2.11までの記録で、消えたファイル(`GameCanvas.tsx`、`threeSetup.ts`、`soundConstants.ts` など)の説明を含みます。食い違うときは「バージョン3.0」の章とコードが正です。

---

## バージョン3.0

### 概要

地球を出発し、惑星をかすめて加速しながら、通信が途切れる前に太陽圏の境界(36 AU)を越えるゲーム。

| モード | 内容 |
|---|---|
| グランドツアー | 得点制。燃料、シールド、通信時間に限りがある |
| 自由飛行 | 燃料は無限、被害も時間制限もない。物理定数を変えられる |

画面は、タイトル → 遊び方(初回だけ) → 読み込み → 飛行 → 結果 の順に進む。ハンガー、ミッション、設定、クレジットは、タイトルなどから開く。

### ルール

数値はすべて `src/game/tuning.ts` にある。以下は現在の値。

**スイングバイ** は、惑星の中心からの最接近距離を惑星の半径で割った値で評価する。

| 評価 | 最接近 | 得点 | 燃料 |
|---|---|---|---|
| PERFECT | 1.9以下 | 5,000 | +30 |
| GREAT | 2.8以下 | 2,000 | +16 |
| GOOD | 4.2以下 | 800 | +8 |

同じ惑星を1回の飛行で繰り返すと、得点は1倍、0.5倍、0.25倍、0.1倍と減る。

**通信** は60秒から始まり、上限は90秒。惑星への初到達で30秒、その後のスイングバイで5秒、ゲートで1.5秒延びる。0になると飛行が終わる。

**コンボ** は×1から×8まで。光の粒、ゲート、すれ違い、岩の破壊、スイングバイでつながり、7秒途切れると1段ずつ下がる。

**シールド** は3回分から始まる。小惑星への衝突で減り、初めての惑星に着くと1つ直る。ブースト中は逆に岩を砕ける。太陽に近づくと船体温度が上がり、限界を超えると失われる。

**ランク** は D、C(15,000)、B(45,000)、A(90,000)、S(160,000)、SS(260,000)。得点の100分の1がクレジットになり、ミッションの報酬が加わる。

**強化** は7種類(エンジン、タンク、姿勢制御、重力アンプ、シールド、ジャイロ、トラクター)。値段と効果は `src/game/upgrades.ts` にある。

**ミッション** は22件。1回の飛行ごとに判定し、報酬は1度だけ支払う。一覧は `src/data/missions.ts`。

### 構成

```
components (React) ← flightHud ← engine → scene (three.js)
                                   ↓  ↘ audio
                                  game → lib
```

| 層 | 役割 | 守ること |
|---|---|---|
| `src/lib` | 物理計算、惑星の位置、軌道予測 | DOMとthree.jsを使わない |
| `src/game` | 1回の飛行、得点、強化、保存 | 同上。乱数は種を渡す。Nodeだけで動かせる |
| `src/scene` | 3D描画 | `GameSim` を読むだけで、変更しない |
| `src/audio` | 効果音と音楽の再生 | `SOUND_EFFECTS_SETUP.md` を参照 |
| `src/engine` | ゲームループと、各層の橋渡し | |
| `src/components` | 画面 | 飛行中の値は `flightHud` から読む |

### 物理

- 1 AU = 100単位、1単位/秒 = 1.43 km/s。地球の1年は約30秒。
- 計算は1/60秒の固定刻みで、速度ベルレ法を使う。
- 惑星は探査機の影響を受けない。そのため惑星の動きは先に計算して保存し、探査機だけを予測する(`src/lib/ephemeris.ts`)。飛行と予測は同じ式と刻みを使うので、操作しなければ予測線のとおりに進む。
- 惑星は実際より大きく描いている。現実の質量のままでは軌道が2度も曲がらないため、惑星の近くでだけ働く引力を加えた(`src/game/planets.ts` の `pull` と `reach`)。この力は惑星から見た速さを変えない。加速は惑星の動きから得られ、離れるときに評価に応じた小さな追加加速が付く。

### 描画

- 画面全体をHDRで描き、光のにじみ、色調整、速度の流れ、粒子ノイズを1回にまとめて重ねる。
- **読み込みの最後に、全部の物を1回描く(`Stage.warmUp`)。** シェーダーとテクスチャの準備が飛行中に走ると、1秒以上止まるため。`renderer.compile()` は画面用のシェーダーを作るので、代わりにならない。
- **解像度は自動で決まる。** 最初の飛行の直前に描画時間を測り、飛行中も平均が19.5ミリ秒を超えると下げる。文字とボタンはHTMLなので、影響を受けない。
- モバイルSafariでは、テクスチャの同時読み込みを避け、マルチサンプルを使わない(`src/scene/quality.ts`)。WebGLは最初のタップまで起動しない。
- シェーダーで、負になり得る値を `pow()` に渡さない。壊れた画素が光のにじみで画面全体に広がる。`glsl.ts` の `falloff()` を使う。

### 保存

`localStorage` の `orbital-lines/progress` と `orbital-lines/ghost` に保存する。読み込むときに全項目を検査し、壊れた値は初期値に戻す。

### 言語と配布

- 画面の文言は日本語と英語。`tr('日本語', 'English')` の形で両方を並べて書く(`src/lib/i18n.ts`)。言語はブラウザに合わせ、設定とタイトル画面で変えられる。
- itch.io向けのZIPは `npm run build:itch` で作る。サブフォルダから配信されるため、`public/` のファイルは `asset()`(`src/lib/asset.ts`)を通して相対パスで読む。

### テスト

`npx vitest run` で28件。物理計算(5)、飛行(8)、得点・保存・ミッション(12)、言語(3)。画面と音の自動テストはない。

### 未確認と制約

- iPhoneとiPadの実機では確認していない。
- 音の仕上がりは、耳で確認していない。
- エンジン音(MATTIX、CC BY)は作者の表記が必要。音源の一覧は `SOUND_EFFECTS_SETUP.md` にある。

---

## 目次(バージョン2.11までの記録)

1. [プロジェクト概要](#1-プロジェクト概要)
2. [システムアーキテクチャ](#2-システムアーキテクチャ)
3. [機能仕様](#3-機能仕様)
4. [物理エンジン設計](#4-物理エンジン設計)
5. [コンポーネント設計](#5-コンポーネント設計)
6. [技術詳細](#6-技術詳細)
7. [ディレクトリ構造とファイル説明](#7-ディレクトリ構造とファイル説明)
8. [テスト戦略](#8-テスト戦略)
9. [既知の制約事項と今後の改善案](#9-既知の制約事項と今後の改善案)
10. [開発・ビルド・デプロイ](#10-開発ビルドデプロイ)

---

## 1. プロジェクト概要

### 1.1 プロジェクト名
**space-probe-game-next** - 宇宙探査機シミュレーションゲーム

### 1.2 目的
リアルタイムの3D宇宙物理シミュレーションを通じて、惑星の重力スイングバイを利用した探査機の航行を体験できるWebアプリケーションを提供する。

### 1.3 主要機能
- **リアルタイム3D描画**: Three.jsによる太陽系の可視化
- **N体物理シミュレーション**: 中央星と複数惑星（太陽系規模）の重力相互作用
- **スイングバイ検出**: 惑星への接近通過による速度増加イベントの自動検出
- **インタラクティブ操作**: キーボードによる探査機の推進操作
- **リアルタイムHUD**: 速度、距離、燃料、スイングバイ回数の表示
- **パラメータ調整UI**: 重力定数、探査機速度倍率、中央星質量の実行時調整
- **軌跡可視化**: 探査機の移動経路をCatmull-Rom曲線で滑らかに表示
- **カメラ操作**: OrbitControlsによる自由視点移動
- **BGMシステム**: 複数トラックの背景音楽再生、音量調整、ON/OFF切り替え
- **効果音システム**: Howler.jsによるエンジン噴射音、イベント音、環境音の再生

### 1.4 使用技術スタック

| カテゴリ | 技術 | バージョン | 用途 |
|---------|------|-----------|------|
| フレームワーク | Next.js | latest | Reactベースのフルスタックフレームワーク（App Router） |
| UIライブラリ | React | latest | コンポーネントベースUI構築 |
| 3Dレンダリング | Three.js | 0.160.0 | WebGL抽象化、3Dシーン管理 |
| オーディオ | Howler.js | latest | 効果音・音声再生ライブラリ（Web Audio API/HTML5 Audio） |
| 言語 | TypeScript | latest | 型安全性とコード品質向上 |
| テスト | Vitest | 3.2.4 | 単体テストランナー |
| リンター | ESLint | latest | コード品質チェック |
| パッケージ管理 | npm | - | 依存関係管理 |

---

## 2. システムアーキテクチャ

### 2.1 全体構成

```
┌─────────────────────────────────────────┐
│         Browser (Client Side)           │
├─────────────────────────────────────────┤
│  Next.js (App Router) - SSR/CSR         │
│  ┌─────────────────────────────────┐   │
│  │   React Component Tree          │   │
│  │                                 │   │
│  │  ┌─────────────────────────┐   │   │
│  │  │  Page (page.tsx)        │   │   │
│  │  │  - State Management     │   │   │
│  │  │  - Parameter Props      │   │   │
│  │  └──────────┬──────────────┘   │   │
│  │             │                   │   │
│  │   ┌─────────┼──────────────┐   │   │
│  │   │         │              │   │   │
│  │   ▼         ▼              ▼   │   │
│  │  GameCanvas  HUD        Controls│   │
│  │  ("use client")                │   │
│  └─────────────────────────────────┘   │
│                                         │
│  ┌─────────────────────────────────┐   │
│  │   Three.js Layer                │   │
│  │  (WebGL Context)                │   │
│  │  - Scene, Camera, Renderer      │   │
│  │  - Meshes (Star, Planets, Probe)│   │
│  │  - OrbitControls                │   │
│  │  - Trail Visualization          │   │
│  └─────────────────────────────────┘   │
│                                         │
│  ┌─────────────────────────────────┐   │
│  │   Physics Engine (physics.ts)   │   │
│  │  - N-body simulation            │   │
│  │  - Leapfrog/Verlet integration  │   │
│  │  - Swing-by detection           │   │
│  └─────────────────────────────────┘   │
└─────────────────────────────────────────┘
```

### 2.2 データフロー

```
User Input (Keyboard)
        │
        ▼
   GameCanvas ──────► threeSetup.ts ──────► physics.ts
        │              (initThreeJS)         (stepBodies)
        │                    │                     │
        │                    │                     ▼
        │                    │              Physics State
        │                    │                     │
        │                    ▼                     │
        │             Visual Sync ◄────────────────┘
        │            (mesh.position)
        │
        └─────────────► HUD State Update
                       (throttled 200ms)
                              │
                              ▼
                         HUD Display
```

### 2.3 フレームワーク構造

- **App Router**: Next.js 13+のApp Routerを使用
- **Client Components**: Three.jsを使用するコンポーネントは`"use client"`ディレクティブで明示的にクライアントサイドレンダリング
- **SSR回避**: Three.jsがブラウザAPIに依存するため、関連コンポーネントはクライアント専用

---

## 3. 機能仕様

### 3.1 ゲームの目的と仕組み

プレイヤーは宇宙探査機を操作し、太陽系内の惑星の重力を利用したスイングバイ（重力アシスト）を行いながら、より遠くへ、より速く航行することを目指す。

### 3.2 操作方法

| 操作 | 説明 |
|------|------|
| **← →** | 左右方向に推進（X軸） |
| **↑** | 前進加速（-Z方向） |
| **↓** | 減速（+Z方向） |
| **スペースキー** | シミュレーション一時停止/再開（トグル） |
| **R** | シミュレーションをリスタート |
| **マウスドラッグ** | カメラの回転（OrbitControls） |
| **マウスホイール** | カメラのズームイン/アウト |

**推進力の詳細:**
- 各キー入力により、探査機の速度ベクトルに `dvScale = 0.02` のデルタを加算
- 1フレームあたり複数回の物理サブステップで適用されるため、累積効果あり

### 3.3 カメラ視点切り替え

プレイヤーはUIから4種類のカメラ視点を選択できます。

#### 3.3.1 視点モード

| 視点モード | 説明 | カメラ位置 | OrbitControls |
|-----------|------|-----------|--------------|
| **自由視点（マウス操作）** | マウスで自由にカメラを操作できる | ユーザー操作に依存 | 有効 |
| **真上視点（太陽中心）** | 太陽系を真上から俯瞰する | (0, 1500, 0) → (0, 0, 0) | 無効 |
| **探査機追従視点** | 探査機を後方から追従する | 探査機の後方70ユニット、上方80ユニット | 無効 |
| **コクピット視点** | 探査機内部から進行方向を見る | 探査機の後方5ユニット、上方2ユニット | 無効 |

#### 3.3.2 実装詳細

**真上視点:**
```typescript
camera.position.set(0, 1500, 0);
camera.lookAt(0, 0, 0);
controls.enabled = false;
```
- 太陽を中心に太陽系全体を俯瞰
- 惑星の配置と軌道が一目で分かる
- 軌道計画に最適

**探査機追従視点:**
```typescript
// 速度方向から逆算してカメラ位置を決定
const velNorm = velocity.clone().normalize();
const camOffset = velNorm.clone().multiplyScalar(-70);  // 70ユニット後方
const camPos = probePos.clone().add(camOffset);
camPos.y += 80;  // 80ユニット上方

camera.position.copy(camPos);
camera.lookAt(probePos);
controls.enabled = false;
```
- 探査機の進行方向に応じて自動的にカメラが回転
- 探査機が静止している場合は固定オフセットを使用
- 探査機の動きを直感的に把握できる

**コクピット視点:**
```typescript
// カメラを探査機の直後に配置し、進行方向を見る
const velNorm = velocity.clone().normalize();
const camOffset = velNorm.clone().multiplyScalar(-5);  // 5ユニット後方（コクピット位置）
const camPos = probePos.clone().add(camOffset);
camPos.y += 2;  // 2ユニット上方

// 進行方向の100ユニット先を注視
const lookAtPoint = probePos.clone().add(
    velNorm.clone().multiplyScalar(100)
);

camera.position.copy(camPos);
camera.lookAt(lookAtPoint);
controls.enabled = false;
```
- 探査機の直後に密着したカメラ位置（コクピット内視点）
- 常に進行方向の前方を注視
- 最大の没入感とスピード感を提供
- 惑星接近時の迫力が最も感じられる視点
- 星フィールドが目の前を流れる演出効果

**自由視点:**
```typescript
controls.enabled = true;
controls.update();
```
- OrbitControlsが有効
- マウスドラッグで回転、ホイールでズーム
- 好きな角度から観察可能

#### 3.3.3 UI配置

画面左下に視点切り替えボタンを独立配置：
- **配置**: 画面左下（bottom: 20px, left: 20px）
- **レイアウト**: 4つのボタンを横並びに配置
- **ボタン**: Free / Top / Follow / Cockpit
- **スタイル**:
  - 現在選択中の視点は緑色で発光（box-shadow付き）
  - 非選択の視点は半透明背景
  - ホバー時に浮き上がりエフェクト

**実装箇所:**
- `CameraControls.tsx`: 独立したカメラ視点切り替えコンポーネント
- `GameCanvas.tsx`: カメラ位置更新ロジック
  - Free view: 397-405行
  - Top view: 406-413行
  - Follow view: 414-439行
  - Cockpit view: 440-475行
- `page.tsx`: カメラ視点の状態管理

#### 3.3.4 視点別の使用シーン

| 視点 | 最適な用途 | スピード感 | 没入感 |
|------|-----------|----------|--------|
| **Free** | 全体俯瞰、戦略的軌道計画 | ⭐⭐ | ⭐ |
| **Top** | 太陽系全体の把握、惑星配置確認 | ⭐ | ⭐ |
| **Follow** | 探査機の動き観察、スイングバイ確認 | ⭐⭐⭐⭐ | ⭐⭐⭐ |
| **Cockpit** | 操縦体験、惑星接近の迫力 | ⭐⭐⭐⭐⭐ | ⭐⭐⭐⭐⭐ |

#### 3.3.5 技術的詳細

**カメラ定数（`GameCanvas.tsx`）:**
```typescript
GAME_LOOP_CONSTANTS = {
    TOP_VIEW_CAMERA: {
        x: 0,
        y: 1500,    // 15 AU above orbital plane
        z: 0
    },

    PROBE_FOLLOW_CAMERA: {
        OFFSET_BACK: 70,        // Units behind probe
        OFFSET_UP: 80,          // Units above probe
        STATIC_OFFSET_UP: 80,
        STATIC_OFFSET_FORWARD: 150,
        MIN_SPEED: 0.1
    },

    COCKPIT_CAMERA: {
        OFFSET_BACK: 5,         // Very close behind probe (cockpit position)
        OFFSET_UP: 2,           // Slightly above probe center
        LOOK_AHEAD: 100,        // Distance to look ahead in velocity direction
        MIN_SPEED: 0.1
    }
}
```

**重要な実装上の注意:**
- `velNorm.clone()`を使用してベクトルのコピーを作成
- `multiplyScalar()`は破壊的メソッドなので、元のベクトルを保護
- 静止時（速度 < MIN_SPEED）は固定オフセットを使用

### 3.4 HUD表示内容（ハンバーガーメニュー）

#### 3.4.1 UI設計思想

**全画面統一UI:**
- デスクトップ・タブレット・モバイルで**同じハンバーガーメニューUI**
- レスポンシブ分岐なし、実装・メンテナンスがシンプル
- 画面占有を最小化し、3D空間を最大限に表示

#### 3.4.2 コンパクトHUD（常時表示）

画面左上に最重要データのみを1行で表示：

**表示形式:**
```
☰  V:20.0km/s  D:5.23AU  F:90.3%
```

| 要素 | 説明 |
|------|------|
| **☰** | ハンバーガーボタン（メニュー開閉） |
| **V** | 速度（km/s） |
| **D** | 太陽からの距離（AU） |
| **F** | 燃料（%）、20%未満で赤色表示 |

**レスポンシブ対応:**
- 480px以下: フォントサイズ11px
- 481px以上: フォントサイズ13px

**更新頻度:**
- 200msごとにスロットリング
- または、速度・距離・燃料が閾値を超えて変化した場合に即時更新

#### 3.4.3 ハンバーガーメニュー（ドロワー）

**メニュー構造:**
```
┌─────────────────┐
│ Space Probe     │ ← ヘッダー
│ ─────────────── │
│                 │
│ 💰 Credits      │ ← メニュー項目
│ 🎯 Missions     │
│ ❓ Controls     │
│ ⚙️  Settings    │
│ 🔄 Reset        │ ← シミュレーションリセット
│                 │
│ Probe Model:    │
│ [Dropdown▼]     │ ← モデル選択
│                 │
│ × Close         │ ← 閉じるボタン
└─────────────────┘
```

**操作方法:**
1. **☰ボタンクリック** → メニューが左からスライドイン
2. **メニュー項目クリック** → 対応するパネル表示、**メニューは開いたまま**
3. **オーバーレイ（暗い部分）クリック** → メニューを閉じる
4. **×ボタンクリック** → メニューを閉じる

**メニュー仕様:**
- 幅: 280px（最大80vw）
- アニメーション: 0.3s スライドイン
- オーバーレイ: 半透明黒（rgba(0, 0, 0, 0.7)）
- スクロール対応（メニュー内容が長い場合）

**実装ファイル:**
- `src/components/HUD.tsx` (122-219行目)
- `src/app/globals.css` (771-1026行目)

#### 3.4.4 Creditsシステム（報酬パネル）

**概要:**
ミッション達成時にCredits（通貨）を獲得し、プレイヤーの進捗を可視化するシステム。Chartsパネルの代わりにCreditsパネルを表示。

**報酬システム:**

| ミッションカテゴリ | 基本報酬 | 燃料効率ボーナス |
|------------------|---------|-----------------|
| **Beginner** | 100 CR | 90%以上残存: +50 CR |
| **Intermediate** | 300 CR | 80%以上残存: +100 CR |
| **Advanced** | 500 CR | 70%以上残存: +200 CR |

**追加ボーナス:**
- **パーフェクト達成**（燃料95%以上残存）: +100 CR

**Creditsパネル表示内容:**
- **総Credits**: 獲得した総額を大きく表示
- **達成ミッション数**: クリアしたミッションの総数
- **総獲得額**: ミッションから得た総Credits
- **最近の報酬**（次の報酬まで表示）:
  - ミッション名
  - 基本報酬
  - ボーナス報酬（燃料効率）
  - 合計獲得Credits

**実装詳細:**

*ファイル構成:*
- `src/components/CreditsPanel.tsx`: Credits表示コンポーネント
- `src/hooks/useMissionDetection.ts`: ミッション完了検出カスタムフック
- `src/types/mission.ts`: MissionReward型定義
- `src/data/missions.ts`: 報酬計算ロジック（calculateMissionReward関数）
- `src/app/page.tsx`: Credits状態管理
- `src/components/HUD.tsx`: useMissionDetectionフックの実行
- `src/app/globals.css`: Creditsパネルスタイル（1105-1293行目）

*Credits状態管理（page.tsx）:*
```typescript
const [totalCredits, setTotalCredits] = useState<number>(0);
const [earnedCredits, setEarnedCredits] = useState<Record<string, number>>({});
const [recentReward, setRecentReward] = useState<RewardInfo | null>(null);

// ミッション達成時に報酬を計算・付与
const handleMissionCompleted = (missionId: string, mission: Mission) => {
    const reward = mission.calculateReward(stats);
    setTotalCredits(prev => prev + reward.totalCredits);
    setEarnedCredits(prev => ({ ...prev, [missionId]: reward.totalCredits }));
    setRecentReward({ ...reward, missionTitle: mission.title });
};
```

*報酬計算（missions.ts）:*
```typescript
function calculateMissionReward(category: MissionCategory, stats: GameStats): MissionReward {
    const baseCredits = CATEGORY_REWARDS[category];
    let bonusCredits = 0;

    if (stats.fuel >= 95) {
        bonusCredits += 100;  // Perfect bonus
    } else if (stats.fuel >= 90 && category === 'beginner') {
        bonusCredits += 50;
    } else if (stats.fuel >= 80 && category === 'intermediate') {
        bonusCredits += 100;
    } else if (stats.fuel >= 70 && category === 'advanced') {
        bonusCredits += 200;
    }

    return { baseCredits, bonusCredits, totalCredits: baseCredits + bonusCredits };
}
```

*ミッション完了検出（useMissionDetection.ts）:*
```typescript
// カスタムフックとして実装し、HUDで常に実行
// どのパネルが開いていても、ミッション完了を検出できるようにする
export const useMissionDetection = ({ stats, completedMissionIds, onMissionCompleted }) => {
    useEffect(() => {
        ALL_MISSIONS.forEach(mission => {
            if (!completedMissionIds.has(mission.id) && mission.checkCompleted(stats)) {
                onMissionCompleted(mission.id, mission);
            }
        });
    }, [stats, completedMissionIds, onMissionCompleted]);
};
```

**重要な設計判断:**
- ミッション完了検出ロジックは`useMissionDetection`カスタムフックとして抽出
- `HUD.tsx`で常にこのフックを実行することで、どのパネルが開いていてもリアルタイムで検出
- `MissionProgress.tsx`は表示ロジックのみに集中（検出ロジックは含まない）
- これにより、Creditsパネルを開いたままミッションを達成しても即座に表示が更新される

**UIデザイン:**
- メインカラー: 緑（#00ff88）- Credits表示
- アクセントカラー: 金（#ffd700）- ボーナス報酬
- 最近の報酬は2秒間のグローアニメーション
- スクロール対応（最大高さ80vh）
- パネルスタイルは他のパネル（Missions、Settings等）と統一
  - padding: 15px
  - border-radius: 5px
  - background: rgba(0, 0, 0, 0.8)
  - 枠線なし

#### 3.4.5 展開パネル（Credits/Missions/Controls/Settings）

**パネル共通仕様:**
- 配置: 画面左上（top: 60px, left: 20px）
- アニメーション: スライドダウン（0.3s）
- 背景: 半透明黒（rgba(0, 0, 0, 0.8)）
- 境界線: 2px シアン（#0ff）
- **×閉じるボタン**: 各パネル右上に配置

**×閉じるボタン:**
```typescript
// 各パネルに共通で配置
<button className="panel-close-btn" onClick={() => setShowXXX(false)}>
    ×
</button>
```

**スタイル:**
- サイズ: 30px × 30px
- 通常: 緑枠、緑文字
- ホバー: 赤枠、赤文字、90度回転
- クリック: パネルを即座に閉じる

**パネル閉じる方法（2つ）:**
1. パネル内の×ボタンをクリック
2. ハンバーガーメニューから同じ項目を再度クリック

#### 3.4.5 リアルタイムグラフ

**仕様:**
- **速度グラフ**: 緑色（#00ff88）、最大100ポイント保存
- **距離グラフ**: 青色（#00aaff）、最大100ポイント保存
- **描画方式**: Canvas API（軽量・高速）
- **表示内容**:
  - 現在値（リアルタイム更新）
  - 最小値・最大値
  - グリッド線（4分割）
  - 自動スケーリング

**データ保存:**
```typescript
interface DataPoint {
    time: number;  // 経過時間（秒）
    value: number; // 速度または距離
}
```

#### 3.4.4 ミッション進捗システム

**ミッション一覧:**
1. **1 AU到達**: 地球の公転軌道半径に到達
2. **5 AU到達**: 木星軌道付近に到達
3. **Jupiter軌道投入**: Jupiterの軌道半径（5.20 AU）に13 ± 1 km/sで侵入し、10秒間滞在
4. **高速飛行**: 20 km/s以上の速度を達成
5. **スイングバイマスター**: 3回以上のスイングバイ実行
6. **燃料節約**: 燃料50%以上残して5 AU到達

**表示内容:**
- 全体進捗（完了数/総ミッション数）
- 各ミッションの達成状態（チェックマーク付き）
- 進捗バー（現在値/目標値）
- 達成時のシマーアニメーション

#### 3.4.5 軌道投入ミッション（高度な達成条件）

**概要:**
従来のミッションは「目標地点に到達」するだけでしたが、軌道投入ミッションは**より現実的な宇宙探査**をシミュレートします。

**達成条件（3つすべて必須）:**

1. **軌道範囲条件**: 太陽からの距離が目標軌道 ± 許容範囲内
   - 例: Jupiter軌道 = 5.20 AU ± 0.3 AU（4.9〜5.5 AU）

2. **速度条件**: 目標速度 ± 許容範囲内で範囲に侵入・滞在
   - 例: 13 km/s ± 1 km/s（12〜14 km/s）
   - 速すぎると通過してしまい、遅すぎると内側に落下する

3. **滞在時間条件**: 上記2条件を満たした状態で一定時間滞在
   - デフォルト: 10秒間
   - 範囲外に出るか速度が範囲外になると0秒にリセット

**実装詳細:**

```typescript
// Mission型の拡張
interface Mission {
    id: string;
    title: string;
    description: string;
    target: number;                    // 目標軌道半径 (AU)
    requiredDuration?: number;         // 必要滞在時間 (秒)
    requiredVelocity?: number;         // 目標速度 (km/s)
    velocityTolerance?: number;        // 速度許容範囲 (±km/s)
    checkCompleted: (stats: GameStats) => boolean;
}

// GameStats型の拡張
interface GameStats {
    distance: number;
    velocity: number;
    slingshots: number;
    fuel: number;
    distanceFromSun: number;
    orbitTimes: Record<string, number>; // 各ミッションの滞在時間
}
```

**カウントロジック:**

物理シミュレーションの各ステップ（60 FPS）で以下を実行：

1. 現在の太陽からの距離を計算
2. 現在の速度を計算（km/s）
3. 各軌道投入ミッションについて：
   - 軌道範囲内かチェック
   - 速度条件を満たしているかチェック
   - **両方満たしていれば**: 滞在時間をカウントアップ（最大値で停止）
   - **どちらか満たしていなければ**: 滞在時間を0にリセット

**UI表示:**

軌道投入ミッションの進捗表示は時間ベースに変更：
```
Jupiter軌道投入
7.3 / 10 秒
[████████████░░░] 73%
```

**設計の利点:**

1. **リアリズム**: 実際の軌道投入に近い条件
2. **技術的チャレンジ**: 精密な速度コントロールが必要
3. **段階的難易度**:
   - 初心者: 距離のみ
   - 中級者: 距離 + 速度 + 滞在時間
   - 上級者: より厳しい許容範囲

**実装ファイル:**
- `src/types/mission.ts`: 型定義
- `src/data/missions.ts`: ミッション定義
- `src/components/GameCanvas.tsx`: カウントロジック（行307-352）
- `src/components/MissionProgress.tsx`: UI表示
- `src/app/page.tsx`: 状態管理

#### 3.4.6 視覚効果

**アニメーション:**
- 状態に応じた色変化（燃料低下時は黄色で点滅）
- パネル展開時のスライドダウン
- ミッション達成時のシマー効果
- ボタンホバー時の浮き上がり効果

**スタイリング:**
- 半透明背景（rgba(0, 0, 0, 0.7-0.8)）
- 緑/青のサイバーパンク風配色
- 境界線とシャドウによる視認性向上

### 3.5 シミュレーション設定UI

HUDの「設定」ボタンをクリックすると、ドロップダウンパネルで以下のパラメータ調整が可能：

**パラメータ調整スライダー:**

| パラメータ | 範囲 | デフォルト | 説明 |
|-----------|------|-----------|------|
| **Probe speed multiplier** | 0.95 - 1.50 | 1.05 | 探査機の初期速度倍率（地球公転速度の何倍か、現実的な範囲に制限） |
| **Gravity G** | 0.01 - 1.0 | 0.133 | 重力定数（調整済み） |
| **Star mass** | 50,000 - 500,000 | 333,000 | 中央星の質量（太陽質量、地球質量比） |

**UIデザイン:**
- カスタムスタイルのスライダー（緑色のサム、半透明トラック）
- リアルタイムで値を表示
- パネルはHUDと統一されたデザイン

**注意:** パラメータ変更は次回リスタート（R キー）時に反映される。

### 3.5.1 BGM（背景音楽）システム

ゲームプレイ中に背景音楽を再生する機能を提供。Settingsパネルから制御可能。

**機能概要:**
- 複数のBGMトラックから選択可能
- 音量調整（0-100%）
- BGMのON/OFF切り替え
- ループ再生（1曲が終わると自動的に最初から繰り返し）

**設定項目:**

| 設定項目 | 種類 | デフォルト | 説明 |
|---------|------|-----------|------|
| **Enable BGM** | チェックボックス | OFF | BGMの有効/無効を切り替え |
| **BGM Track** | ドロップダウン | Cinematic | 再生するBGMトラックを選択 |
| **BGM Volume** | スライダー | 30% | 音量調整（0-100%） |

**利用可能なBGMトラック:**
- **Cinematic** - `/audio/bgm/Cinematic.mp3`
- **Study Buddy** - `/audio/bgm/Study Buddy.mp3`

**実装詳細:**

*ファイル構成:*
```
public/audio/bgm/
  ├── Cinematic.mp3
  └── Study Buddy.mp3

src/components/
  └── BGMManager.tsx  # BGM管理用カスタムフック（useBGM）
```

*コンポーネント:*
- **BGMManager.tsx**: `useBGM`カスタムフックを提供
  - `audioRef`: HTMLAudioElement への参照
  - `enabled`: BGM有効/無効状態
  - `volume`: 音量（0.0-1.0）
  - `selectedTrack`: 選択中のトラックパス
  - 自動ループ再生（`audio.loop = true`）

*統合:*
- `page.tsx`: `useBGM`フックで状態を管理
- `HUD.tsx`: BGM設定をSettingsPanelに渡す
- `SettingsPanel.tsx`: BGMコントロールUIを表示

**BGMトラック追加方法:**

新しいBGMを追加する場合は以下の手順が必要：

1. `public/audio/bgm/` に新しいmp3ファイルを配置
2. `src/components/BGMManager.tsx` の `BGM_TRACKS` 配列に追加:
   ```typescript
   export const BGM_TRACKS: BGMTrack[] = [
       { name: 'Cinematic', path: '/audio/bgm/Cinematic.mp3' },
       { name: 'Study Buddy', path: '/audio/bgm/Study Buddy.mp3' },
       { name: '新しい曲名', path: '/audio/bgm/新しいファイル名.mp3' },
   ];
   ```
3. 開発サーバーを再起動

**注意事項:**
- ブラウザの自動再生ポリシーにより、ユーザー操作（クリックなど）後に再生が開始される場合があります
- 音声ファイルは静的アセットとして配信されるため、ファイルサイズに注意
- 現在の実装では、実行時にファイルシステムをスキャンして自動検出する機能はありません（手動でコード追加が必要）

### 3.5.2 効果音システム

ゲームプレイ中にインタラクティブな効果音を再生する機能を提供。Howler.jsを使用した高度なオーディオ管理。

**機能概要:**
- エンジン噴射音のリアルタイム再生（上矢印キー押下時）
- 速度に応じた動的ピッチ調整（低速: 1.0x、高速: 1.5x）
- 複数音の同時再生サポート
- ループ再生とワンショット再生
- マスターボリューム調整
- クロスブラウザ対応（PC/スマホ）

**現在実装されている効果音:**

| 効果音 | トリガー | 動作 | ファイル |
|-------|---------|------|---------|
| **ENGINE_THRUST** | 上矢印キー（↑）押下中 + 燃料あり | ループ再生、速度でピッチ変化 | `/sounds/engine/thrust-loop.mp3` |

**定義済み（未実装）の効果音:**

| 効果音名 | 用途 | デフォルト音量 | ループ |
|---------|------|--------------|-------|
| ENGINE_IDLE | アイドリング音 | 0.2 | ✓ |
| SLINGSHOT | スリングショット通過音 | 0.6 | - |
| FUEL_LOW | 燃料警告音 | 0.5 | - |
| MISSION_COMPLETE | ミッション達成音 | 0.7 | - |
| SPACE_AMBIENCE | 宇宙環境音 | 0.15 | ✓ |
| UI_CLICK | UIクリック音 | 0.3 | - |
| UI_HOVER | UIホバー音 | 0.2 | - |

**ファイル構成:**

```
public/sounds/
  ├── engine/
  │   ├── thrust-loop.mp3       # エンジン噴射音（実装済み）
  │   └── idle-loop.mp3         # アイドリング音（未配置）
  ├── events/
  │   ├── slingshot.mp3         # スリングショット音
  │   ├── fuel-low.mp3          # 燃料警告音
  │   └── mission-complete.mp3  # ミッション達成音
  ├── ambient/
  │   └── space-ambience.mp3    # 環境音
  └── ui/
      ├── click.mp3             # クリック音
      └── hover.mp3             # ホバー音

src/
  ├── lib/
  │   └── soundConstants.ts     # 効果音定義と設定
  └── components/
      └── SoundEffectsManager.tsx  # Howler.js管理フック（useSoundEffects）
```

**実装詳細:**

*コンポーネント:*
- **SoundEffectsManager.tsx**: `useSoundEffects`カスタムフックを提供
  - Howler.jsインスタンスの管理
  - `enabled`: 効果音有効/無効状態
  - `masterVolume`: 全体音量（0.0-1.0）
  - `play(name)`: 効果音再生
  - `stop(name)`: 効果音停止
  - `setRate(name, rate)`: ピッチ調整（1.0 = 通常、1.5 = 1.5倍速）
  - `isPlaying(name)`: 再生中かチェック

*統合:*
- `page.tsx`: `useSoundEffects`フックで状態管理、STARTボタンで初期化、`window.__soundEffects`に公開
- `GameCanvas.tsx`: キーボード入力でのエンジン噴射音制御とピッチ調整
  - `onKeyDown`（Line 217-224）: 上矢印キー押下時にイベントハンドラ内で直接`play()`
  - `onKeyUp`（Line 243-249）: 上矢印キー解放時にイベントハンドラ内で直接`stop()`
  - アニメーションループ（Line 352-364）: 速度に応じてピッチ調整のみ（`setRate()`）
- `TouchControls.tsx`: タッチ入力でのエンジン噴射音制御
  - `handleTouchStart`（Line 12-19）: 上矢印タッチ時にイベントハンドラ内で直接`play()`
  - `handleTouchEnd`（Line 29-36）: 上矢印解放時にイベントハンドラ内で直接`stop()`
  - `window.__soundEffects`経由でsoundEffectsにアクセス

**Howler.jsの設定:**

```typescript
const sound = new Howl({
    src: ['/sounds/engine/thrust-loop.mp3'],
    volume: 0.4 * masterVolume,
    loop: true,        // ループ再生
    rate: 1.0,         // 初期ピッチ
    preload: true,     // 初期化時に事前ロード
    html5: true,       // HTML5 Audio使用（モバイルSafari互換性）
});
```

**エンジン噴射音の動的制御:**

*イベントハンドラでの再生/停止（モバイル音声ポリシー対応）:*

モバイルブラウザの音声ポリシー要件により、音声の再生開始/停止はユーザーインタラクションのイベントハンドラ内で直接呼ぶ必要があります。

```typescript
// GameCanvas.tsx - キーボード入力
const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowUp') {
        inputState.up = true;
        // イベントハンドラ内で直接再生（モバイルで許可される）
        if (soundEffects && soundEffects.isInitialized) {
            soundEffects.play('ENGINE_THRUST');
        }
    }
};

const onKeyUp = (e: KeyboardEvent) => {
    if (e.key === 'ArrowUp') {
        inputState.up = false;
        // イベントハンドラ内で直接停止
        if (soundEffects && soundEffects.isInitialized) {
            soundEffects.stop('ENGINE_THRUST');
        }
    }
};

// TouchControls.tsx - タッチ入力
const handleTouchStart = (key: string) => (e: Event) => {
    if (key === 'up') {
        inputState.up = true;
        // イベントハンドラ内で直接再生（モバイルで許可される）
        const soundEffects = (window as any).__soundEffects;
        if (soundEffects && soundEffects.isInitialized) {
            soundEffects.play('ENGINE_THRUST');
        }
    }
};

const handleTouchEnd = (key: string) => (e: Event) => {
    if (key === 'up') {
        inputState.up = false;
        // イベントハンドラ内で直接停止
        const soundEffects = (window as any).__soundEffects;
        if (soundEffects && soundEffects.isInitialized) {
            soundEffects.stop('ENGINE_THRUST');
        }
    }
};
```

*アニメーションループでのピッチ調整:*

ピッチ調整（setRate）はユーザーインタラクション外でも許可されるため、アニメーションループ内で速度に応じて動的に変更できます。

```typescript
// GameCanvas.tsx アニメーションループ内
const isForwardThrusting = inputState.up && state.fuel > 0;

if (soundEffects && soundEffects.isInitialized && isForwardThrusting) {
    // 速度に応じてピッチを調整
    const velocityMagnitude = state.velocity.length();
    const maxVelocity = 50;
    const pitchRate = 1.0 + Math.min(velocityMagnitude / maxVelocity, 1.0) * 0.5;
    soundEffects.setRate('ENGINE_THRUST', pitchRate);
}
```

**対応フォーマット:**
- MP3（推奨・互換性高い）
- WAV（非圧縮・高品質・ファイルサイズ大）
- WebM（高圧縮・軽量）

**ファイルサイズ推奨:**
- ループ音（エンジン音、環境音）: MP3で1-3MB程度
- ワンショット音（UI音、イベント音）: MP3で100KB以下

**モバイル対応:**
- **AudioContext.resume()による明示的なアンロック**: STARTボタンクリック時に`Howler.ctx.resume()`を呼び出し（必須）
- **Web Audio API**: デフォルトのWeb Audio APIでバッファ化（`html5: false`）
- ピッチ調整（rate）とループ再生をサポート
- **イベントハンドラ内での直接再生**: モバイル音声ポリシー準拠
  - 再生開始/停止はユーザーインタラクション（タップ/キー押下）のイベントハンドラ内で直接呼ぶ
  - アニメーションループ（requestAnimationFrame）からの再生は拒否される
  - BGMと同じパターンで確実に動作

**モバイルSafari/Chromeオーディオアンロック機構:**

iOS Safari/Chromeでは、音声再生に厳しい制限があり、以下の対応が必須です：

*Web Audio APIによるバッファ化とAudioContext.resume():*
```typescript
// 1. Web Audio APIでHowlインスタンスを作成（html5: false = デフォルト）
const sound = new Howl({
    src: ['/sounds/engine/thrust-loop.mp3'],
    preload: true,  // 音声ファイルをバッファとして事前ロード
    loop: true,
    // html5: false (デフォルト) - Web Audio APIを使用
});

// 2. 音声ファイルのロード完了を待つ
await new Promise((resolve) => sound.once('load', resolve));

// 3. AudioContextを明示的にリジューム（重要！）
if (Howler.ctx && Howler.ctx.state === 'suspended') {
    await Howler.ctx.resume();
    console.log('AudioContext resumed');
}
```

**重要:** `html5: true`だけでは不十分です。モバイルブラウザでは`AudioContext.resume()`を明示的にユーザーイベント内で呼ぶ必要があります。

*動作フロー:*
1. ユーザーがSTARTボタンをタップ（ユーザーイベント）
2. `initializeSounds()`が呼ばれてHowlインスタンスを作成（Web Audio API）
3. 各音声ファイルのロード完了を待つ（`load`イベント）
4. **`Howler.ctx.resume()`でAudioContextをアンロック**（最重要！）
5. `soundEffects`を`window.__soundEffects`に公開
6. `isInitialized = true`に設定
7. 上矢印キー/ボタン押下時、**イベントハンドラ内で直接**`soundEffects.play()`が呼ばれる
8. ループ音が再生開始（AudioContextがresumedなので許可される）
9. アニメーションループ内でピッチ調整（`setRate()`）が継続的に実行される
10. 上矢印キー/ボタン解放時、**イベントハンドラ内で直接**`soundEffects.stop()`が呼ばれる

*再生状態の手動追跡（SoundEffectsManager.tsx）:*

モバイルSafariでHowler.jsの`playing()`メソッドが正しく動作しない問題があるため、再生状態を自前で追跡します：

```typescript
const playingRef = useRef<Set<SoundEffectName>>(new Set());

const play = useCallback((name: SoundEffectName) => {
    if (!enabled) return;

    // 既に再生中なら何もしない（重複再生を防止）
    if (playingRef.current.has(name)) {
        console.log(`${name} is already playing`);
        return;
    }

    const sound = soundsRef.current.get(name);
    if (sound) {
        sound.play();
        playingRef.current.add(name);  // 再生状態を記録
        console.log(`Playing ${name}`);
    }
}, [enabled]);

const stop = useCallback((name: SoundEffectName) => {
    const sound = soundsRef.current.get(name);
    if (sound) {
        sound.stop();
        playingRef.current.delete(name);  // 再生状態をクリア
        console.log(`Stopped ${name}`);
    }
}, []);

const isPlaying = useCallback((name: SoundEffectName): boolean => {
    return playingRef.current.has(name);  // Howler.jsの代わりに自前の状態を参照
}, []);
```

この実装により、モバイルSafariでループ音が断続的に再生される問題（「ボッボッボッ」という再生）を防止します。

*再生状態の管理:*
- `play()`: `playingRef.current.add(name)` で再生状態を記録
- `stop()`: `playingRef.current.delete(name)` で状態をクリア
- `pause()`: `playingRef.current.delete(name)` で状態をクリア
- `resume()`: `playingRef.current.add(name)` で状態を記録
- `stopAll()`: `playingRef.current.clear()` で全ての状態をクリア
- クリーンアップ時: `playingRef.current.clear()` で全ての状態をクリア

*デバッグログ:*
- `Playing ENGINE_THRUST` - 再生開始
- `Stopped ENGINE_THRUST` - 再生停止
- `ENGINE_THRUST is already playing` - 既に再生中（重複防止）

*モバイル音声ポリシーへの対応:*

**問題の背景:**
モバイルブラウザ（Safari/Chrome）では、音声の再生開始がユーザーインタラクションのイベントハンドラ内で直接呼ばれることを要求します。アニメーションループ（`requestAnimationFrame`、React Threeの`useFrame`）内での再生開始は拒否されます。

**BGMと効果音の違い:**

| 項目 | BGM | 効果音（旧実装） | 効果音（新実装） |
|-----|-----|------------------|------------------|
| 再生トリガー | STARTボタンのイベントハンドラ内 | useFrame（アニメーションループ）内 | イベントハンドラ内 |
| ユーザーインタラクション | ✅ イベントハンドラ内で直接再生 | ❌ inputState経由で間接的 | ✅ イベントハンドラ内で直接再生 |
| モバイル動作 | ✅ 動作する | ❌ 拒否される | ✅ 動作する |

**解決策:**
- キーボード: `onKeyDown`/`onKeyUp`イベントハンドラ内で直接`play()`/`stop()`
- タッチ: `handleTouchStart`/`handleTouchEnd`イベントハンドラ内で直接`play()`/`stop()`
- アニメーションループ: ピッチ調整（`setRate()`）のみ実行（再生開始は行わない）

**共有方法:**
- `window.__soundEffects`を使用してTouchControlsとsoundEffectsを共有
- 既存の`__gameInputState`、`__restartSimulation`と同じパターン

- 初期化完了チェック（`isInitialized`）
- try-catchによるエラーハンドリング
- `playingRef`による再生状態追跡でモバイルSafariの重複再生を防止
- 詳細なコンソールログでモバイルデバッグをサポート

**追加方法:**

新しい効果音を追加する場合：

1. 音声ファイルを `public/sounds/` の適切なディレクトリに配置
2. `src/lib/soundConstants.ts` に定義を追加:
   ```typescript
   export const SOUND_EFFECTS = {
       NEW_SOUND: {
           src: ['/sounds/category/new-sound.mp3'],
           volume: 0.5,
           loop: false
       } as SoundConfig,
       // ...
   };
   ```
3. ゲームロジック内で再生:
   ```typescript
   soundEffects.play('NEW_SOUND');
   ```

**注意事項:**
- STARTボタンクリック後に初期化されるため、それ以前は音が鳴りません
- 10MB以上の大きなファイルは避ける（ロード遅延やカクつきの原因）
- ループ音はMP3で2-3MB以下を推奨
- モバイルSafariでは初回タップ後に音声がアンロックされます

**詳細ドキュメント:**
- セットアップ手順: `SOUND_EFFECTS_SETUP.md`

### 3.6 UI全体の配置

**画面左上（HUD）:**
- コンパクト1行表示（探査機データ + ドロップダウンボタン）
- パネル展開エリア（グラフ/ミッション/操作方法/設定）

**画面左下:**
- カメラ視点切り替えボタン（自由視点 | 真上視点 | 探査機追従）

**旧UIからの変更点:**
- 右上のControlsパネルを削除
- すべての機能をHUDとカメラコントロールに統合
- 画面占有率を大幅に削減
- 3D表示の視認性を向上

### 3.7 太陽系の構成

シミュレーション内の天体：

| 天体 | 距離（AU） | 半径 | 色 | 質量（地球質量比） | 備考 |
|------|-----------|------|----|--------------------|------|
| **中央星** | 0 | 5 | 黄色 | 4000（デフォルト） | 発光マテリアル |
| **Mercury** | 0.39 | 3 | グレー | 0.055 | 水星相当 |
| **Venus** | 0.72 | 5 | 淡黄色 | 0.815 | 金星相当 |
| **Earth** | 1.00 | 5.5 | 青 | 1.0 | 地球相当 |
| **Mars** | 1.52 | 4 | 赤 | 0.107 | 火星相当 |
| **Jupiter** | 5.20 | 14 | オレンジ | 317.8 | 木星相当 |
| **Saturn** | 9.58 | 12 | 淡黄色 | 95.16 | 土星相当 |
| **Uranus** | 19.20 | 9 | 水色 | 14.5 | 天王星相当 |
| **Neptune** | 30.05 | 9 | 青紫 | 17.1 | 海王星相当 |
| **探査機** | 1.0（初期） | - | 複数色 | 1 | プレイヤー操作、地球軌道から出発、ボイジャー型デザイン |

**単位系:**
- 1 AU = 100 シーン単位
- 全惑星は初期状態で円軌道に近い速度で配置
- 探査機の初期速度: 地球公転速度の1.05倍（5%の脱出速度）

**縮尺の注意:**
- **距離**: 非常に厳密（誤差 < 1%）
- **惑星の直径**: 視認性のためデフォルメ（実際の比率より大きく表示）
- **太陽の直径**: 実際は地球の109倍だが、シミュレーションでは0.91倍（ゲームプレイのため）

#### 3.7.1 探査機の3Dデザイン

**デザインコンセプト:**
ボイジャー探査機をモチーフにしたリアルな3Dモデル。THREE.jsのジオメトリを組み合わせて構築。

**実装方式:**
- `THREE.Group`を使用して複数のパーツを組み立て
- 各パーツに適切なマテリアル（メタリック、発光など）を適用
- スケール3倍で視認性を確保

**パーツ構成（8パーツ）:**

| パーツ名 | ジオメトリ | サイズ | 色/マテリアル | 位置 | 説明 |
|---------|-----------|-------|-------------|------|------|
| **本体** | CylinderGeometry | 半径0.5, 高さ0.4, 10角形 | 灰色, metalness: 0.6 | 中央 | 探査機のメインボディ |
| **パラボラアンテナ** | CylinderGeometry | 半径1.2, 高さ0.1, 32角形 | 白色, metalness: 0.8 | 前方+0.3 | 地球との通信用アンテナ |
| **アンテナフィード** | ConeGeometry | 半径0.15, 高さ0.4 | 灰色 | 前方+0.5 | アンテナ中央の受信部 |
| **RTGブーム** | CylinderGeometry | 半径0.05, 長さ3 | 濃灰色 | 左-1.5 | 電源部を支える腕 |
| **RTG電源** | BoxGeometry | 0.2×0.2×0.3 | 暗色, emissive: 赤 | 左-3.0 | 放射性同位体熱電気転換器 |
| **マグネトメーターブーム** | CylinderGeometry | 半径0.03, 長さ4 | 灰色 | 右+2.0 | センサーを支える腕 |
| **マグネトメーターセンサー** | BoxGeometry | 0.15×0.15×0.15 | オレンジ色 | 右+4.0 | 磁場測定装置 |
| **科学機器プラットフォーム** | BoxGeometry | 0.4×0.3×0.3 | 中灰色 | 上+0.35 | カメラや分光計などの搭載部 |

**実装詳細:**

**実装箇所:** `src/lib/threeSetup.ts:140-209`

**コード構造:**
```typescript
const probe = new THREE.Group();

// 各パーツを作成してprobeに追加
probe.add(body);
probe.add(dish);
probe.add(feed);
probe.add(rtgBoom);
probe.add(rtg);
probe.add(magBoom);
probe.add(magSensor);
probe.add(instruments);

// スケーリング（視認性向上のため3倍）
probe.scale.set(3, 3, 3);

scene.add(probe);
```

**視覚的特徴:**
- **メタリック質感**: 宇宙船らしい金属的な表面（metalness: 0.6-0.8）
- **RTG発光**: 電源部が薄く赤く発光（emissive: 0x330000）
- **非対称構造**: 左右に異なる長さのブームが伸びる（実際のボイジャーと同様）
- **スケール調整**: 全体を3倍に拡大して詳細を視認可能に

**物理シミュレーション上の扱い:**
- 衝突判定用の半径: 0.6シーン単位（元の球体と同じ）
- 視覚モデルのスケールと物理モデルのサイズは独立
- 質量: 1（地球質量単位、実際は無視できるほど小さいが計算上の値）

**スイングバイ時の視覚効果:**
- 本体（probe.children[0]）が赤く発光（emissive: 0xff4444）
- 0.5秒後に元の色に戻る
- THREE.Groupに対応した実装（`threeSetup.ts:762-775`）

**デザインの意図:**
- **教育的価値**: 実際の宇宙探査機の構造を学べる
- **没入感**: リアルな形状でゲーム体験を向上
- **視認性**: スケールとマテリアルで見やすさを確保

#### 3.7.2 GLBモデル読み込み機能

**概要:**
外部の3Dモデルファイル（GLB/GLTF形式）を読み込んで、探査機として表示する機能。カスタムの3Dモデルを使用することで、より多様なビジュアル表現が可能になります。

**実装方式:**
- `GLTFLoader`を使用してGLB/GLTFファイルを非同期読み込み
- 読み込み成功時：GLBモデルで探査機を置き換え
- 読み込み失敗時：Voyagerプローブ（3.7.1）にフォールバック

**実装箇所:**
- `src/lib/threeSetup.ts:136-224` - `loadGLBProbe()` 関数
- `src/lib/threeSetup.ts:314-361` - 初期化時のGLBロード処理とロード中の表示制御

**モデルファイルの配置:**
```
public/
  └── models/
      └── space_fighter.glb  (または任意のGLBファイル)
```

**コード構造:**
```typescript
function loadGLBProbe(
    modelPath: string,
    onLoad: (model: THREE.Group) => void,
    onError: (error: any) => void
): void {
    const loader = new GLTFLoader();
    loader.load(
        modelPath,
        (gltf) => {
            const model = gltf.scene;

            // スケールと回転の調整
            model.scale.set(0.05, 0.05, 0.05);
            model.rotation.y = Math.PI;

            // マテリアルの明るさ調整
            model.traverse((child) => {
                if (child.isMesh && child.material) {
                    const materials = Array.isArray(child.material)
                        ? child.material : [child.material];

                    materials.forEach((mat) => {
                        // 明度判定
                        let isDark = false;
                        const hsl = { h: 0, s: 0, l: 0 };
                        if (mat.color) {
                            mat.color.getHSL(hsl);
                            isDark = hsl.l < 0.5;
                            mat.color.multiplyScalar(1.1);
                        }

                        // 暗いモデルのみ自己発光を追加
                        if (mat.emissive !== undefined && isDark) {
                            mat.emissive = mat.color.clone().multiplyScalar(0.5);
                        }
                    });
                }
            });

            onLoad(model);
        },
        (progress) => { /* 進捗表示 */ },
        (error) => { onError(error); }
    );
}
```

**初期化フロー:**
1. `createVoyagerProbe()`でVoyagerプローブを作成
2. GLBモデルのロード時：Voyagerを非表示（`probe.visible = false`）
3. `loadGLBProbe()`でGLBモデルを非同期読み込み開始
4. 読み込み成功時：
   - シーンからVoyagerプローブを削除
   - GLBモデルを同じ位置に配置
   - `probe`参照を更新
5. 読み込み失敗時：
   - Voyagerを表示（`probe.visible = true`）
   - Voyagerプローブをフォールバックとして使用

**ロード中の表示制御:**
- GLBモデル選択時：ロード完了までVoyagerは非表示（チラつき防止）
- Voyager選択時：最初から表示
- ロード失敗時：Voyagerが自動的に表示される

**マテリアル調整:**
- **色の明るさ**: 1.1倍に調整（暗いモデルの視認性向上）
- **自己発光（Emissive）**: 明度判定により暗いモデルのみに適用
  - HSL色空間でLightness < 0.5の場合、自己発光を追加
  - 発光色：ベースカラーの50%（0.5倍）
  - 明るいモデルは自己発光なし（元の見た目を維持）
  - コンソールログで各マテリアルの明度と適用状況を出力
- **メタルネス**: 1.2倍に増加（金属的な反射を強調）
- **ラフネス**: 0.7倍に減少（表面を滑らかに）

**スケール・回転の調整:**
```typescript
model.scale.set(0.05, 0.05, 0.05);  // サイズ調整
model.rotation.y = Math.PI;          // 180度回転（向き調整）
```

**ロギング:**
- 読み込み進捗: `"Loading model: XX%"`
- 成功: `"GLB model loaded successfully: /models/space_fighter.glb"`
- 置き換え完了: `"Probe replaced with GLB model successfully"`
- 失敗: `"Failed to load GLB model, using Voyager probe as fallback"`

**利点:**
- **カスタマイズ性**: Blender等で作成した任意の3Dモデルを使用可能
- **フォールバック安全性**: ロード失敗時も動作継続
- **非同期処理**: ロード中もゲームは動作
- **スムーズな切り替え**: ロード中はVoyagerを非表示にすることでチラつきを防止

**制約事項:**
- GLB/GLTF形式のみ対応
- モデルのスケールと向きは手動調整が必要
- ファイルサイズが大きいとロードに時間がかかる

#### 3.7.3 探査機の自動回転（速度ベクトル追従）

**概要:**
探査機が進行方向（速度ベクトル）を向くように自動的に回転する機能。より自然で直感的な視覚表現を実現します。

**実装方式:**
- Quaternion補間（Slerp）による滑らかな回転
- 速度ベクトルから目標回転を計算
- 毎フレーム少しずつ回転（急激な変化を回避）

**実装箇所:** `src/lib/threeSetup.ts:801-824`

**アルゴリズム:**
```typescript
// 1. 速度チェック
const speed = state.velocity.length();
if (speed > 0.1) {  // 閾値以上の速度がある場合のみ

    // 2. 目標方向の計算
    const direction = state.velocity.clone().normalize();

    // 3. 目標回転行列の作成
    const targetMatrix = new THREE.Matrix4();
    targetMatrix.lookAt(
        new THREE.Vector3(0, 0, 0),
        direction.negate(),  // モデルの前方が逆向きなので反転
        new THREE.Vector3(0, 1, 0)
    );

    // 4. Quaternionに変換
    const targetQuaternion = new THREE.Quaternion();
    targetQuaternion.setFromRotationMatrix(targetMatrix);

    // 5. 滑らか補間（Slerp）
    const rotationSpeed = 0.15;  // 15%/フレーム
    probe.quaternion.slerp(targetQuaternion, rotationSpeed);
}
```

**パラメータ:**

| パラメータ | 値 | 説明 |
|-----------|---|------|
| **速度閾値** | 0.1 | この速度以下では回転しない（静止時の不要な回転を防止） |
| **回転速度** | 0.15 | 毎フレーム15%ずつ目標に近づく（0.0-1.0の範囲） |
| **Up Vector** | (0, 1, 0) | Y軸を上方向として使用 |
| **方向反転** | あり | `.negate()`で反転（モデルの前方が逆向きのため） |

**回転速度の調整:**
```typescript
const rotationSpeed = 0.15;  // デフォルト（滑らか）
const rotationSpeed = 0.05;  // より滑らか（ゆっくり）
const rotationSpeed = 0.30;  // より速く（キビキビ）
const rotationSpeed = 1.0;   // 即座に回転（補間なし）
```

**数学的背景:**
- **Slerp (Spherical Linear Interpolation)**: 球面線形補間
  - 2つのQuaternion間を最短経路で補間
  - 回転速度が一定で、ジンバルロックが発生しない
  - `quaternion.slerp(target, alpha)`: alphaの値（0-1）で補間率を制御

**方向反転の理由:**
3Dモデルの前方向は制作ソフトによって異なるため、`direction.negate()`で反転しています。
- Blender: -Y軸または+Y軸が前方
- Unity: +Z軸が前方
- 使用中のモデル: 反転が必要

**動作フロー:**
1. 探査機が推進力で加速
2. 速度ベクトルが変化
3. 速度が0.1以上なら回転処理開始
4. 現在の向きから目標向きへ徐々に回転
5. 滑らかに進行方向を向く

#### 3.7.4 動的モデル切り替え（状態保持）

**概要:**
シミュレーション実行中に探査機の3Dモデルをリアルタイムで切り替えできる機能。重要な点として、モデル切り替え時に探査機の物理状態（位置、速度、燃料など）を保持します。

**目的:**
- シミュレーション中断なしでモデルを変更
- 探査機の位置、速度、回転を保持
- スムーズなビジュアル切り替え

**実装方式:**
- 現在の探査機の状態を保存
- 新しいモデルをロード/作成
- 保存した状態を新しいモデルに適用
- シーン内で探査機を置き換え

**実装箇所:**
- `src/lib/threeSetup.ts:1081-1127` - `switchProbeModel()` 関数
- `src/components/GameCanvas.tsx:53-63` - モデル変更検知とswitchProbeModel呼び出し
- `src/components/GameCanvas.tsx:313` - useEffect依存配列からselectedModelを除外

**コード構造:**
```typescript
// src/lib/threeSetup.ts
function switchProbeModel(newModelPath: string | null) {
    // 1. 現在の状態を保存
    const currentPosition = probe.position.clone();
    const currentRotation = probe.quaternion.clone();

    if (newModelPath) {
        // 2. GLBモデルをロード
        loadGLBProbe(
            newModelPath,
            (loadedModel) => {
                // 3. 保存した状態を新しいモデルに適用
                loadedModel.position.copy(currentPosition);
                loadedModel.quaternion.copy(currentRotation);

                // 4. 古い探査機を削除
                scene.remove(probe);

                // 5. 新しい探査機を追加
                scene.add(loadedModel);
                probe = loadedModel;
            },
            (error) => {
                console.error('Failed to switch probe model:', error);
            }
        );
    } else {
        // Voyagerモデルを使用
        const newProbe = createVoyagerProbe();
        newProbe.position.copy(currentPosition);
        newProbe.quaternion.copy(currentRotation);

        scene.remove(probe);
        scene.add(newProbe);
        probe = newProbe;
    }
}
```

**React側の実装:**
```typescript
// src/components/GameCanvas.tsx
// モデル変更を検知
useEffect(() => {
    if (switchProbeModelRef.current && switchProbeModelRef.current.switchProbeModel) {
        const modelData = PROBE_MODELS.find(m => m.value === selectedModel);
        const probeModelPath = modelData?.path ?? null;
        switchProbeModelRef.current.switchProbeModel(probeModelPath);
    }
}, [selectedModel]);

// useEffectの依存配列からselectedModelを除外
// これによりモデル変更時にシーン全体が再初期化されない
}, [hudSetters, probeSpeedMult, gravityG, starMass]); // selectedModelを除外
```

**保持される状態:**
| 項目 | 保持状態 | 備考 |
|------|---------|------|
| **位置** | ✓ 保持 | `position.clone()`で保存 |
| **回転** | ✓ 保持 | `quaternion.clone()`で保存 |
| **速度** | ✓ 保持 | 物理エンジンのbodies配列に保存済み |
| **燃料** | ✓ 保持 | state.fuelに保存済み |
| **スリングショット回数** | ✓ 保持 | state.slingshotsに保存済み |
| **軌跡** | ✓ 保持 | trailPoints配列に保存済み |
| **距離** | ✓ 保持 | state.distanceに保存済み |

**動作フロー:**
1. ユーザーがドロップダウンから新しいモデルを選択
2. `selectedModel`状態が更新
3. useEffectが`selectedModel`の変更を検知
4. `switchProbeModel()`が呼び出される
5. 現在の探査機の位置と回転を保存
6. 新しいモデルをロード（非同期）
7. ロード完了後、保存した状態を新しいモデルに適用
8. シーン内で探査機を置き換え
9. シミュレーション継続（速度、燃料などはそのまま）

**利点:**
- **継続性**: シミュレーションを中断せずにビジュアルを変更
- **実験性**: 異なるモデルでの見た目を比較可能
- **ユーザー体験**: ゲームプレイを妨げない柔軟性
- **状態保持**: 物理演算の結果が失われない

**以前の実装との違い:**
| 項目 | 以前 | 現在 |
|------|-----|-----|
| **モデル変更時** | シーン全体を再初期化 | モデルのみを置き換え |
| **位置** | 初期位置にリセット | 現在位置を保持 |
| **速度** | 初期速度にリセット | 現在速度を保持 |
| **燃料** | 100%にリセット | 現在値を保持 |
| **軌跡** | クリア | 保持 |
| **useEffect依存配列** | selectedModelを含む | selectedModelを除外 |

**技術的詳細:**

**1. 状態のクローン:**
```typescript
const currentPosition = probe.position.clone();
const currentRotation = probe.quaternion.clone();
```
- `clone()`を使用して値をコピー（参照ではなく）
- これにより、元のオブジェクトが削除されても状態を保持

**2. 非同期ロードの処理:**
- GLBモデルは非同期でロードされる
- コールバック内で状態を適用することで、ロード完了を待つ
- Voyagerモデルは同期的に作成されるため即座に適用

**3. シーンの整合性:**
- 古い探査機をシーンから削除: `scene.remove(probe)`
- 新しい探査機を追加: `scene.add(newProbe)`
- probe参照を更新: `probe = newProbe`

**制約事項:**
- GLBモデルのロード中は一時的に探査機が見えなくなる可能性
- モデルによってスケールが異なるため、見た目のサイズが変わる場合がある
- 物理シミュレーションは継続するため、モデルロード中も探査機は移動し続ける

---

**最適化:**
- 速度が低い時は回転処理をスキップ（CPU負荷軽減）
- Quaternion計算は毎フレーム実行だが軽量

**既知の制約:**
- モデルによっては方向調整（`.negate()`の有無）が必要
- Up Vectorの選択もモデルに依存

#### 3.7.4 ドロップダウンメニューによるモデル選択

**概要:**
ユーザーがHUD上のドロップダウンメニューから探査機の3Dモデルをリアルタイムで選択・切り替えできる機能。15種類のモデルから自由に選択可能。

**実装方式:**
- モデルリストを定数として定義
- HUDにセレクトボックスを配置
- 選択変更時にシーン全体を再初期化してモデルを切り替え

**実装箇所:**
- `src/app/page.tsx:16-33` - PROBE_MODELS定数（モデルリスト）
- `src/app/page.tsx:53` - selectedModel状態管理
- `src/components/HUD.tsx:131-145` - ドロップダウンUI
- `src/components/GameCanvas.tsx:50-55` - モデルパス取得とthreeSetup連携
- `src/lib/threeSetup.ts:193, 290-320` - probeModelPathオプション対応
- `src/app/globals.css:602-644` - CSSスタイリング

**利用可能なモデル（15種類）:**

| value | label | ファイル名 |
|-------|-------|-----------|
| voyager | Voyager (Built-in) | null（組み込み） |
| space_fighter | Space Fighter | space_fighter.glb |
| voyager_satellite | Voyager Satellite | voyager_space_satellite__draft.glb |
| lucy_probe | Lucy NASA Probe | lucy__nasa_space_probe__free_download.glb |
| space_shuttle | Space Shuttle | space_shuttle.glb |
| space_shuttle_2 | Space Shuttle 2 | space_shuttle_2.glb |
| space_ship | Space Ship | space_ship.glb |
| space_ship_2 | Space Ship 2 | space_ship_2.glb |
| space_fighter_3 | Space Fighter 3 | space_fighter_3.glb |
| sputnik | Retro Sputnik | space_retro_sputnik.glb |
| unipersonal | Unipersonal Vessel | unipersonal_space_vessel.glb |
| yamato_2205 | Yamato 2205 | space_battleship_yamato_2205.glb |
| yamato_refit | Yamato Refit | space_battleship_yamato_refit.glb |
| station_2001 | Space Station (2001) | space_station_v_2001_a_space_odyssey.glb |

**UI配置:**
```
HUD上部: [設定] [重力井戸☑] | [モデル: ▼Space Fighter] | 状態: Running...
```

ドロップダウンは重力井戸チェックボックスの右隣に配置。

**データ構造:**
```typescript
export const PROBE_MODELS = [
    { value: 'voyager', label: 'Voyager (Built-in)', path: null },
    { value: 'space_fighter', label: 'Space Fighter', path: '/models/space_fighter.glb' },
    // ... 他のモデル
];
```

**状態管理フロー:**
1. ユーザーがドロップダウンでモデルを選択
2. `selectedModel` stateが更新される
3. `GameCanvas`の`useEffect`が`selectedModel`の変更を検知
4. `PROBE_MODELS`から対応するモデルのpathを取得
5. `initThreeJS()`に`probeModelPath`を渡してシーン再初期化
6. GLBローダーが新しいモデルを読み込み
7. 探査機が新しいモデルに置き換わる

**シーン再初期化:**
```typescript
// GameCanvas.tsx
const modelData = PROBE_MODELS.find(m => m.value === selectedModel);
const probeModelPath = modelData?.path ?? null;

let threeObj = initThreeJS(canvas, {
    probeSpeedMult,
    G: gravityG,
    starMass,
    gravityGridEnabled,
    probeModelPath  // 選択されたモデルのパス
});
```

**threeSetupでの処理:**
```typescript
// threeSetup.ts
const modelPath = options?.probeModelPath;
if (modelPath) {
    // GLBモデルをロード
    loadGLBProbe(modelPath, onLoad, onError);
} else {
    // 組み込みVoyagerプローブを使用
    console.log('Using built-in Voyager probe');
}
```

**CSSスタイリング:**
```css
.model-selector {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 4px 8px;
    font-size: 12px;
    color: #0ff;
}

.model-dropdown {
    background: rgba(0, 20, 40, 0.9);
    color: #0ff;
    border: 1px solid #0ff;
    border-radius: 3px;
    padding: 3px 6px;
    font-size: 11px;
    transition: all 0.2s ease;
}

.model-dropdown:hover {
    border-color: #0f0;
}
```

**依存関係の追加:**
```typescript
// GameCanvas.tsx useEffect dependencies
}, [hudSetters, probeSpeedMult, gravityG, starMass, selectedModel]);
```

`selectedModel`が変更されるとシーン全体が再初期化される。

**利点:**
- **多様性**: 15種類のモデルから選択可能
- **即座の反映**: ドロップダウン変更で即座に切り替わる
- **拡張性**: `PROBE_MODELS`配列に追加するだけで新モデル対応
- **フォールバック**: 組み込みVoyagerがあるため、GLB無しでも動作

**ユーザビリティ:**
- シンプルで直感的な操作
- 視覚的フィードバック（ホバー時のハイライト）
- サイバーパンク風のデザインで統一感

**注意事項:**
- モデルファイルは`public/models/`に配置する必要がある
- 各モデルの向き設定は`PROBE_MODELS`配列のorientation項目で個別調整

**改善済み:**
- ✓ モデル切り替え時に状態を保持する機能（3.7.4で実装）
- ✓ モデルごとに最適な回転を事前設定（3.7.5で実装）
- ✓ 長手方向の自動検出と進行方向への自動配置（3.7.5で実装）

#### 3.7.5 モデル個別回転設定と長手方向自動検出

**概要:**
各3Dモデルの形状に応じて、長手方向を自動的に検出し、進行方向に合わせて適切に回転させる機能。モデルごとに個別の回転設定を持ち、柔軟な方向制御を実現します。

**目的:**
- モデルの先頭（前方）を進行方向に向ける
- モデルの長手方向（最長軸）を自動検出
- モデルごとに異なる回転設定を適用
- 将来的なルール追加に対応した拡張性

**実装方式:**
1. バウンディングボックスから各軸（X, Y, Z）の長さを計算
2. 最長軸を検出
3. 最長軸が進行方向（Z軸）と一致するよう回転
4. モデルごとの`invertDirection`設定で方向を反転

**実装箇所:**
- `src/app/page.tsx:16-31` - PROBE_MODELSにorientation設定を追加
- `src/lib/threeSetup.ts:136-200` - loadGLBProbe関数での長手方向検出と自動回転
- `src/lib/threeSetup.ts:916-923` - 速度追従時のinvertDirection対応
- `src/components/GameCanvas.tsx:75, 61` - orientation情報の伝達

**orientation設定の構造:**
```typescript
// src/app/page.tsx
export const PROBE_MODELS = [
    {
        value: 'space_fighter',
        label: 'Space Fighter',
        path: '/models/space_fighter.glb',
        orientation: {
            autoAlign: true,        // 長手方向を自動検出して進行方向に合わせる
            rotationY: undefined,   // 手動Y軸回転（ラジアン、オプション）
            invertDirection: true   // 方向を反転（後ろ向きモデル用）
        }
    },
    // ...
];
```

**設定パラメータ:**
| パラメータ | 型 | デフォルト | 説明 |
|-----------|-----|----------|------|
| **autoAlign** | boolean | false | 長手方向を自動検出してZ軸に合わせる |
| **rotationY** | number | undefined | 手動Y軸回転（ラジアン、autoAlignの前に適用） |
| **invertDirection** | boolean | true | 速度追従時に方向を反転するか |

**長手方向の自動検出アルゴリズム:**
```typescript
// src/lib/threeSetup.ts:167-174
// Calculate bounding box
const box = new THREE.Box3().setFromObject(model);
const size = box.getSize(new THREE.Vector3());

// Determine longest axis
let longestAxis = 'z'; // default
if (size.x > size.y && size.x > size.z) {
    longestAxis = 'x';
} else if (size.y > size.x && size.y > size.z) {
    longestAxis = 'y';
}
```

**自動回転の適用:**
```typescript
// src/lib/threeSetup.ts:183-193
if (orientation?.autoAlign) {
    if (longestAxis === 'x') {
        // Rotate 90 degrees to align X with Z
        model.rotation.y = Math.PI / 2;
    } else if (longestAxis === 'y') {
        // Rotate 90 degrees around X to align Y with Z
        model.rotation.x = Math.PI / 2;
    }
    // If longestAxis === 'z', no additional rotation needed
}
```

**回転パターン:**
| 最長軸 | 回転処理 | 結果 |
|--------|---------|------|
| **X軸** | Y軸周りに90度回転 | X軸がZ軸に一致 |
| **Y軸** | X軸周りに90度回転 | Y軸がZ軸に一致 |
| **Z軸** | 回転なし | そのまま |

**invertDirection機能:**
```typescript
// src/lib/threeSetup.ts:916-923
const orientationConfig = (probe as any).orientationConfig;
const shouldInvert = orientationConfig?.invertDirection ?? true;

if (shouldInvert) {
    direction.negate(); // 方向を反転
}
```

- モデルが後ろ向きにロードされる場合は`invertDirection: true`
- モデルが前向きにロードされる場合は`invertDirection: false`

**デバッグ情報:**
コンソールログに以下の情報が出力されます：
```
Model dimensions: 12.50 x 5.30 x 8.20
Auto-scaling to 15 units (scale: 1.2000)
Longest axis: x (12.50 units)
Auto-aligned: Rotated X-axis to face forward
```

**現在の設定例:**
```typescript
// ほとんどのモデルは後部が先頭を向いているため invertDirection: true
{ value: 'space_fighter', orientation: { autoAlign: true, invertDirection: true } },
{ value: 'space_shuttle', orientation: { autoAlign: true, invertDirection: true } },
{ value: 'voyager', orientation: { autoAlign: true, invertDirection: true } },
```

**利点:**
- **自動化**: 手動で各モデルの回転角度を調整する必要がない
- **柔軟性**: モデルごとに個別設定が可能
- **拡張性**: 将来的に新しいルール（rotationX, rotationZなど）を追加可能
- **デバッグ容易**: コンソールログで各モデルの検出結果を確認可能

**将来の拡張可能性:**
```typescript
orientation: {
    autoAlign: true,
    rotationX: Math.PI / 4,  // X軸回転を追加
    rotationZ: Math.PI / 2,  // Z軸回転を追加
    scaleBySpeed: true,      // 速度に応じてスケール変更
    pitchWithVelocity: true, // ピッチ角を速度に応じて調整
}
```

**技術的詳細:**

**1. モデル情報の保存:**
```typescript
// src/lib/threeSetup.ts:200
(model as any).orientationConfig = orientation;
```
- ロード時のorientation設定をモデルオブジェクトに保存
- 速度追従時に参照される

**2. 状態の引き継ぎ:**
```typescript
// src/lib/threeSetup.ts:1124
function switchProbeModel(newModelPath: string | null, orientation?: {...}) {
    // orientationを新しいモデルに渡す
    loadGLBProbe(modelPath, onLoad, onError, orientation);
}
```

**3. 統合:**
- initThreeJS: 初期ロード時にorientationを適用
- switchProbeModel: モデル切り替え時にorientationを適用
- 速度追従ロジック: invertDirectionを考慮して方向を計算

**制約事項:**
- バウンディングボックスベースなので、複雑な形状では最適でない場合がある
- 回転は各軸90度単位のみ（中間角度は手動設定が必要）
- Y軸とX軸の同時回転は現在未対応

**調整方法:**
特定のモデルの向きが正しくない場合：
1. ブラウザのコンソールログで`Longest axis`を確認
2. `invertDirection`を反転（true ↔ false）
3. 必要に応じて`rotationY`を手動設定
4. ブラウザをリロードして確認

#### 3.7.6 ブースター発光機能（推進時のみ）

**概要:**
探査機が推進操作（矢印キー入力）を行っている時のみ、ブースター部分が白く発光する視覚効果。推進の有無を直感的にフィードバックします。

**実装方式:**

*発光トリガー:*
- 矢印キー（↑↓←→）が押されている
- かつ燃料が残っている（`state.fuel > 0`）

*発光仕様:*
```typescript
// 推進中
emissive: 0xffffff        // 白色
emissiveIntensity: 6.0    // 強い発光

// 推進停止時
emissive: originalEmissive  // 元の発光色
emissiveIntensity: 1.0      // 通常強度
```

**実装詳細:**

*GLBモデル読み込み時（threeSetup.ts:385-445）:*
```typescript
// 手動でブースターマテリアルを登録
const thrusterMaterials: any[] = [];

// TODO: モデル別にブースターメッシュを指定
model.traverse((child: any) => {
    if (child.isMesh && child.name === 'thruster_mesh_name') {
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        materials.forEach((mat: any) => {
            if (mat.emissive !== undefined) {
                thrusterMaterials.push(mat);
                (mat as any).originalEmissive = mat.emissive.clone();
            }
        });
    }
});

// モデルに保存
(model as any).thrusterMaterials = thrusterMaterials;
```

*ゲームループでの発光制御（GameCanvas.tsx:302-323）:*
```typescript
// 推進状態を判定
const isThrustingNow = (inputState.left || inputState.right ||
                        inputState.up || inputState.down) &&
                        state.fuel > 0;

// ブースターマテリアルの発光を更新
if (probe && (probe as any).thrusterMaterials) {
    const thrusterMats = (probe as any).thrusterMaterials;
    thrusterMats.forEach((mat: any) => {
        if (mat.emissive) {
            if (isThrustingNow) {
                mat.emissive.setHex(0xffffff);
                mat.emissiveIntensity = 6.0;
            } else {
                if (mat.originalEmissive) {
                    mat.emissive.copy(mat.originalEmissive);
                }
                mat.emissiveIntensity = 1.0;
            }
        }
    });
}
```

**カスタマイズ:**

*発光強度の調整:*
- `mat.emissiveIntensity = 6.0` の値を変更
- 推奨範囲: 2.0（控えめ）〜 8.0（非常に強い）

*ブースターメッシュの指定:*
1. ブラウザのコンソールでモデルのメッシュ名を確認
2. `threeSetup.ts` の TODO セクション（430-442行目）で該当メッシュを指定
3. 複数メッシュを追加可能

**Bloomエフェクトとの連携:**
- 発光マテリアルはポストプロセッシングの Bloom エフェクトと自動連携
- 推進時にブースターから光彩が広がる演出が自動的に適用される

**注意事項:**
- 燃料切れ時は発光しない（推進できないため）
- ブースターメッシュは手動で指定する必要がある（自動検出なし）
- GLBモデルのマテリアルに `emissive` プロパティが必要

**エミッシブ光のトレイル（推進エフェクト）:**

エミッシブパーツから後方に伸びる高度な3Dライトトレイルを表示します（実装: `threeSetup.ts:467-582`, `GameCanvas.tsx:349-356`）。

**概要:**
探査機の推進器から美しい光の軌跡を生成するシステム。上矢印キー（前進推進）を押している間のみ表示され、グラデーション効果、チューブ形状、グロー効果を組み合わせた映画的なビジュアルを実現します。

**主な特徴:**
1. **チューブ形状の3Dトレイル** - 平面的な線ではなく、立体的な円柱状の光跡
2. **2層構造** - 内側の明るいコアと外側の柔らかいオーラで深みのある表現
3. **グラデーション効果** - カスタムシェーダーによる滑らかなフェードアウト
4. **Bloomエフェクト連携** - AdditiveBlendingで既存のポストプロセッシングと統合
5. **入力連動表示** - 上矢印キー押下時のみ表示（燃料残量も考慮）

**技術仕様:**

**ジオメトリ:**
- **形状**: TubeGeometry（円柱状）
- **長さ**: 1000単位（探査機から後方へ伸びる）
- **方向**: Y軸正方向（ローカル座標系）
- **内側コアの半径**: 0.15単位
- **外側オーラの半径**: 0.375単位（内側の2.5倍）
- **円周セグメント**: 8（滑らかな円形）
- **長さ方向セグメント**: 32（グラデーション用）

**マテリアル:**
- **タイプ**: ShaderMaterial（カスタムシェーダー）
- **色**: エミッシブマテリアルの色を継承
- **ブレンディング**: THREE.AdditiveBlending（光の加算合成）
- **透明度**: 動的（グラデーションで変化）
- **depthWrite**: false（透明度の正しいレンダリング）
- **side**: THREE.DoubleSide（どの角度からも見える）

**シェーダー実装:**

内側コア（明るい）:
```glsl
// Vertex Shader
varying float vDistance;
void main() {
    vDistance = uv.x; // 0（探査機側）〜 1（末端）
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}

// Fragment Shader
uniform vec3 color;
uniform float glowIntensity; // 2.0
varying float vDistance;

void main() {
    float alpha = 1.0 - vDistance;
    alpha = pow(alpha, 2.0); // 指数関数的減衰
    float brightness = 1.0 + (1.0 - vDistance) * glowIntensity;
    gl_FragColor = vec4(color * brightness, alpha * 0.6);
}
```

外側オーラ（柔らかい）:
```glsl
// Fragment Shader（Vertex Shaderは同じ）
uniform vec3 color;
uniform float glowIntensity; // 1.0
varying float vDistance;

void main() {
    float alpha = 1.0 - vDistance;
    alpha = pow(alpha, 3.0); // より急速な減衰
    float brightness = 0.5 + (1.0 - vDistance) * glowIntensity;
    gl_FragColor = vec4(color * brightness, alpha * 0.2);
}
```

**表示制御:**

**初期状態:**
- すべての光跡は `visible = false` で非表示
- GLBモデルのロード時に `model.lightTrails` 配列に保存

**実行時制御（GameCanvas.tsx）:**
```typescript
if (probe && (probe as any).lightTrails) {
    const isForwardThrusting = inputState.up && state.fuel > 0;
    const lightTrails = (probe as any).lightTrails;
    lightTrails.forEach((trail: any) => {
        trail.visible = isForwardThrusting;
    });
}
```

**表示条件:**
- `inputState.up === true`（上矢印キーが押されている）
- `state.fuel > 0`（燃料が残っている）

**データ構造:**

モデルに保存されるプロパティ:
```typescript
(model as any).lightTrails = [
    lightTrail1,      // 内側コア（メッシュ1）
    outerLightTrail1, // 外側オーラ（メッシュ1）
    lightTrail2,      // 内側コア（メッシュ2）
    outerLightTrail2, // 外側オーラ（メッシュ2）
    // ... エミッシブメッシュごとに2つ
];
```

**パフォーマンス考慮:**

- **メッシュ数**: エミッシブメッシュ数 × 2（コア + オーラ）
- **頂点数**: 各チューブあたり約256頂点（8 × 32）
- **ドローコール**: visible = false の間は描画されない
- **シェーダー**: 軽量な計算（UV座標ベース）
- **メモリ**: ジオメトリとマテリアルは事前生成、実行時の生成なし

**技術的実装の詳細:**

**モデルロード時の処理（threeSetup.ts）:**

1. **lightTrails配列の初期化**:
```typescript
const lightTrails: any[] = [];
```

2. **エミッシブメッシュの検出とトレイル生成**:
```typescript
model.traverse((child: any) => {
    if (child.isMesh && mat.emissive && mat.emissive.getHex() !== 0x000000) {
        // チューブジオメトリ作成
        const curve = new THREE.LineCurve3(
            new THREE.Vector3(0, 0, 0),
            new THREE.Vector3(0, trailLength, 0)
        );
        const tubeGeometry = new THREE.TubeGeometry(/*...*/);

        // シェーダーマテリアル作成
        const trailMaterial = new THREE.ShaderMaterial({/*...*/});

        // メッシュ生成と追加
        const lightTrail = new THREE.Mesh(tubeGeometry, trailMaterial);
        lightTrail.visible = false;
        child.add(lightTrail);
        lightTrails.push(lightTrail, outerLightTrail);
    }
});
```

3. **モデルへの保存**:
```typescript
(model as any).lightTrails = lightTrails;
```

**プローブ参照の維持（重要）:**

GLBモデルロード後、元の `probe` オブジェクトの参照を維持するため、子要素とプロパティをコピー:

```typescript
// 既存の子要素をクリア
while (probe.children.length > 0) {
    probe.remove(probe.children[0]);
}

// loadedModelから子要素を移動
while (loadedModel.children.length > 0) {
    const child = loadedModel.children[0];
    loadedModel.remove(child);
    probe.add(child);
}

// プロパティのコピー
probe.rotation.copy(loadedModel.rotation);
probe.scale.copy(loadedModel.scale);
probe.visible = true;
(probe as any).thrusterMaterials = (loadedModel as any).thrusterMaterials;
(probe as any).lightTrails = (loadedModel as any).lightTrails;
(probe as any).orientationConfig = (loadedModel as any).orientationConfig;
```

これにより、GameCanvas.tsxで保持している `probe` 参照が新しいモデルのプロパティにアクセスできます。

**カスタマイズ:**

**長さ調整:**
```typescript
const trailLength = 1000; // 推奨: 100〜1000
```

**太さ調整:**
```typescript
const trailRadius = 0.15;        // 内側コア
const outerRadius = trailRadius * 2.5; // 外側オーラ（比率で調整）
```

**明るさ調整:**
```typescript
// シェーダーのuniformsで調整
uniforms: {
    glowIntensity: { value: 2.0 } // 内側: 1.0〜3.0
}
uniforms: {
    glowIntensity: { value: 1.0 } // 外側: 0.5〜2.0
}
```

**透明度調整:**
```typescript
// Fragment Shader内で調整
gl_FragColor = vec4(color * brightness, alpha * 0.6); // 0.3〜1.0
gl_FragColor = vec4(color * brightness, alpha * 0.2); // 0.1〜0.5
```

**色の変更:**
デフォルトではエミッシブカラーを使用。独自の色を指定する場合:
```typescript
uniforms: {
    color: { value: new THREE.Color(0x00ffff) } // カスタムカラー
}
```

**方向変更:**
```typescript
const curve = new THREE.LineCurve3(
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 0, -lineLength) // Z軸負方向など
);
```

**トラブルシューティング:**

**光跡が表示されない:**
1. 上矢印キーを押しているか確認
2. 燃料が残っているか確認（`state.fuel > 0`）
3. コンソールで `probe.lightTrails` が存在するか確認
4. エミッシブマテリアルがGLBモデルに含まれているか確認

**光跡が見えにくい:**
1. Bloomエフェクトの強度を上げる（`threeSetup.ts` の `UnrealBloomPass` パラメータ）
2. `glowIntensity` の値を増やす
3. トレイルの太さ（`trailRadius`）を増やす
4. 背景が明るすぎる場合は環境光を下げる

**パフォーマンスが低い:**
1. `tubularSegments` を減らす（32 → 16）
2. `radialSegments` を減らす（8 → 6）
3. エミッシブメッシュの数を減らす
4. 外側オーラを無効化（コアのみ使用）

**注意事項:**
- 光跡はエミッシブマテリアル（`emissive`プロパティ）を持つメッシュにのみ追加されます
- GLBモデルに適切なエミッシブ設定が必要です
- シェーダーはWebGL対応ブラウザが必要です
- モバイルデバイスでは性能に応じて調整が必要な場合があります

### 3.8 軌道可視化

**惑星公転軌道の表示:**

全ての惑星の公転軌道を視覚的に表示します（実装: `threeSetup.ts:269-300`）。

**仕様:**
- **形状**: 円形の線（LineBasicMaterial）
- **半径**: 各惑星の軌道半径（rAU × AU）
- **セグメント数**: 128（滑らかな円を描画）
- **色**: 各惑星の色に対応
- **透明度**: 30%（opacity: 0.3）
- **目的**: 太陽系の構造を理解しやすくし、軌道計画の参考にする

**実装例:**
```typescript
for (const pd of solarDefs) {
    const orbitRadius = pd.rAU * AU;
    const segments = 128;
    const points: THREE.Vector3[] = [];

    for (let i = 0; i <= segments; i++) {
        const theta = (i / segments) * Math.PI * 2;
        const x = Math.cos(theta) * orbitRadius;
        const z = Math.sin(theta) * orbitRadius;
        points.push(new THREE.Vector3(x, 0, z));
    }

    const orbitGeometry = new THREE.BufferGeometry().setFromPoints(points);
    const orbitMaterial = new THREE.LineBasicMaterial({
        color: pd.color,
        transparent: true,
        opacity: 0.3
    });

    const orbitLine = new THREE.Line(orbitGeometry, orbitMaterial);
    scene.add(orbitLine);
}
```

### 3.9 星フィールド（背景星）

探査機の移動時にスピード感を演出するため、背景に大量の星を表示します。

#### 3.9.1 概要

**目的:**
- 探査機の高速移動時にスピード感を演出
- パララックス効果により視覚的な深度を表現
- 宇宙空間の臨場感を向上

**実装方式:**
- 静的な星フィールド（色のバリエーション付き）
- Three.jsのPointsMaterialを使用した効率的なレンダリング

#### 3.9.2 仕様

**星の数:** 8,000個

**配置:**
- 球状にランダム配置（半径5,000-15,000シーン単位）
- 球面座標系を使用した均等分布
- 探査機を中心とした広大な範囲をカバー

**色のバリエーション:**
| 色 | 比率 | RGB値 | 説明 |
|----|------|-------|------|
| 純白 | 70% | (1.0, 1.0, 1.0) | ほとんどの星 |
| 青白い | 15% | (0.8, 0.9, 1.0) | 高温星を表現 |
| 黄白い | 15% | (1.0, 0.95, 0.8) | 低温星を表現 |

**視覚プロパティ:**
- **サイズ**: 10ピクセル
- **サイズ減衰**: 有効（距離に応じてサイズが変化）
- **透明度**: 80%（opacity: 0.8）
- **頂点カラー**: 各星が個別の色を持つ

#### 3.9.3 実装詳細

**実装箇所:** `src/lib/threeSetup.ts:166-221`

**コード例:**
```typescript
function createStarField() {
    const starCount = 8000;
    const starGeometry = new THREE.BufferGeometry();
    const starPositions = new Float32Array(starCount * 3);
    const starColors = new Float32Array(starCount * 3);

    for (let i = 0; i < starCount; i++) {
        // Position: random spherical distribution
        const radius = 5000 + Math.random() * 10000; // 5000-15000 range
        const theta = Math.random() * Math.PI * 2;   // 0-2π
        const phi = Math.acos(2 * Math.random() - 1); // 0-π (uniform sphere)

        starPositions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
        starPositions[i * 3 + 1] = radius * Math.sin(phi) * Math.sin(theta);
        starPositions[i * 3 + 2] = radius * Math.cos(phi);

        // Color: mostly white, occasionally bluish or yellowish
        const colorChoice = Math.random();
        if (colorChoice < 0.7) {
            // White
            starColors[i * 3] = 1;
            starColors[i * 3 + 1] = 1;
            starColors[i * 3 + 2] = 1;
        } else if (colorChoice < 0.85) {
            // Bluish white
            starColors[i * 3] = 0.8;
            starColors[i * 3 + 1] = 0.9;
            starColors[i * 3 + 2] = 1;
        } else {
            // Yellowish white
            starColors[i * 3] = 1;
            starColors[i * 3 + 1] = 0.95;
            starColors[i * 3 + 2] = 0.8;
        }
    }

    starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    starGeometry.setAttribute('color', new THREE.BufferAttribute(starColors, 3));

    const starMaterial = new THREE.PointsMaterial({
        size: 10,
        vertexColors: true,
        sizeAttenuation: true,
        transparent: true,
        opacity: 0.8
    });

    const stars = new THREE.Points(starGeometry, starMaterial);
    scene.add(stars);
}
```

#### 3.9.4 スピード感の演出メカニズム

**パララックス効果:**
1. 探査機が移動するとカメラも動く（追従視点または自由視点）
2. 背景の星が相対的に流れて見える
3. 近くの星は速く、遠くの星はゆっくり動く（視差効果）
4. 速度が速いほど星の流れも速くなる

**最も効果が顕著な状況:**
- **探査機追従視点**: 星が前方から流れてくる感覚
- **高速移動時**: スイングバイ後の加速直後
- **燃料を使った連続推進**: 加速感が視覚的に伝わる

**視点別の見え方:**
| 視点モード | 星の見え方 | スピード感 |
|-----------|-----------|----------|
| 探査機追従 | 前方から流れてくる | ⭐⭐⭐⭐⭐ |
| 真上視点 | 軌跡と星が同時に見える | ⭐⭐⭐ |
| 自由視点 | カメラ操作に応じて変化 | ⭐⭐⭐⭐ |

#### 3.9.5 パフォーマンス最適化

**効率的なレンダリング:**
- `BufferGeometry`を使用（頂点データを効率的に管理）
- `PointsMaterial`を使用（軽量なレンダリング）
- 静的オブジェクト（毎フレーム更新不要）

**パフォーマンス影響:**
- 8,000個の点のレンダリング
- GPU負荷：低（PointsMaterialは軽量）
- CPU負荷：なし（静的オブジェクト）

**想定パフォーマンス:**
- 60 FPS維持（一般的なGPU）
- 他の描画要素（惑星、軌道、UI）との併用でも問題なし

#### 3.9.6 デザイン上の意図

**元のHTML版との対応:**
元の`space_probe_game.html`では、白い点として星を表示していました。これにより：
- 探査機の移動がより実感できた
- スイングバイの速度増加が視覚的に明確だった
- ゲームプレイの没入感が向上していた

**今回の実装での改善点:**
- 色のバリエーションで視覚的な深度を追加
- より現実的な星空の表現
- Three.jsの機能を活用した高品質なレンダリング

### 3.10 燃料システム

探査機の推進操作（矢印キー入力）には燃料が必要です。燃料が切れると推進できなくなり、スイングバイを活用した効率的な軌道設計が重要になります。

#### 3.10.1 基本仕様

**初期燃料:**
- 100.0%

**燃料消費方式:**
- delta-v比例消費方式（案B）
- 適用したdelta-vの大きさに比例して燃料を消費

**消費計算式:**
```typescript
dvMagnitude = √(dv_x² + dv_y² + dv_z²)
fuelConsumed = dvMagnitude × FUEL_CONSUMPTION_RATE
fuel = max(0, fuel - fuelConsumed)
```

**定数:**
```typescript
FUEL_CONSUMPTION_RATE = 1.0  // threeSetup.ts:38
dvScale = 0.02              // GameCanvas.tsx:95 (単一方向推進の delta-v)
```

#### 3.10.2 消費量の例

| 操作 | delta-v | 消費量 (%) | 可能回数 |
|------|---------|-----------|---------|
| 単一方向 (↑のみ) | 0.02 | 0.02 | 5000回 (約83秒) |
| 斜め推進 (↑← 同時) | 0.028 | 0.028 | 3571回 (約60秒) |
| 4方向同時 | 0.04 | 0.04 | 2500回 (約42秒) |

**推進可能時間:**
- 単一方向連続推進: 約83秒 (60fps想定)
- 実際のゲームプレイ: 60-100秒程度（斜め推進やバースト推進を含む）

#### 3.10.3 燃料切れ時の挙動

**燃料が0%になった場合:**
1. **推進不可**: 矢印キーを押しても探査機は加速しない
2. **ステータス更新**: HUDのステータスが `Fuel Depleted` に変更される
3. **慣性航行**: 既存の速度は維持され、重力の影響を受け続ける
4. **スイングバイ可能**: 燃料がなくてもスイングバイは実行できる

**実装箇所:**
- `GameCanvas.tsx:152-171`: 燃料チェックと消費ロジック
- `threeSetup.ts:569-574`: ステータス更新ロジック

#### 3.10.4 実装詳細

**燃料消費ロジック（GameCanvas.tsx:152-171）:**
```typescript
if (dv[0] !== 0 || dv[1] !== 0 || dv[2] !== 0) {
    // Calculate fuel consumption based on delta-v magnitude
    const dvMagnitude = Math.sqrt(dv[0] * dv[0] + dv[1] * dv[1] + dv[2] * dv[2]);
    const fuelConsumed = dvMagnitude * PHYSICS_SCALE.FUEL_CONSUMPTION_RATE;

    // Check if enough fuel available
    if (state.fuel > 0) {
        // Consume fuel
        state.fuel = Math.max(0, state.fuel - fuelConsumed);

        // Apply thrust
        applyDeltaVToProbe(dv);
    }
    // If fuel depleted, thrust is not applied
}
```

**ステータス更新ロジック（threeSetup.ts:569-574）:**
```typescript
// Update status: check fuel first, then velocity
if (state.fuel <= 0) {
    state.status = 'Fuel Depleted';
} else {
    state.status = state.velocity.length() > 1e-3 ? 'Running' : 'Idle';
}
```

#### 3.10.5 ゲームデザインへの影響

**戦略性の向上:**
- プレイヤーは限られた燃料でいかに遠くへ到達するかを考える必要がある
- スイングバイは燃料を消費しないため、その価値が大幅に向上
- 効率的な軌道計画が重要になる

**難易度バランス:**
- 初心者: 木星・土星への到達に十分な燃料がある
- 中級者: 複数のスイングバイで燃料を節約する戦略が必要
- 上級者: 最小燃料での外縁天体到達を目指す

**スイングバイの価値:**
| 方法 | 速度増加 | 燃料消費 |
|------|---------|---------|
| 推進のみ | 制御可能 | 大量消費 |
| スイングバイ | 惑星質量に依存 | ゼロ |

木星スイングバイ1回で得られる速度増加（deltaV ≈ 0.5-2.0 scene units/sec）は、推進で得ようとすると燃料25-100%相当の価値があります。

#### 3.10.6 パラメータ調整

消費率を変更する場合：

```typescript
// 消費率を0.5にすると、推進可能時間が2倍
FUEL_CONSUMPTION_RATE: 0.5  // Easy mode

// 消費率を2.0にすると、推進可能時間が半分
FUEL_CONSUMPTION_RATE: 2.0  // Hard mode
```

**推奨値:** 1.0（デフォルト）
- バランスが良い
- スイングバイの価値を実感できる
- 初心者でも十分にプレイ可能

### 3.11 重力井戸グリッド可視化

重力による時空の歪みを視覚的に表現するため、恒星と惑星の重力ポテンシャルに応じて湾曲する3Dグリッドを表示できます。

#### 3.11.1 概要

**目的:**
- 重力の強さを視覚的に理解できるようにする
- 恒星や惑星周辺の重力井戸（gravity well）を3D表現
- 一般相対性理論的な時空の歪みの直感的な理解を促進

**実装方式:**
- Three.jsのPlaneGeometryをワイヤーフレーム表示
- 各頂点のY座標を重力ポテンシャルに応じて変形
- 通常のGridHelperと切り替え可能

#### 3.11.2 仕様

**グリッドサイズ:** 7000 × 7000 シーン単位（通常グリッドと同一）

**分割数:** 200 × 200（高解像度で滑らかな曲面を実現）

**配置:**
- XZ平面（水平面）に配置
- グリッド外縁（遠方）をY=0付近に配置
- 惑星軌道平面と揃える

**視覚プロパティ:**
- **色**: 0xd3d3d3（ライトグレー）
- **ワイヤーフレーム**: 有効
- **透明度**: 0.05（非常に薄く、背景として機能）
- **マテリアル**: MeshBasicMaterial

#### 3.11.3 重力ポテンシャル計算

**基準ポテンシャル:**
- グリッドの4隅での重力ポテンシャルの平均値を基準として使用
- これにより、グリッド外縁がY=0付近に配置される

**頂点変形の計算式:**
```typescript
// 各頂点(x, z)での重力ポテンシャル
totalPotential = Σ (-(G × mass) / distance)  // 全天体の寄与

// 基準ポテンシャルとの相対値
relativeDepth = (totalPotential - referencePotential) × depthScale

// Y座標に適用
vertex.y = relativeDepth
```

**深さスケール係数:**
- `depthScale = 50`（視覚効果のための調整係数）
- この値により、太陽の重力井戸が視覚的に認識できる深さになる

#### 3.11.4 実装詳細

**実装箇所:** `src/lib/threeSetup.ts:72-93`, `738-806`

**グリッド生成:**
```typescript
const gridSize = 7000;
const gridDivisions = 200;
const gravityWellGeometry = new THREE.PlaneGeometry(gridSize, gridSize, gridDivisions, gridDivisions);
gravityWellGeometry.rotateX(-Math.PI / 2); // XZ平面に回転

const gravityWellMaterial = new THREE.MeshBasicMaterial({
    color: 0xd3d3d3,
    wireframe: true,
    transparent: true,
    opacity: 0.05
});

const gravityWellMesh = new THREE.Mesh(gravityWellGeometry, gravityWellMaterial);
scene.add(gravityWellMesh);
```

**更新ロジック:**
- 毎フレーム、全天体の位置に基づいてグリッドの頂点を再計算
- `stepSimulation`関数内で`updateGravityWellGrid()`を呼び出し
- 頂点位置の更新後、`computeVertexNormals()`で法線を再計算

#### 3.11.5 UI制御

**チェックボックス配置:**
- HUD内、設定ボタンの右隣
- `src/components/HUD.tsx:118-125`で実装

**表示形式:**
```
[グラフ] [ミッション] [操作方法] [設定] [✓ 重力井戸] | 状態:Running, ...
```

**動作:**
- チェックON: 重力井戸グリッドを表示、通常GridHelperを非表示
- チェックOFF: 通常GridHelperを表示、重力井戸グリッドを非表示

**状態管理:**
- `src/app/page.tsx:32`: `gravityGridEnabled`状態
- `src/components/GameCanvas.tsx`: propとして受け取り、Three.jsに伝達

#### 3.11.6 視覚効果の特徴

**太陽の重力井戸:**
- 中心部で最も深く湾曲
- 質量が333,000（地球質量比）のため、非常に顕著

**惑星の重力井戸:**
- 木星: 明確に認識可能な浅いくぼみ
- 土星: 木星より浅いが視認可能
- 地球・金星・火星: 非常に浅く、ほとんど見えない
- 質量比が正確に反映されている

**グリッド外縁:**
- Y=0付近に配置
- 惑星の軌道平面と視覚的に一致
- 遠方での基準面として機能

#### 3.11.7 パフォーマンス

**頂点数:** 200 × 200 = 40,000頂点

**更新頻度:** 毎フレーム（60 FPS）

**計算量:**
- 各頂点で全天体（9個）との距離計算
- 40,000 × 9 = 360,000回の距離計算/フレーム

**最適化:**
- 距離が0.1未満の場合はスキップ（ゼロ除算回避）
- 探査機（質量が小さい）はスキップ
- BufferGeometryによる効率的なGPU転送

**想定パフォーマンス:**
- 一般的なGPUで60 FPS維持
- CPU負荷: 中程度（頂点計算）
- GPU負荷: 低（ワイヤーフレーム描画）

#### 3.11.8 教育的価値

**物理的理解:**
- 重力が時空を歪める様子を視覚化
- 一般相対性理論の直感的な理解
- 惑星の質量と重力の関係を実感

**ゲームプレイへの貢献:**
- スイングバイのタイミングを視覚的に把握
- 重力の影響範囲を確認
- 軌道計画の参考になる

#### 3.11.9 通常グリッドとの比較

| 項目 | 通常グリッド | 重力井戸グリッド |
|------|------------|----------------|
| **分割数** | 1000 | 200 × 200 (40,000頂点) |
| **形状** | 平面、線のみ | 湾曲した平面、ワイヤーフレーム |
| **色** | 0x444444/0x222222 | 0xd3d3d3 |
| **透明度** | 不透明 | 0.05（非常に薄い） |
| **更新** | 静的 | 動的（毎フレーム更新） |
| **CPU負荷** | なし | 中 |
| **用途** | 基準面、スケール感 | 重力の視覚化 |

---

### 3.12 平面グリッド表示制御

平面グリッド（通常のGridHelper）の表示/非表示を独立して制御できる機能。重力井戸グリッドとは独立して、基準面としての平面グリッドを任意に切り替え可能。

#### 3.12.1 概要

**目的:**
- 基準面として機能する平面グリッドの表示を制御
- 重力井戸グリッドと独立して表示/非表示を切り替え
- ユーザーの視覚的好みに応じてUIをカスタマイズ

**実装方式:**
- Settingsパネル内にチェックボックスを配置
- 状態管理によりリアルタイムで表示切り替え
- Three.jsの`visible`プロパティで制御

#### 3.12.2 仕様

**グリッド仕様:**
- **タイプ**: `THREE.GridHelper`
- **サイズ**: 7000 × 7000 シーン単位
- **分割数**: 1000
- **色**: 0x444444（メイン線）、0x222222（サブ線）
- **配置**: XZ平面（Y=0）

**デフォルト状態:**
- 初期表示: ON（`gridEnabled = true`）
- ゲーム開始時から表示

#### 3.12.3 UI制御

**チェックボックス配置:**
- Settingsパネル内（Settings ボタンクリックで表示）
- "Show gravity well grid" の下に配置
- ラベル: "Show flat grid"

**実装箇所:**
- `src/components/SettingsPanel.tsx:74-83` - チェックボックスUI
- `src/components/HUD.tsx:24-25, 46-47, 217-218` - Props伝達
- `src/app/page.tsx:52, 105-106` - 状態管理

**表示形式:**
```
Settings パネル内:
  □ Show gravity well grid
  ☑ Show flat grid
```

#### 3.12.4 実装詳細

**状態管理:**
```typescript
// src/app/page.tsx:52
const [gridEnabled, setGridEnabled] = useState<boolean>(true);
```

**Three.js側の制御:**
```typescript
// src/lib/threeSetup.ts:242-243
const grid = new THREE.GridHelper(7000, 1000, 0x444444, 0x222222);
grid.visible = options?.gridEnabled ?? true;
scene.add(grid);

// src/lib/threeSetup.ts:1057-1059
function updateGrid(enabled: boolean) {
    grid.visible = enabled;
}
```

**リアルタイム更新:**
```typescript
// src/components/GameCanvas.tsx:45-51
const gridRef = useRef<any>(null);
useEffect(() => {
    if (gridRef.current && gridRef.current.updateGrid) {
        gridRef.current.updateGrid(gridEnabled);
    }
}, [gridEnabled]);
```

#### 3.12.5 重力井戸グリッドとの関係

**独立制御:**
- 平面グリッドと重力井戸グリッドは完全に独立
- 両方同時に表示可能
- 片方のみ、または両方非表示も可能

**表示パターン:**
| 平面グリッド | 重力井戸グリッド | 視覚効果 |
|------------|----------------|---------|
| ON | OFF | シンプルな基準面のみ |
| OFF | ON | 重力の歪みのみ可視化 |
| ON | ON | 基準面と重力歪みを重畳表示 |
| OFF | OFF | グリッドなし（星空のみ） |

**以前の実装との違い:**
- 以前: 重力井戸グリッドONで平面グリッド自動非表示
- 現在: 完全に独立した制御が可能

#### 3.12.6 利点

**視覚的柔軟性:**
- ユーザーの好みに応じてカスタマイズ
- 重力視覚化と基準面を同時表示可能

**教育的価値:**
- 平面グリッドで距離感を把握
- 重力井戸グリッドで物理現象を理解
- 両方の組み合わせで総合的な理解

**パフォーマンス:**
- 平面グリッドは静的なので負荷が低い
- 非表示にすることで描画負荷をわずかに削減

### 3.13 シミュレーション開始制御

ページロード時に物理シミュレーションを自動開始せず、ユーザーが明示的に開始ボタンをクリックするまで待機する機能。

#### 3.13.1 概要

**目的:**
- ページロード直後に探査機が動き出すことを防止
- ユーザーが準備できてからシミュレーションを開始
- 初期状態を確認してから操作を始められる

**実装方式:**
- 初期画面に "Free mode Start" ボタンを全画面オーバーレイで表示
- ボタンクリックまで物理演算を一時停止
- 3Dシーンは描画されるが、物理シミュレーションは動かない

#### 3.13.2 仕様

**初期状態:**
- ステータス表示: "Stopped"（従来は "Running" で開始）
- 物理シミュレーション: 停止（探査機は静止）
- 3D描画: 有効（シーンは表示される）
- カメラ操作: 無効（開始前は操作不可）

**開始ボタン:**
- テキスト: "Free mode Start"
- 配置: 画面中央
- スタイル: サイバーパンク風（シアン色のボーダー、グラデーション背景）
- サイズ: 大型（padding: 30px 60px、font-size: 32px）

**ボタンクリック後:**
- オーバーレイが消える
- 物理シミュレーション開始
- ステータスが "Running" に変更
- カメラ操作が有効になる

#### 3.13.3 UI実装

**スタートスクリーンオーバーレイ:**
```css
.start-screen {
    position: fixed;
    top: 0;
    left: 0;
    width: 100vw;
    height: 100vh;
    display: flex;
    justify-content: center;
    align-items: center;
    background: rgba(0, 0, 0, 0.85);
    z-index: 1000;
    backdrop-filter: blur(5px);
}
```

**ボタンスタイル:**
```css
.start-button {
    background: linear-gradient(135deg, rgba(0, 255, 255, 0.2), rgba(0, 255, 0, 0.2));
    border: 3px solid #0ff;
    color: #0ff;
    padding: 30px 60px;
    font-size: 32px;
    /* ホバー・アクティブ時のエフェクト付き */
}
```

#### 3.13.4 実装詳細

**状態管理:**
```typescript
// src/app/page.tsx:41
const [isSimulationStarted, setIsSimulationStarted] = useState<boolean>(false);

// src/app/page.tsx:34
const [status, setStatus] = useState<string>('Stopped');
```

**HUDコンポーネント:**
```typescript
// src/components/HUD.tsx:99-108
{!isSimulationStarted && (
    <div className="start-screen">
        <button
            className="start-button"
            onClick={() => setIsSimulationStarted(true)}
        >
            Free mode Start
        </button>
    </div>
)}
```

**物理シミュレーション制御:**
```typescript
// src/components/GameCanvas.tsx:32, 40-42
const isSimulationStartedRef = useRef<boolean>(isSimulationStarted);

useEffect(() => {
    isSimulationStartedRef.current = isSimulationStarted;
}, [isSimulationStarted]);

// src/components/GameCanvas.tsx:141-232
accumulator += delta;
// Only run physics simulation if simulation has started
if (isSimulationStartedRef.current) {
    while (accumulator >= fixedTimeStep) {
        // ... 物理演算処理 ...
        stepSimulation(fixedTimeStep);
    }
} else {
    // Reset accumulator when simulation is paused to prevent time buildup
    accumulator = 0;
}
```

#### 3.13.5 技術的詳細

**useRefパターンの使用:**
- `isSimulationStarted` をuseRefで管理してアニメーションループ内で参照
- props変更時にuseEffectで同期
- アニメーションフレームごとに最新の状態を確認

**accumulator のリセット:**
- シミュレーション停止中は accumulator を 0 にリセット
- 開始時に時間が溜まっていて急激に進むことを防止

**描画とシミュレーションの分離:**
- `requestAnimationFrame` は常に実行（描画は継続）
- `stepSimulation` のみを条件分岐で制御
- 3Dシーンは表示されるが物理演算のみ停止

#### 3.13.6 利点

**ユーザビリティ:**
- ユーザーが意図しないタイミングで探査機が動き出さない
- 初期状態を確認してから開始できる
- 設定を調整してからスタート可能

**視覚的フィードバック:**
- ステータス表示 "Stopped" で明確に停止状態を示す
- 大きなボタンで操作が直感的
- サイバーパンク風デザインでゲームの雰囲気を強調

**技術的利点:**
- 物理演算を停止することでCPU負荷を削減
- 初期化処理と実行を明確に分離
- デバッグやテストが容易

### 3.14 Bloomエフェクト（太陽の発光）

Three.jsのポストプロセッシングを使用して、太陽に美しい発光エフェクトを追加する機能。UnrealBloomPassにより、太陽が周囲に光を滲ませる視覚効果を実現。

#### 3.14.1 概要

**目的:**
- 太陽をリアルに発光させる
- 周囲に光が滲む美しいエフェクト
- 宇宙空間の雰囲気を向上

**実装方式:**
- EffectComposerによるポストプロセッシング
- UnrealBloomPassで発光効果
- emissive materialで太陽の自己発光を強化

#### 3.14.2 技術仕様

**ポストプロセッシング構成:**
```typescript
const composer = new EffectComposer(renderer);
const renderPass = new RenderPass(scene, camera);
composer.addPass(renderPass);

const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    1.5,  // strength - ブルームの強さ
    0.4,  // radius - ブルームの広がり
    0.85  // threshold - 発光閾値
);
composer.addPass(bloomPass);
```

**太陽のマテリアル強化:**
```typescript
const starMat = new THREE.MeshStandardMaterial({
    color: 0xffee88,
    emissive: 0xffaa00,  // 明るいオレンジ色の発光
    emissiveIntensity: 2.5  // 発光強度を大幅アップ
});
```

#### 3.14.3 パラメータ詳細

**UnrealBloomPass パラメータ:**
| パラメータ | 値 | 説明 |
|----------|---|------|
| strength | 1.5 | ブルームエフェクトの強さ（明るさ） |
| radius | 0.4 | ブルームの広がり範囲 |
| threshold | 0.85 | 発光開始の閾値（0.85以上の明るさで発光） |

**太陽のEmissive設定:**
| プロパティ | 値 | 説明 |
|----------|---|------|
| emissive | 0xffaa00 | オレンジ色の発光色 |
| emissiveIntensity | 2.5 | 発光強度（デフォルトは1.0） |

#### 3.14.4 実装箇所

**インポート:**
- `src/lib/threeSetup.ts:4-6` - EffectComposer、RenderPass、UnrealBloomPass

**セットアップ:**
- `src/lib/threeSetup.ts:271-283` - Composerとブルームパスの設定
- `src/lib/threeSetup.ts:312-316` - 太陽マテリアルの強化

**レンダリング:**
- `src/components/GameCanvas.tsx:86, 108, 316` - `composer.render()` への変更
- `src/lib/threeSetup.ts:1136, 889` - Composerのdispose処理とリサイズ対応

#### 3.14.5 視覚効果

**ブルームエフェクトの特徴:**
- 太陽から周囲に光が滲み出る
- threshold値（0.85）により、太陽のような明るいオブジェクトのみが発光
- 探査機や惑星は影響を受けず、太陽だけが美しく輝く

**レンダリングフロー:**
```
Scene → RenderPass → UnrealBloomPass → 最終出力
         (通常描画)    (発光エフェクト)
```

#### 3.14.6 パフォーマンス

**影響:**
- ポストプロセッシングによる軽微なパフォーマンスコスト
- 最新のGPUでは問題なく動作
- モバイルデバイスでも許容範囲内

**最適化:**
- ブルームは1パスのみで効率的
- threshold設定により不要なオブジェクトは処理対象外

#### 3.14.7 Bloom調整（バージョン2.7以降）

バージョン2.7で、よりリアルで控えめなBloomに調整しました。

**調整内容:**

実装箇所: `src/lib/threeSetup.ts:469-476`

```typescript
const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.8,   // strength: 1.5 → 0.8（控えめに）
    0.3,   // radius: 0.4 → 0.3（狭く）
    0.9    // threshold: 0.85 → 0.9（より厳格に）
);
```

**変更理由:**
- 元の設定では光が広がりすぎて四角いアーティファクトが発生
- より控えめで自然な輝きを実現
- 太陽の周りに小さく美しい光のハロー効果

**パラメータ比較:**

| パラメータ | 旧値（v2.1） | 新値（v2.7） | 効果 |
|----------|------------|------------|------|
| strength | 1.5 | 0.8 | 輝きが控えめに |
| radius | 0.4 | 0.3 | 光の広がりが狭く |
| threshold | 0.85 | 0.9 | より明るいものだけ光る |

### 3.15 映画的ポストプロセッシング（バージョン2.7）

シミュレーション的な映像から、映画的でリアルな宇宙空間の映像へ転換するためのポストプロセッシングエフェクト群。

#### 3.15.1 概要

**目的:**
- デジタル的な完璧さを減らし、映画的な質感を追加
- より自然でリアルな宇宙空間の雰囲気を演出
- 視線を中央に集中させる構図
- 物理的に正確な光の色温度

**実装方式:**
- FilmPass（フィルムグレイン）
- カスタムVignetteシェーダー
- 色温度を考慮した照明設定
- EffectComposerによる複数パスの統合

#### 3.15.2 Film Grain（フィルムグレイン）

**実装箇所:** `src/lib/threeSetup.ts:478-485`

```typescript
const filmPass = new FilmPass(
    0.15,  // noise intensity
    0.0,   // scanline intensity (disabled)
    0,     // scanline count
    false  // grayscale (keep colors)
);
composer.addPass(filmPass);
```

**効果:**
- 映画フィルムのような微細なノイズテクスチャ
- デジタル的な完璧さを減らし、温かみのある質感
- 強度0.15で自然な見た目（目立ちすぎない）

**パラメータ:**
| 設定 | 値 | 説明 |
|-----|---|------|
| noise intensity | 0.15 | ノイズの強さ（0.1-0.3推奨） |
| scanline intensity | 0.0 | スキャンライン無効 |
| grayscale | false | カラーを維持 |

#### 3.15.3 Vignette（ビネット効果）

**実装箇所:** `src/lib/threeSetup.ts:487-516`

```typescript
const VignetteShader = {
    uniforms: {
        offset: { value: 0.8 },    // 縁の範囲
        darkness: { value: 1.2 }   // 暗さの強度
    }
};
```

**カスタムシェーダー実装:**
```glsl
// Fragment Shader
vec2 uv = (vUv - vec2(0.5)) * vec2(offset);
color.rgb = mix(color.rgb, vec3(0.0), dot(uv, uv) * darkness);
```

**効果:**
- 画面の縁を暗くして中央に視線を集中
- カメラレンズの自然な効果を再現
- 映画的な構図と雰囲気

**パラメータ:**
| 設定 | 値 | 説明 |
|-----|---|------|
| offset | 0.8 | 0.5-1.0（低いほど強い） |
| darkness | 1.2 | 1.0-2.0（高いほど暗い） |

#### 3.15.4 照明の色温度調整

**実装箇所:** `src/lib/threeSetup.ts:518-526`

**太陽光（PointLight）:**
```typescript
const sunLight = new THREE.PointLight(
    0xffffee,  // 温白色（5500K相当）
    1.2,
    0,
    0
);
```

**環境光（AmbientLight）:**
```typescript
const ambient = new THREE.AmbientLight(
    0x0a0a1a,  // 暗い青紫（散乱光）
    0.2
);
```

**色温度の科学的根拠:**
| 光源 | 色 | 色温度 | 説明 |
|-----|---|-------|------|
| 太陽光 | 0xffffee | 5500K | 実際の太陽の色（わずかに黄色） |
| 宇宙環境光 | 0x0a0a1a | - | 散乱した星の光（青紫） |

**変更前後の比較:**
| 光源 | 旧色（v2.5） | 新色（v2.7） | 効果 |
|-----|------------|------------|------|
| 太陽光 | 0xffffff（純白） | 0xffffee（温白） | より自然な太陽色 |
| 環境光 | 0xffffff（純白） | 0x0a0a1a（青紫） | 宇宙の暗さを表現 |

#### 3.15.5 惑星自転速度の調整

**実装箇所:** `src/lib/threeSetup.ts:561-568`

全ての惑星の自転速度を2倍に変更し、動きをより視認しやすく：

```typescript
const solarDefs = [
    { id: 'Mercury', rotationSpeed: 0.010 },  // 0.005 → 0.010
    { id: 'Venus',   rotationSpeed: -0.006 }, // -0.003 → -0.006
    { id: 'Earth',   rotationSpeed: 0.02 },   // 0.01 → 0.02
    { id: 'Mars',    rotationSpeed: 0.02 },   // 0.01 → 0.02
    { id: 'Jupiter', rotationSpeed: 0.04 },   // 0.02 → 0.04
    { id: 'Saturn',  rotationSpeed: 0.036 },  // 0.018 → 0.036
    { id: 'Uranus',  rotationSpeed: 0.024 },  // 0.012 → 0.024
    { id: 'Neptune', rotationSpeed: 0.026 },  // 0.013 → 0.026
];
```

**理由:**
- テクスチャの動きがより視認しやすい
- 惑星の生命感が増す
- シミュレーション時間のスケールに合わせた調整

#### 3.15.6 エフェクトの統合

**レンダリングパイプライン:**
```
Scene
  ↓
RenderPass（通常レンダリング）
  ↓
UnrealBloomPass（太陽の輝き）
  ↓
FilmPass（フィルムグレイン）
  ↓
VignettePass（縁の暗化）
  ↓
最終出力
```

**実装箇所:** `src/lib/threeSetup.ts:465-516`

#### 3.15.7 視覚的変化

**Before（v2.6以前）:**
- クリーンでデジタル的
- 純白の光で平坦
- 画面全体が均一に明るい
- シミュレーション的な見た目

**After（v2.7）:**
- 映画的な質感と深み
- 温かみのある太陽光
- 中央に視線が集まる構図
- リアルな宇宙空間の雰囲気
- 惑星の動きがより視認できる

#### 3.15.8 パフォーマンス

**GPU負荷:**
- FilmPass: 軽微（ノイズテクスチャの追加）
- VignettePass: 軽微（シンプルなシェーダー）
- 合計: 従来のBloomのみと比べて約10-15%増

**最適化:**
- Vignetteはカスタムシェーダーで最小限の計算
- FilmPassのスキャンラインを無効化
- 全体として60FPS維持（通常のPC）

**モバイル対応:**
- 最新のスマートフォンで動作確認済み
- 必要に応じて個別エフェクトのON/OFF機能を追加可能

#### 3.15.9 今後の拡張案

**さらなるリアリティ:**
- 色調補正（Color Grading）シェーダー
- リムライティング（惑星の縁の光）
- 星の色温度バリエーション（赤・白・青の星）
- 被写界深度（DOF）

**設定UIへの統合:**
- Settings パネルにエフェクトON/OFF
- 各エフェクトの強度調整スライダー
- プリセット選択（Realistic / Cinematic / Clean）

### 3.16 タッチコントロール（スマホ対応）

スマートフォンやタブレット端末で探査機を操作できるよう、タッチボタンを画面に配置する機能。矢印ボタンで推進操作を行う。

**注意:** バージョン2.6以降、右上のResetボタンは削除され、Settingsパネル内に移動しました（詳細は3.15.10参照）。

#### 3.15.1 概要

**目的:**
- スマホ/タブレットでの操作を可能にする
- キーボードがない環境での操作性向上
- モバイルファーストなUX提供

**実装方式:**
- 画面タッチボタン（矢印ボタンのみ）
- タッチイベントとマウスイベント両対応
- レスポンシブデザイン（PC画面では非表示）

#### 3.15.2 ボタン配置

**レイアウト:**
```
                ↑
              ← ↓ →  ← 右下
```

**配置詳細:**
| ボタン | 位置 | サイズ |
|-------|------|--------|
| 矢印ボタン | 右下（bottom: 2px, right: 2px） | 30px × 30px |

#### 3.15.3 デザイン仕様

**矢印ボタン:**
- サイズ: 30px × 30px
- フォント: 16px
- ボーダー: 1px solid rgba(0, 255, 255, 0.6)
- 背景: rgba(0, 0, 0, 0.7)
- border-radius: 5px
- ボタン間隔: 2px

**視覚フィードバック:**
```css
.touch-btn:active {
    background: rgba(0, 255, 255, 0.3);
    border-color: #0f0;
    color: #0f0;
    box-shadow: 0 0 20px rgba(0, 255, 0, 0.5);
    transform: scale(0.95);
}
```

#### 3.15.4 実装詳細

**TouchControlsコンポーネント:**
```typescript
// src/components/TouchControls.tsx
const TouchControls: React.FC = () => {
    const handleTouchStart = (key: 'left' | 'right' | 'up' | 'down') => {
        const inputState = (window as any).__gameInputState;
        if (inputState) {
            inputState[key] = true;
        }
    };

    const handleTouchEnd = (key: 'left' | 'right' | 'up' | 'down') => {
        const inputState = (window as any).__gameInputState;
        if (inputState) {
            inputState[key] = false;
        }
    };
    // ...
};
```

**GameCanvas統合:**
```typescript
// src/components/GameCanvas.tsx:94-112
// 入力状態をwindowオブジェクトに公開
(window as any).__gameInputState = inputState;
(window as any).__restartSimulation = restartSimulation;
```

#### 3.15.5 レスポンシブ対応

**メディアクエリ:**
```css
/* src/app/globals.css:763-769 */
@media (min-width: 769px) {
    .touch-arrows,
    .touch-restart {
        display: none;
    }
}
```

**動作:**
- **768px以下（スマホ/タブレット）**: タッチボタン表示
- **769px以上（PC）**: タッチボタン非表示、キーボード操作のみ

#### 3.15.6 イベント処理

**対応イベント:**
- `touchstart` / `touchend` / `touchcancel` - タッチデバイス用
- `mousedown` / `mouseup` / `mouseleave` - マウス用（PCでのテスト用）

**`onTouchCancel`の重要性:**
モバイルデバイスでタッチ操作が中断された場合（例：画面スクロール、通知表示など）、`touchcancel`イベントが発火します。このイベントを処理しないと、`inputState`がtrueのまま残り、効果音の再生が不安定になる可能性があります。

```typescript
// src/components/TouchControls.tsx
<button
    onTouchStart={handleTouchStart('up')}
    onTouchEnd={handleTouchEnd('up')}
    onTouchCancel={handleTouchEnd('up')}  // タッチキャンセル時も状態をクリア
    // ...
>
```

**入力状態管理:**
```typescript
// ボタン押下時
inputState.left = true;  // 左矢印ボタン押下
inputState.up = true;    // 上矢印ボタン押下
// ... etc

// ボタン解放時
inputState.left = false;
```

#### 3.15.7 実装箇所

**コンポーネント:**
- `src/components/TouchControls.tsx` - タッチコントロールコンポーネント
- `src/app/page.tsx:8, 116` - TouchControlsのインポートとレンダリング

**スタイリング:**
- `src/app/globals.css:698-769` - タッチボタンのCSS

**統合:**
- `src/components/GameCanvas.tsx:94-112, 330-338` - 入力状態とリスタート関数の公開

#### 3.15.8 操作方法

**矢印ボタン:**
| ボタン | 動作 |
|-------|------|
| ↑ | 前進加速 |
| ↓ | 減速（ブレーキ） |
| ← | 左方向推進 |
| → | 右方向推進 |

#### 3.15.9 デザイン統一

**カメラボタンとの統一:**
- タッチボタンのサイズとデザインをカメラ視点変更ボタンと統一
- 同じ背景色、ボーダースタイル、フォントを使用
- 一貫性のあるUIデザイン

**サイバーパンク風デザイン:**
- シアン/グリーンカラー
- 半透明背景
- タップ時の発光エフェクト

#### 3.15.10 モバイル用Resetボタン（バージョン2.6以降）

**概要:**
バージョン2.6で、右上のResetボタンを削除し、Settingsパネル内にモバイル専用のResetボタンを配置しました。

**設計意図:**
- 画面上の常設ボタンを減らし、3D空間の視認性を向上
- 誤タップ防止（設定パネル内に配置することで意図的な操作が必要）
- UIの一貫性（設定関連の操作を1箇所に集約）

**実装詳細:**

実装箇所: `src/components/SettingsPanel.tsx:115-125`

```typescript
{/* Reset button - only visible on mobile */}
{onReset && (
    <div className="setting-item mobile-only-reset">
        <button
            className="reset-button"
            onClick={onReset}
        >
            Reset Simulation
        </button>
    </div>
)}
```

**スタイリング:**

実装箇所: `src/app/globals.css:864-907`

```css
.mobile-only-reset {
    display: none; /* デスクトップでは非表示 */
}

.reset-button {
    width: 100%;
    padding: 12px;
    background: rgba(0, 20, 40, 0.98); /* サイドバーと同じ背景色 */
    color: white;
    border: 1px solid rgba(255, 255, 255, 0.3);
    border-radius: 4px;
    font-family: var(--font-primary); /* Space Mono */
    font-size: 14px;
    font-weight: bold;
}

@media (max-width: 768px) {
    .mobile-only-reset {
        display: block;
        margin-top: 16px;
        padding-top: 16px;
        border-top: 1px solid rgba(255, 255, 255, 0.2);
    }
}
```

**表示条件:**
- **デスクトップ（769px以上）**: 非表示
- **モバイル（768px以下）**: Settingsパネルの最下部に表示

**操作方法:**
1. ハンバーガーメニューを開く
2. 「Settings」をタップ
3. パネル最下部の「Reset Simulation」ボタンをタップ
4. シミュレーションがリセットされる

**デザイン特徴:**
- サイドバーと同じダークブルー背景で統一感を維持
- Space Monoフォントで他のUI要素と統一
- ホバー時にシアンのグロー効果
- 区切り線で他の設定項目と視覚的に分離

**データフロー:**
```
page.tsx (handleReset)
  ↓ onReset prop
HUD.tsx
  ↓ onReset prop
SettingsPanel.tsx
  ↓ onClick
window.__restartSimulation()
```

### 3.16 ミッション定義の分離（アーキテクチャ改善）

ミッション定義をコンポーネントから分離し、データ駆動型アーキテクチャに変更。ミッションの追加・削除・管理を容易にし、拡張性とメンテナンス性を向上。

#### 3.16.1 概要

**目的:**
- ミッション定義とUI表示の分離
- ミッション追加・削除の簡易化
- コードの可読性とメンテナンス性向上
- 型安全性の強化

**実装方式:**
- 型定義ファイル（mission.ts）
- データファイル（missions.ts）
- ヘルパー関数による簡易生成
- コンポーネントのリファクタリング

#### 3.16.2 アーキテクチャ構造

**ディレクトリ構成:**
```
src/
├── types/
│   └── mission.ts           # ミッション型定義
├── data/
│   └── missions.ts          # ミッションデータ
└── components/
    └── MissionProgress.tsx  # UI表示のみ（リファクタリング済み）
```

**データフロー:**
```
missions.ts (データ定義)
     ↓
ALL_MISSIONS (エクスポート)
     ↓
MissionProgress.tsx (インポート)
     ↓
UI表示 + 進捗計算
```

#### 3.16.3 型定義

**src/types/mission.ts:**

```typescript
// ミッションカテゴリ
export type MissionCategory = 'beginner' | 'intermediate' | 'advanced';

// ゲーム統計情報
export interface GameStats {
    distance: number;    // 距離 (AU)
    velocity: number;    // 速度 (km/s)
    slingshots: number;  // スイングバイ回数
    fuel: number;        // 燃料残量 (%)
}

// ミッション定義
export interface Mission {
    id: string;                                      // 一意のID
    title: string;                                   // タイトル
    description: string;                             // 説明
    category: MissionCategory;                       // 難易度
    target: number;                                  // 目標値
    unit: string;                                    // 単位
    checkCompleted: (stats: GameStats) => boolean;   // 完了判定関数
}

// 進捗付きミッション（UI表示用）
export interface MissionWithProgress extends Mission {
    current: number;     // 現在の進捗
    completed: boolean;  // 完了状態
}
```

#### 3.16.4 ヘルパー関数

**ミッション生成ヘルパー:**

```typescript
// 距離ミッション生成
function createDistanceMission(
    id: string,
    title: string,
    description: string,
    target: number,
    category: MissionCategory = 'beginner'
): Mission

// 速度ミッション生成
function createVelocityMission(...)

// スイングバイミッション生成
function createSlingshotMission(...)

// 燃料効率ミッション生成
function createFuelEfficiencyMission(
    id: string,
    title: string,
    description: string,
    distanceTarget: number,
    fuelTarget: number,
    category: MissionCategory = 'beginner'
): Mission
```

#### 3.16.5 ミッション定義

**カテゴリ別配列:**

```typescript
// 初級ミッション
export const BEGINNER_MISSIONS: Mission[] = [
    createDistanceMission('reach-1au', '1 AU到達', '地球の公転軌道半径に到達', 1, 'beginner'),
];

// 中級ミッション
export const INTERMEDIATE_MISSIONS: Mission[] = [
    createDistanceMission('reach-5au', '5 AU到達', '木星軌道付近に到達', 5, 'intermediate'),
    createVelocityMission('speed-20', '高速飛行', '20 km/s以上の速度を達成', 20, 'intermediate'),
    createSlingshotMission('slingshot-3', 'スイングバイマスター', '3回以上のスイングバイ実行', 3, 'intermediate'),
    createFuelEfficiencyMission('fuel-efficient', '燃料節約', '燃料50%以上残して5 AU到達', 5, 50, 'intermediate'),
];

// 上級ミッション（将来の拡張用）
export const ADVANCED_MISSIONS: Mission[] = [];

// 全ミッション統合
export const ALL_MISSIONS: Mission[] = [
    ...BEGINNER_MISSIONS,
    ...INTERMEDIATE_MISSIONS,
    ...ADVANCED_MISSIONS,
];
```

#### 3.16.6 ユーティリティ関数

**ミッション管理関数:**

```typescript
// カテゴリ別取得
getMissionsByCategory(category: MissionCategory): Mission[]

// ID指定取得
getMissionById(id: string): Mission | undefined

// 総ミッション数取得
getTotalMissionCount(): number

// 完了ミッション数取得
getCompletedMissionsCount(stats: GameStats): number
```

#### 3.16.7 コンポーネント実装

**MissionProgress.tsx のリファクタリング:**

**Before（ハードコーディング）:**
```typescript
const missions: Mission[] = [
    { id: 'reach-1au', title: '1 AU到達', ..., completed: distance >= 1 },
    { id: 'reach-5au', title: '5 AU到達', ..., completed: distance >= 5 },
    // ... 全ミッションを直接定義（80行以上）
];
```

**After（データ分離）:**
```typescript
import { ALL_MISSIONS } from '../data/missions';

const stats: GameStats = { distance, velocity, slingshots, fuel };

const missions: MissionWithProgress[] = ALL_MISSIONS.map(mission => ({
    ...mission,
    current: getCurrentValue(mission.unit),
    completed: mission.checkCompleted(stats),
}));
```

#### 3.16.8 利点

**開発効率の向上:**
- ミッション追加: 80行 → 1行（約80倍効率化）
- ミッション削除: 8行削除 → 1行コメントアウト
- 並び替え: 配列編集 → 1行コピペ移動

**コード品質向上:**
- 型安全性の強化
- DRY原則の徹底（重複コード削除）
- 関心の分離（データとUIの分離）
- テスト容易性の向上

**拡張性:**
- 新しいミッションタイプの追加が容易
- カテゴリ別表示・フィルタリングが簡単
- 外部ファイル（JSON）からのインポート可能
- 動的ミッション生成への対応

**メンテナンス性:**
- ミッション定義が一箇所に集約
- 変更時のコンフリクト削減
- コードレビューが容易
- ドキュメント化が明確

#### 3.16.9 実装箇所

**新規ファイル:**
- `src/types/mission.ts` - 型定義
- `src/data/missions.ts` - ミッションデータとヘルパー

**修正ファイル:**
- `src/components/MissionProgress.tsx` - リファクタリング

#### 3.16.10 今後の拡張可能性

**実装可能な拡張:**

1. **カテゴリ別タブ表示**
```typescript
const beginnerMissions = getMissionsByCategory('beginner');
```

2. **実績システム**
```typescript
// src/data/achievements.ts を同じパターンで作成
```

3. **ストーリーミッション**
```typescript
export const STORY_MISSIONS: Mission[] = [ ... ];
```

4. **動的ミッション**
```typescript
function generateDailyMission(): Mission { ... }
```

5. **報酬システム連動**
```typescript
interface Mission {
    // ...
    reward?: { type: 'model' | 'skin', id: string };
}
```

---

### 3.17 惑星軌道表示制御

惑星の公転軌道線の表示/非表示を切り替える機能。Settings画面から任意に惑星軌道の表示を制御できます。

#### 3.17.1 概要

太陽系の構造を視覚的に理解するために表示されている惑星軌道線を、必要に応じて非表示にできる機能。シーンをすっきりさせたい場合や、探査機の軌跡のみに集中したい場合に有用。

#### 3.17.2 機能仕様

**基本動作:**
- Settingsパネル内のチェックボックスで制御
- デフォルトは**表示ON**（チェック済み）
- チェックを外すと全惑星の軌道線が即座に非表示
- 設定変更は即座に反映（リスタート不要）

**制御対象:**
- 全惑星の円形軌道線（水星、金星、地球、火星、木星、土星、天王星、海王星）
- 各惑星の軌道線の色と透明度は変更されず、visible属性のみを制御

#### 3.17.3 UI配置

**場所:** Settings パネル（ハンバーガーメニュー → Settings）

**表示順:**
```
Settings Panel
├─ Probe speed multiplier [スライダー]
├─ Gravity G [スライダー]
├─ Star mass [スライダー]
├─ ☑ Show gravity well grid
├─ ☑ Show flat grid
└─ ☑ Show planet orbits  ← 新規追加
```

#### 3.17.4 実装詳細

**状態管理:**
- `planetOrbitsEnabled: boolean` (デフォルト: `true`)
- `page.tsx` でstateを管理
- `GameCanvas.tsx` → `threeSetup.ts` へpropsとして伝達

**ファイル変更:**

1. **`src/app/page.tsx`**
```typescript
const [planetOrbitsEnabled, setPlanetOrbitsEnabled] = useState<boolean>(true);
```

2. **`src/components/SettingsPanel.tsx`**
```typescript
<label className="gravity-grid-checkbox">
    <input
        type="checkbox"
        checked={planetOrbitsEnabled}
        onChange={(e) => setPlanetOrbitsEnabled(e.target.checked)}
    />
    <span>Show planet orbits</span>
</label>
```

3. **`src/lib/threeSetup.ts`**
```typescript
// 軌道線作成時に初期表示状態を設定
const orbitLine = new THREE.Line(orbitGeometry, orbitMaterial);
orbitLine.visible = options?.planetOrbitsEnabled ?? true;
scene.add(orbitLine);
orbitLines.push(orbitLine);

// 表示/非表示を切り替える関数
function updatePlanetOrbits(enabled: boolean) {
    orbitLines.forEach(line => {
        line.visible = enabled;
    });
}
```

4. **`src/components/GameCanvas.tsx`**
```typescript
// useEffectで状態変化を監視
useEffect(() => {
    if (planetOrbitsRef.current && planetOrbitsRef.current.updatePlanetOrbits) {
        planetOrbitsRef.current.updatePlanetOrbits(planetOrbitsEnabled);
    }
}, [planetOrbitsEnabled]);
```

#### 3.17.5 技術的特徴

**パフォーマンス:**
- 軌道線の描画/非描画のみでジオメトリは保持
- オーバーヘッドはほぼゼロ
- リアルタイム切り替え可能

**他機能との独立性:**
- 重力井戸グリッド、平面グリッドと独立
- 探査機の軌跡表示とは別管理
- カメラ視点とは無関係に動作

#### 3.17.6 ユースケース

1. **初心者向け:** 軌道線を表示して太陽系の構造を把握
2. **上級者向け:** 軌道線を非表示にしてシンプルなビューで探査
3. **スクリーンショット撮影:** 用途に応じて軌道線の有無を選択
4. **デバッグ/開発:** 軌道線の表示状態を確認しながら調整

---

### 3.18 予測軌道表示制御

探査機の将来の軌道予測（オレンジ色の破線）とスイングバイ成功確率インジケーターの表示/非表示を切り替える機能。Settings画面から任意に予測軌道の表示を制御できます。

#### 3.18.1 概要

探査機の現在の速度と重力場から計算された将来15秒間の軌道を視覚化する予測線を、必要に応じて非表示にできる機能。予測計算は比較的重い処理のため、非表示時は計算自体もスキップされ、パフォーマンスが向上します。

#### 3.18.2 機能仕様

**基本動作:**
- Settingsパネル内のチェックボックスで制御
- デフォルトは**表示ON**（チェック済み）
- チェックを外すと予測軌道線とインジケーターが即座に非表示
- 設定変更は即座に反映（リスタート不要）
- 非表示時は予測計算をスキップ（CPU負荷軽減）

**制御対象:**
- 予測軌道線（オレンジ色の破線、15秒先までの予測）
- スイングバイ成功確率インジケーター（惑星近くのテキストスプライト）

**パフォーマンス最適化:**
- 非表示時は`updatePredictedTrajectory()`関数が早期リターン
- 重い計算（150ステップの物理シミュレーション）をスキップ
- フレームレートの向上

#### 3.18.3 UI配置

**場所:** Settings パネル（ハンバーガーメニュー → Settings）

**表示順:**
```
Settings Panel
├─ Probe speed multiplier [スライダー]
├─ Gravity G [スライダー]
├─ Star mass [スライダー]
├─ ☑ Show gravity well grid
├─ ☑ Show flat grid
├─ ☑ Show planet orbits
└─ ☑ Show prediction trajectory  ← 新規追加
```

#### 3.18.4 実装詳細

**状態管理:**
- `predictionEnabled: boolean` (デフォルト: `true`)
- `page.tsx` でstateを管理
- `GameCanvas.tsx` → `threeSetup.ts` へpropsとして伝達

**ファイル変更:**

1. **`src/app/page.tsx`**
```typescript
const [predictionEnabled, setPredictionEnabled] = useState<boolean>(true);
```

2. **`src/components/SettingsPanel.tsx`**
```typescript
<label className="gravity-grid-checkbox">
    <input
        type="checkbox"
        checked={predictionEnabled}
        onChange={(e) => setPredictionEnabled(e.target.checked)}
    />
    <span>Show prediction trajectory</span>
</label>
```

3. **`src/lib/threeSetup.ts`**
```typescript
// 初期状態を保持する変数
let predictionEnabledState = options?.predictionEnabled ?? true;

// 予測軌道線の初期表示状態を設定
const predictionLine = new THREE.Line(predictionGeometry, predictionMaterial);
predictionLine.visible = options?.predictionEnabled ?? true;
scene.add(predictionLine);

// 予測計算関数（無効時は早期リターン）
function updatePredictedTrajectory() {
    // 予測が無効なら計算をスキップ（パフォーマンス向上）
    if (!predictionEnabledState) return;

    // 重い予測計算...
    // 150ステップの物理シミュレーション
}

// 表示/非表示を切り替える関数
function updatePrediction(enabled: boolean) {
    predictionEnabledState = enabled;  // 内部状態を更新
    predictionLine.visible = enabled;
    // Success indicators も連動して切り替え
    successIndicators.forEach(indicator => {
        indicator.mesh.visible = enabled;
    });
}
```

4. **`src/components/GameCanvas.tsx`**
```typescript
// useEffectで状態変化を監視
const predictionRef = useRef<any>(null);
useEffect(() => {
    if (predictionRef.current && predictionRef.current.updatePrediction) {
        predictionRef.current.updatePrediction(predictionEnabled);
    }
}, [predictionEnabled]);
```

#### 3.18.5 技術的特徴

**パフォーマンス最適化:**
- 非表示時は予測計算を完全にスキップ（早期リターン）
- 150ステップの物理シミュレーション（`stepBodies`呼び出し）を回避
- CPU使用率が大幅に削減
- フレームレートの安定化

**状態管理の工夫:**
- `predictionEnabledState`変数でユーザー設定を保持
- `updatePredictedTrajectory()`内で強制的に`visible = true`しない
- ユーザー設定が常に尊重される

**他機能との独立性:**
- 重力井戸グリッド、平面グリッド、惑星軌道とは独立
- 探査機の軌跡（トレイル）表示とは別管理
- カメラ視点とは無関係に動作

#### 3.18.6 予測軌道の技術仕様

**予測アルゴリズム:**
- 現在の物理状態（全天体の位置・速度）をクローン
- 15秒先まで150ステップで未来をシミュレーション
- 0.1秒ごとに探査機の位置を記録
- Catmull-Rom補間なし（折れ線で表示）

**計算コスト:**
- 更新頻度: 500ミリ秒ごと（2 FPS）
- 1回の計算: 150ステップのN体シミュレーション
- スイングバイ検出も実行（成功確率の計算）

**表示スタイル:**
```typescript
PREDICTION: {
    TIME_SECONDS: 15,           // 15秒先まで予測
    STEPS: 150,                 // 150ステップ（0.1秒間隔）
    UPDATE_INTERVAL_MS: 500,    // 0.5秒ごとに更新
    DASH_SIZE: 3,               // 破線の長さ
    GAP_SIZE: 2,                // 破線の隙間
    COLOR: 0xffaa00,            // オレンジ色
    OPACITY: 0.6                // 透明度60%
}
```

#### 3.18.7 ユースケース

1. **初心者向け:** 予測を表示して軌道計画を視覚的に理解
2. **上級者向け:** 予測を非表示にして直感的な操作に集中
3. **パフォーマンス重視:** 低スペック端末で予測をOFFにして軽量化
4. **スクリーンショット撮影:** 予測線なしのクリーンな画面を撮影
5. **デバッグ/開発:** 予測アルゴリズムの動作確認

#### 3.18.8 既知の制約事項

**予測精度:**
- 推進操作（矢印キー入力）は予測に含まれない
- プレイヤーの操作で実際の軌道は変化する
- あくまで「このまま進んだ場合」の参考情報

**計算コスト:**
- 予測は比較的重い処理（150ステップのシミュレーション）
- 低スペック端末では若干のフレームレート低下の可能性
- 非表示にすることで完全に回避可能

### 3.19 惑星の視覚化強化（テクスチャ・自転・地軸の傾き）

惑星の外観と動きをよりリアルに表現するため、テクスチャマッピング、自転アニメーション、地軸の傾きを実装しています。これにより太陽系の天体がより実在感のある表示になります。

#### 3.19.1 概要

**実装内容:**
- 地球にリアルなテクスチャを適用
- 全惑星の自転アニメーション（個別速度設定）
- 実測データに基づく地軸の傾き
- 金星の逆回転、木星・土星の高速回転の再現

**ファイル構成:**
```
public/
└── textures/
    ├── earth.jpg         # 地球のテクスチャ画像
    ├── mars.jpg          # 火星のテクスチャ画像（オプション）
    ├── jupiter.jpg       # 木星のテクスチャ画像（オプション）
    └── ...               # 他の惑星（追加すれば自動的に表示）
```

**規約:**
- ファイル名は惑星名を小文字にした`.jpg`形式
- テクスチャがない惑星は単色マテリアルで表示（フォールバック）
- コード変更不要で追加可能

#### 3.19.2 惑星テクスチャ

**実装箇所:** `src/lib/threeSetup.ts:564-584`

**規約ベースの自動テクスチャ読み込み:**
```typescript
const textureLoader = new THREE.TextureLoader();

for (const pd of solarDefs) {
    // 規約: /textures/{惑星名小文字}.jpg
    const texturePath = `/textures/${pd.id.toLowerCase()}.jpg`;
    const mat = new THREE.MeshStandardMaterial({ color: pd.color }); // デフォルトは単色

    // 非同期でテクスチャ読み込みを試行
    textureLoader.load(
        texturePath,
        (texture) => {
            // 成功: テクスチャを適用
            mat.map = texture;
            mat.color.set(0xffffff); // 白にリセット（テクスチャの色を正確に表示）
            mat.needsUpdate = true;
        },
        undefined,
        (error) => {
            // 失敗: 単色のまま（フォールバック）
        }
    );
    // ...
}
```

**重要: カラーリセット処理**

テクスチャが読み込まれた際、`mat.color.set(0xffffff)`で白にリセットします。これは：
- Three.jsでは`color`と`map`が乗算されるため
- 火星の色（オレンジ）がテクスチャに乗算されると、白い氷冠がオレンジ色になってしまう
- 白にリセットすることでテクスチャの色を正確に再現

**ファイル名規約:**
- **Mercury**: `mercury.jpg`
- **Venus**: `venus.jpg`
- **Earth**: `earth.jpg`
- **Mars**: `mars.jpg`
- **Jupiter**: `jupiter.jpg`
- **Saturn**: `saturn.jpg`
- **Uranus**: `uranus.jpg`
- **Neptune**: `neptune.jpg`

**テクスチャソース:**
- **推奨**: Solar System Scope (https://www.solarsystemscope.com/textures/)
- 無料・登録不要
- 2K解像度（2048×1024）で十分な品質
- 全惑星のテクスチャが揃っている

**現在の実装状態:**
- **全惑星対応**: テクスチャファイルを配置するだけで自動的に適用
- **フォールバック**: テクスチャがない惑星は単色マテリアルを使用
- **コード変更不要**: 新しい惑星を追加する際も`solarDefs`にデータを追加するだけ

**使用例:**
```
public/textures/
├── earth.jpg       ✅ テクスチャで表示
├── mars.jpg        ✅ テクスチャで表示
├── jupiter.jpg     ✅ テクスチャで表示
└── mercury.jpg     ⚪ なければ単色で表示
```

#### 3.19.3 地軸の傾き（Axial Tilt）

**実装箇所:** `src/lib/threeSetup.ts:545-553`

**各惑星の地軸傾斜角:**
```typescript
const solarDefs = [
    { id: 'Mercury', axialTilt: 0.034 * Math.PI / 180 },    // 0.034° (ほぼ垂直)
    { id: 'Venus',   axialTilt: 177.4 * Math.PI / 180 },    // 177.4° (ほぼ逆さま)
    { id: 'Earth',   axialTilt: 23.5 * Math.PI / 180 },     // 23.5° (季節の原因)
    { id: 'Mars',    axialTilt: 25.2 * Math.PI / 180 },     // 25.2° (地球に似ている)
    { id: 'Jupiter', axialTilt: 3.1 * Math.PI / 180 },      // 3.1° (ほぼ垂直)
    { id: 'Saturn',  axialTilt: 26.7 * Math.PI / 180 },     // 26.7° (顕著な傾き)
    { id: 'Uranus',  axialTilt: 97.8 * Math.PI / 180 },     // 97.8° (横倒し！)
    { id: 'Neptune', axialTilt: 28.3 * Math.PI / 180 },     // 28.3° (中程度の傾き)
];
```

**適用方法:**
```typescript
mesh.rotation.z = pd.axialTilt;  // Z軸回転で傾きを適用
```

**特徴的な惑星:**
| 惑星 | 傾き | 特徴 |
|------|------|------|
| Mercury | 0.034° | ほぼ垂直（最も小さい） |
| Venus | 177.4° | ほぼ逆さま（逆回転の一因） |
| **Earth** | **23.5°** | **季節が生まれる原因** |
| Mars | 25.2° | 地球に類似（火星にも季節がある） |
| **Uranus** | **97.8°** | **横倒し（最も極端）** |

#### 3.19.4 惑星の自転速度

**実装箇所:**
- 定義: `src/lib/threeSetup.ts:545-553`
- アニメーション: `src/components/GameCanvas.tsx:499-511`

**各惑星の自転速度（ラジアン/フレーム）:**
```typescript
const solarDefs = [
    { id: 'Mercury', rotationSpeed: 0.005 },     // 非常に遅い（58.6日周期）
    { id: 'Venus',   rotationSpeed: -0.003 },    // 逆回転（243日周期、マイナス値）
    { id: 'Earth',   rotationSpeed: 0.01 },      // 標準（24時間周期）
    { id: 'Mars',    rotationSpeed: 0.01 },      // 地球と同じ（24.6時間周期）
    { id: 'Jupiter', rotationSpeed: 0.02 },      // 高速（9.9時間周期）
    { id: 'Saturn',  rotationSpeed: 0.018 },     // 高速（10.7時間周期）
    { id: 'Uranus',  rotationSpeed: 0.012 },     // 中速（17.2時間周期）
    { id: 'Neptune', rotationSpeed: 0.013 },     // 中速（16時間周期）
];
```

**自転速度の比較:**
| 惑星 | 速度 | 視覚的な回転速度 | 実際の周期 |
|------|------|----------------|-----------|
| Mercury | 0.005 | 遅い | 58.6日 |
| **Venus** | **-0.003** | **逆回転（遅い）** | **243日** |
| Earth | 0.01 | 標準 | 24時間 |
| Mars | 0.01 | 標準 | 24.6時間 |
| **Jupiter** | **0.02** | **最速** | **9.9時間** |
| **Saturn** | **0.018** | **高速** | **10.7時間** |
| Uranus | 0.012 | 中速 | 17.2時間 |
| Neptune | 0.013 | 中速 | 16時間 |

**アニメーションループ:**
```typescript
// GameCanvas.tsx:499-511
planetMeshes.forEach((pm: any) => {
    if (pm.mesh && pm.rotationSpeed !== undefined) {
        pm.mesh.rotation.y += pm.rotationSpeed;  // Y軸周りの回転
    }
});
```

#### 3.19.5 特徴的な天体の動き

**金星（Venus）:**
- 逆回転（`rotationSpeed: -0.003`）
- 地軸がほぼ逆さま（177.4°）
- 太陽系で唯一の時計回り自転

**天王星（Uranus）:**
- 横倒し（97.8°の傾き）
- 自転軸がほぼ公転面に沿っている
- 「転がるように」公転する

**木星・土星（Gas Giants）:**
- 高速回転（0.018-0.02 rad/frame）
- 実際にも太陽系で最も速く自転する惑星
- ガス巨星の特徴を再現

#### 3.19.6 データの管理

**一元管理:**
全ての惑星データは`threeSetup.ts`の`solarDefs`配列で管理されています。

```typescript
const solarDefs = [
    {
        id: 'Earth',
        rAU: 1.00,              // 軌道半径
        radius: 5.5,            // 視覚的サイズ
        color: 0x3366ff,        // 色
        phase: 1.0,             // 初期位相
        mass: 1.0,              // 質量
        axialTilt: 23.5 * Math.PI / 180,   // 地軸の傾き
        rotationSpeed: 0.01                 // 自転速度
    },
    // ... 他の惑星
];
```

**メリット:**
- 1箇所で全データを管理
- 天文データに基づく正確な値
- 拡張性が高い（新しい惑星の追加が容易）
- コメントで実際の値を併記

#### 3.19.7 パフォーマンス

**計算負荷:**
- 自転アニメーション: 軽量（各惑星で単純な加算のみ）
- テクスチャロード: 初期化時のみ（非同期）
- 地軸の傾き: 初期化時のみ（静的）

**最適化:**
- テクスチャは`TextureLoader`で1回だけ読み込み
- 自転計算は毎フレーム実行されるが、演算負荷は無視できるレベル
- 60 FPS維持に影響なし

#### 3.19.8 テクスチャの追加方法

**現在の実装では自動読み込みが実装済みです。**

**手順:**
1. テクスチャ画像をダウンロード（推奨: Solar System Scope）
2. `public/textures/`に配置し、ファイル名を規約に従って命名
3. ブラウザをリフレッシュ

**具体例（火星のテクスチャを追加）:**
```bash
# 1. Solar System Scopeから2k_mars.jpgをダウンロード
# 2. ファイル名をmars.jpgにリネーム
# 3. public/textures/mars.jpgに配置
# 4. ブラウザをリフレッシュ → 自動的に適用される！
```

**コード変更は不要です。** 規約ベースの自動読み込みにより、テクスチャファイルを配置するだけで表示されます。

**推奨テクスチャソース:**
| ソース | URL | 特徴 |
|--------|-----|------|
| **Solar System Scope** | https://www.solarsystemscope.com/textures/ | 無料・登録不要・全惑星揃っている |
| NASA Visible Earth | https://visibleearth.nasa.gov/ | 公式・高品質・地球専門 |
| NASA Mars Exploration | https://mars.nasa.gov/ | 火星専門・高解像度 |

**推奨解像度:**
- 2K（2048×1024）で十分
- 4K以上はファイルサイズが大きく、読み込みに時間がかかる
- モバイル端末では2Kが最適

#### 3.19.9 今後の拡張案

**設定可能な自転速度:**
- Settings UIに自転速度スライダーを追加
- リアルタイムで速度変更可能
- 教育的な用途に便利

**リング（土星の輪）の追加:**
- 土星にリングテクスチャを追加
- `RingGeometry`を使用
- 透明度を設定して立体感を演出

**大気効果:**
- 地球・金星・火星に薄い大気レイヤーを追加
- `ShaderMaterial`でフレネル効果を実装
- リムライティングで大気の輝きを再現

### 3.20 リアルタイムシャドウイング（太陽-惑星間の影）

太陽と惑星の位置関係を反映して、惑星表面にリアルタイムで影を生成する機能。Three.jsのシャドウマッピングを使用して、物理的に正確な光源位置から影を計算します。

#### 3.20.1 概要

**目的:**
- 太陽系の天体配置をより直感的に理解
- 太陽の位置に基づいた現実的な陰影表現
- 惑星の昼夜境界線の視覚化
- 惑星同士が影を落とし合う効果（実装済み）

**主な特徴:**
- 太陽位置の動的追従（シミュレーションループで自動更新）
- 高解像度シャドウマップ（2048×2048）
- PCFソフトシャドウによる滑らかな影の境界
- 太陽系全体をカバーする広域シャドウカメラ

#### 3.20.2 技術仕様

**シャドウマッピング設定:**

実装箇所: `src/lib/threeSetup.ts:458-460`

```typescript
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap; // Soft shadows
```

| パラメータ | 値 | 説明 |
|-----------|-----|------|
| shadowMap.enabled | true | シャドウマッピングを有効化 |
| shadowMap.type | PCFSoftShadowMap | ソフトシャドウ（境界が滑らか） |

**PointLight設定（太陽光源）:**

実装箇所: `src/lib/threeSetup.ts:479-494`

```typescript
const sunLight = new THREE.PointLight(0xffffff, 1.2, 0, 0);
// PointLightは1点から放射状に光を発する（実際の太陽と同じ）
sunLight.castShadow = true;
sunLight.shadow.mapSize.width = 4096;
sunLight.shadow.mapSize.height = 4096;
sunLight.shadow.camera.near = 0.5;
sunLight.shadow.camera.far = 5000;     // 太陽系の大部分をカバー（50 AU）
sunLight.shadow.bias = -0.00005;       // シャドウアクネ軽減
sunLight.position.set(0, 0, 0);        // 太陽の位置（動的に更新）
```

| パラメータ | 値 | 説明 |
|-----------|-----|------|
| 光源タイプ | PointLight | 放射状の光（DirectionalLightではなく） |
| intensity | 1.2 | 光の強度（0.8から増加） |
| distance | 0 | 無限遠まで届く |
| decay | 0 | 距離減衰なし（視認性のため） |
| castShadow | true | 影を投影 |
| shadow.mapSize | 4096×4096 | 超高解像度（詳細で鮮明な影） |
| shadow.camera.far | 5000 | 海王星軌道付近までカバー（50 AU） |
| shadow.bias | -0.00005 | シャドウアクネ軽減（調整済み） |

**PointLightを選択した理由:**
- **DirectionalLight**: 無限遠からの平行光（太陽系全体に同じ方向から光が当たる）→ 影の方向が不正確
- **PointLight**: 1点から放射状の光（各惑星に太陽から光が来る）→ 影の方向が物理的に正しい
- 太陽は点光源として振る舞うため、PointLightが最も適切

**惑星の影設定:**

実装箇所: `src/lib/threeSetup.ts:609-612`

```typescript
mesh.castShadow = false;   // 惑星同士の影は無効（パフォーマンス最適化）
mesh.receiveShadow = true; // 太陽光による陰影を表面に受ける
```

これにより、惑星は以下の効果を得ます:
- **castShadow = false**: 惑星は影を投影しない（惑星間の日食効果なし）
- **receiveShadow = true**: 太陽光による陰影を表面に受ける（昼夜境界線の表示）

**設計意図:**
- 太陽-惑星間の光と影のみを表現（物理的に最も重要な関係）
- 惑星間の日食は稀な現象のため省略（シミュレーションの簡潔化）
- パフォーマンス向上（影の計算負荷を削減）

#### 3.20.3 動的ライト位置更新

**実装箇所:** `src/lib/threeSetup.ts:1258-1262`

シミュレーションループ内で太陽の位置が変化するたびに、PointLightの位置を同期します:

```typescript
if (nb.id === 'star') {
    starMesh.position.set(nb.position[0], nb.position[1], nb.position[2]);
    // 太陽の位置に合わせてライトを移動（PointLightは放射状に光を発する）
    sunLight.position.copy(starMesh.position);
}
```

**動作の流れ:**
1. 物理シミュレーションで太陽の新しい位置を計算
2. 太陽メッシュを新しい位置に移動
3. PointLight（sunLight）も同じ位置に移動
4. 太陽から各惑星への光の方向が自動的に再計算される
5. シャドウマップが自動的に再計算される
6. 惑星表面の影が正しい方向で更新される

**PointLightの利点:**
- 太陽の位置を中心に自動的に放射状の光が計算される
- 各惑星への光の方向が個別に正しく設定される
- DirectionalLightのようにtargetを設定する必要がない

#### 3.20.4 視覚効果の特徴

**太陽側の明るい面:**
- PointLight（強度 1.2）による直接照明（0.8から増加して明暗差を強調）
- 惑星テクスチャが明瞭に表示
- 太陽の位置に基づいた正確な照明角度（放射状の光）
- 各惑星で太陽からの光の方向が物理的に正確

**影側の暗い面:**
- AmbientLight（強度 0.2）のみで照らされる（0.6から大幅削減）
- 影の部分が非常に暗くなり、明暗のコントラストが鮮明
- 完全な暗黒にならず、わずかに見える（宇宙の散乱光を模擬）
- 惑星の輪郭を視認可能

**昼夜境界線（ターミネーター）:**
- 非常に鮮明で明確な境界線（ambient 0.2とsunLight 1.2の強いコントラスト）
- 滑らかなグラデーション（PCFソフトシャドウの効果）
- 地軸の傾きによって境界線の角度が変化
- リアルタイムで位置が更新
- 高解像度シャドウマップ（4096×4096）により詳細でシャープな陰影

#### 3.20.5 シャドウアクネ対策

**問題:**
シャドウマッピングでは、自己影（self-shadowing）によるモアレ模様やノイズ（シャドウアクネ）が発生することがあります。

**対策:**
```typescript
sunLight.shadow.bias = -0.00005;
```

- 負の小さな値を設定してアクネを軽減（-0.0001から-0.00005に微調整）
- 値を半分にすることで影の強度を維持しつつアクネを抑制
- 値が大きすぎると「ピーターパニング」（影が浮く現象）が発生
- 現在の値は太陽系スケールとPointLightの特性に最適化済み

#### 3.20.6 パフォーマンス

**GPU負荷:**
- シャドウマップ生成: 高め（4096×4096の超高解像度テクスチャ）
- PCFフィルタリング: 軽度（現代のGPUでは高速）
- フレームレート: 60 FPS維持（通常のゲーミングPC）

**最適化:**
- 太陽のみが光源（単一のPointLight）
- 惑星は8個のみ（頂点数が少ない）
- 惑星は影を投影しない（castShadow=false）でパフォーマンス向上
- 惑星同士の影計算が不要（太陽-惑星間のみ）

**トレードオフ:**
- シャドウマップ解像度: 2048×2048 → 4096×4096（4倍のメモリ使用、より鮮明な影）
- Ambient Light: 0.6 → 0.2（計算負荷は同じ、視覚効果が向上）
- PointLight強度: 0.8 → 1.2（計算負荷は同じ、コントラスト向上）

**モバイル対応:**
- スマートフォンでは4096×4096は重い可能性
- 必要に応じてシャドウマップ解像度を2048×2048または1024×1024に下げることで対応可能
- ライト強度とambient強度はそのままでOK

#### 3.20.7 教育的価値

**天文学的理解:**
- 惑星の昼と夜の概念を視覚的に理解
- 太陽系の三次元構造を直感的に把握
- 地軸の傾きが季節に与える影響を観察可能（地球の例）

**物理的正確性:**
- 実際の太陽系における光の伝播を再現
- 距離の二乗則（照度の減衰）は未実装だが、影の方向は正確
- スケールは圧縮されているが、相対的な位置関係は正しい

#### 3.20.8 今後の拡張案

**距離減衰（Inverse Square Law）:**
- 太陽から遠い惑星ほど暗くなる効果
- `PointLight`への切り替えで実装可能
- 現状は視認性を優先してDirectionalLightを使用

**複数光源:**
- 惑星からの反射光を追加光源として実装
- 木星が周辺の衛星を照らす効果
- 計算コストが増加するため慎重に検討

**影の品質設定:**
- Settings UIにシャドウ品質スライダーを追加
- Low (1024), Medium (2048), High (4096)
- パフォーマンスと品質のトレードオフを選択可能

---

## 4. 物理エンジン設計

### 4.1 数学モデル

**N体重力シミュレーション:**

各天体 `i` に対する加速度：

```
a_i = Σ (G * m_j * (r_j - r_i)) / |r_j - r_i|^3    (j ≠ i)
```

- `G`: 重力定数（デフォルト 1.0）
- `m_j`: 天体 j の質量
- `r_i`, `r_j`: 天体 i, j の位置ベクトル
- ソフトニング項: `dist² + softening²` でゼロ除算回避（softening = 0.5）

### 4.2 積分手法

**Leapfrog / Velocity-Verlet 法:**

1. **半ステップ速度計算:**
   ```
   v_{n+1/2} = v_n + a_n * (dt/2)
   ```

2. **全ステップ位置更新:**
   ```
   r_{n+1} = r_n + v_{n+1/2} * dt
   ```

3. **新位置での加速度計算:**
   ```
   a_{n+1} = computeAcceleration(r_{n+1})
   ```

4. **全ステップ速度更新:**
   ```
   v_{n+1} = v_{n+1/2} + a_{n+1} * (dt/2)
   ```

**特徴:**
- Semi-Implicit Euler法より高精度
- エネルギー保存性が良好
- 実装が簡潔でリアルタイムシミュレーションに適している

### 4.3 固定タイムステップ

**Accumulator Pattern:**

```typescript
const fixedTimeStep = 1 / 60; // 60 Hz
let accumulator = 0;
let lastTime = performance.now() / 1000;

const animate = () => {
    const now = performance.now() / 1000;
    let delta = now - lastTime;
    lastTime = now;

    // スパイラル・オブ・デス回避
    if (delta > 0.25) delta = 0.25;

    accumulator += delta;
    while (accumulator >= fixedTimeStep) {
        stepSimulation(fixedTimeStep);
        accumulator -= fixedTimeStep;
    }

    renderer.render(scene, camera);
    requestAnimationFrame(animate);
};
```

**メリット:**
- フレームレート非依存の物理演算
- 異なるFPS環境でも同一の結果
- 決定論的シミュレーション

### 4.4 スイングバイ検出アルゴリズム

スイングバイの検出は `src/lib/physics.ts:120-147` で実装されており、以下の3つの条件をすべて満たした場合に検出されます。

#### 4.4.1 検出条件の詳細

**条件1: 距離判定（Encounter Radius）**

```typescript
const encounterMultiplier = opts?.encounterMultiplier ?? 2.5;
const encounterRadius = Math.max((other.radius || 1) * encounterMultiplier, 1.0);

if (dist <= encounterRadius) {
    // 探査機が惑星の影響圏内に入った
}
```

**計算式:**
```
encounterRadius = 惑星の半径 × 2.5

例:
- 木星（半径14） → encounterRadius = 35
- 地球（半径5.5） → encounterRadius = 13.75
- 水星（半径3）  → encounterRadius = 7.5
```

**意味:**
- 探査機と惑星の距離が `encounterRadius` 以下になると「接近した」と判定
- これが緑色リング（影響圏可視化）の大きさと一致

---

**条件2: 速度増加判定（Delta-V）**

```typescript
const speedBefore = vecLen(vHalf[i]);      // 物理計算前の速度
const speedAfter = vecLen(probe.velocity); // 物理計算後の速度
const deltaV = speedAfter - speedBefore;   // 速度の変化量

const deltaVThreshold = opts?.deltaVThreshold ?? 0.05;

if (deltaV > deltaVThreshold) {
    // 十分な加速が得られた
}
```

**現在の設定値（`threeSetup.ts:334-338`）:**
```typescript
const swingOptions = {
    encounterMultiplier: 2.5,
    deltaVThreshold: 0.01,  // この値
    minGap: 0.4
};
```

**意味:**
- 速度が **0.01以上** 増加した場合のみスイングバイとして検出
- 速度が減少した場合（deltaV < 0）は検出されない
- わずかな変化（deltaV < 0.01）も検出されない

**なぜこの条件が必要か:**
- 単に接近しただけではスイングバイではない
- 実際に加速効果が得られた場合のみカウント
- ノイズ的な小さな変化を除外

---

**条件3: クールダウン時間（Min Gap）**

```typescript
const gap = opts?.minGap ?? 0.5;
const lastAt = other._lastEncounterAt || 0;

if (simTime - lastAt > gap) {
    // 前回のスイングバイから十分な時間が経過
}
```

**意味:**
- 同じ惑星で連続してスイングバイが検出されるのを防ぐ
- 0.4秒以上の間隔が必要
- 惑星の影響圏内を長時間滞在しても、1回だけカウント

**なぜこの条件が必要か:**
- 影響圏内にいる間、毎フレーム検出されてしまうのを防ぐ
- 1回の接近で1回のスイングバイとしてカウント

#### 4.4.2 完全な検出ロジック

```typescript
// physics.ts:120-147
for (let i = 0; i < n; i++) {
    if (!bodies[i].isProbe) continue;  // 探査機以外はスキップ

    const probe = bodies[i];
    const speedBefore = vecLen(vHalf[i]);      // ステップ前の速度
    const speedAfter = vecLen(probe.velocity); // ステップ後の速度

    for (let j = 0; j < n; j++) {
        if (i === j) continue;  // 自分自身はスキップ

        const other = bodies[j];
        if (other.mass < 1e-6) continue;  // 質量が小さすぎる天体はスキップ

        // 距離計算
        const rx = probe.position[0] - other.position[0];
        const ry = probe.position[1] - other.position[1];
        const rz = probe.position[2] - other.position[2];
        const dist = Math.sqrt(rx * rx + ry * ry + rz * rz);

        // パラメータ取得
        const encounterMultiplier = opts?.encounterMultiplier ?? 2.5;
        const deltaVThreshold = opts?.deltaVThreshold ?? 0.05;
        const gap = opts?.minGap ?? 0.5;
        const encounterRadius = Math.max((other.radius || 1) * encounterMultiplier, 1.0);
        const lastAt = other._lastEncounterAt || 0;

        // === 3つの条件チェック ===
        if (dist <= encounterRadius &&           // 条件1: 距離
            simTime - lastAt > gap) {            // 条件3: クールダウン

            const deltaV = speedAfter - speedBefore;

            if (deltaV > deltaVThreshold) {      // 条件2: 速度増加
                // スイングバイ検出！
                events.swingBys.push({
                    probeId: probe.id,
                    bodyId: other.id,
                    deltaV,
                    time: simTime
                });
                other._lastEncounterAt = simTime;  // 検出時刻を記録
            }
        }
    }
}
```

#### 4.4.3 検出パラメータの調整履歴

現在の設定値（DEBUG.md セクション3で最適化）:
```typescript
const swingOptions = {
    encounterMultiplier: 2.5,   // 影響圏 = 惑星半径 × 2.5
    deltaVThreshold: 0.01,      // 最小速度増加量 = 0.01
    minGap: 0.4                 // クールダウン = 0.4秒
};
```

**調整理由:**
- `encounterMultiplier`: 2.2 → 2.5（影響圏を少し広げて検出しやすく）
- `deltaVThreshold`: 0.03 → 0.01（閾値を下げて弱い効果も検出）
- `minGap`: 0.6 → 0.4（連続検出の間隔を短縮）

詳細は `DEBUG.md セクション2-3` を参照。

#### 4.4.4 検出パラメータの効果

| パラメータ | 値 | 効果 | 変更すると... |
|-----------|-----|------|--------------|
| **encounterMultiplier** | 2.5 | 影響圏の大きさ | 大きくする → 検出しやすくなる |
| **deltaVThreshold** | 0.01 | 最小速度増加 | 小さくする → 弱い効果も検出 |
| **minGap** | 0.4秒 | 連続検出の間隔 | 小さくする → 同じ惑星で複数回検出可能 |

#### 4.4.5 実際の検出例

**例1: 木星でのスイングバイ成功**
```
1. 探査機が木星に接近
   → dist = 30（木星の半径14 × 2.5 = 35以下）
   ✅ 条件1: クリア

2. 前回の検出から0.4秒以上経過
   → simTime - lastAt = 5.2秒
   ✅ 条件3: クリア

3. 速度が増加
   → speedBefore = 29.5
   → speedAfter = 30.3
   → deltaV = 0.8（0.01より大きい）
   ✅ 条件2: クリア

→ スイングバイ検出！
→ コンソール: "Swing-by detected at t=5.20: probe around Jupiter deltaV=0.800"
→ HUDカウンター +1
```

**例2: 地球でのスイングバイ（失敗例）**
```
1. 探査機が地球に接近
   → dist = 12（地球の半径5.5 × 2.5 = 13.75以下）
   ✅ 条件1: クリア

2. 前回の検出から0.4秒以上経過
   ✅ 条件3: クリア

3. 速度増加が小さすぎる
   → speedBefore = 29.5
   → speedAfter = 29.506
   → deltaV = 0.006（0.01より小さい）
   ❌ 条件2: 失敗

→ スイングバイ検出されず
→ 影響圏内だが効果が小さすぎる
```

#### 4.4.6 惑星ごとの検出難易度

| 惑星 | 質量 | 影響圏半径 | 典型的なdeltaV | 検出難易度 |
|------|------|-----------|--------------|----------|
| **木星** | 317.8 | 35 | 0.5-1.5 | ★（易） |
| **土星** | 95.16 | 30 | 0.3-0.8 | ★★（易） |
| **海王星** | 17.1 | 22.5 | 0.1-0.3 | ★★★（中） |
| **天王星** | 14.5 | 22.5 | 0.1-0.3 | ★★★（中） |
| **金星** | 0.815 | 12.5 | 0.005-0.015 | ★★★★（難） |
| **地球** | 1.0 | 13.75 | 0.006-0.018 | ★★★★（難） |
| **火星** | 0.107 | 10 | 0.001-0.003 | ★★★★★（極難） |
| **水星** | 0.055 | 7.5 | <0.001 | ★★★★★（極難） |

**推奨ターゲット:**
- 初心者: 木星、土星
- 中級者: 天王星、海王星
- 上級者: 地球、金星（deltaVが閾値ギリギリ）

#### 4.4.7 イベント処理

スイングバイ検出時の処理（`threeSetup.ts:551-583`）:

1. **コンソールログ出力:**
   ```
   Swing-by detected at t=5.20: probe around Jupiter deltaV=0.800
   ```

2. **HUDカウンター増加:**
   ```typescript
   state.slingshots += 1;
   ```

3. **赤いマーカー表示:**
   - 惑星位置に赤い球体を表示（半径0.8）
   - 1.2秒後に自動削除

4. **探査機の発光効果:**
   - マテリアルの`emissive`色を赤色に変更
   - 0.5秒後に元に戻る

### 4.5 重心（COM）補正

システムの重心が静止するように初期条件を補正：

**速度補正:**
```typescript
const totalMomentum = Σ (m_i * v_i)
const comVelocity = totalMomentum / Σ m_i
for each body:
    body.velocity -= comVelocity
```

**位置補正:**
```typescript
const comPosition = Σ (m_i * r_i) / Σ m_i
for each body:
    body.position -= comPosition
```

これにより、系全体が座標原点から漂流することを防ぐ。

### 4.6 速度単位の換算

シミュレーション内部の速度（scene units/sec）を実際の速度（km/s）に換算する方法。

#### 4.6.1 換算の必要性

HUDに表示される速度は、プレイヤーが実際の宇宙探査機との比較を行えるように、実際の単位系（km/s）で表示する必要があります。しかし、シミュレーション内部では独自の単位系（scene units/sec）を使用しているため、換算が必要です。

#### 4.6.2 換算係数の導出

**地球公転速度を基準にした換算:**

1. **シミュレーション内の地球公転速度:**
   ```typescript
   v_earth = sqrt((G × M_sun) / r_earth)
   v_earth = sqrt((0.133 × 333,000) / 100)
   v_earth ≈ 21.0 scene units/sec
   ```

2. **実際の地球公転速度:**
   - 約 **30 km/s**（天文学的実測値）

3. **換算係数:**
   ```typescript
   VELOCITY_TO_KM_PER_SEC = 30 km/s / 21.0 scene units/sec
                          ≈ 1.43 km/s per scene unit/sec
   ```

#### 4.6.3 実装

**定数定義（`threeSetup.ts:31-38`）:**
```typescript
export const PHYSICS_SCALE = {
    // ... 他のスケール定数 ...

    // Velocity conversion: scene units/sec to km/s
    // Based on Earth orbital velocity: ~21 scene units/sec = 30 km/s (real)
    VELOCITY_TO_KM_PER_SEC: 1.43,  // multiply scene velocity by this to get km/s

    // Fuel consumption rate: % consumed per unit delta-v
    // With dvScale = 0.02, single direction thrust consumes 0.02% per frame
    // Total fuel = 100%, allows ~5000 frames (~83 seconds at 60fps) of continuous thrust
    FUEL_CONSUMPTION_RATE: 1.0,
};
```

**HUD更新時の換算（`GameCanvas.tsx:190-196`）:**
```typescript
const speed = state.velocity ? state.velocity.length() : 0;
const speedKmPerSec = speed * PHYSICS_SCALE.VELOCITY_TO_KM_PER_SEC;
// ...
hudSetters.setVelocity(speedKmPerSec);  // km/s単位で表示
```

#### 4.6.4 換算結果の妥当性

**換算例:**
- 探査機速度 25 scene units/sec → **35.7 km/s**

**実際の宇宙探査機との比較:**
| 探査機 | 速度 (km/s) | 用途 |
|-------|-----------|------|
| ボイジャー1号 | 17 | 太陽系脱出 |
| ニューホライズンズ | 16 | 冥王星探査（史上最速） |
| パーカー・ソーラー・プローブ | 最大192 | 太陽接近時 |
| **一般的な外惑星探査機** | **30-40** | **木星・土星探査** |

**結論:** 換算後の速度（35.7 km/s）は、地球軌道から外惑星へ向かう探査機として**非常に現実的**です。

#### 4.6.5 速度スケールの意味

この換算により、プレイヤーは以下を実感できます：
- 地球軌道速度 ≈ 30 km/s
- わずか5%の加速（1.05倍）で外惑星へ到達可能な軌道へ
- スイングバイによる数 km/s の加速の重要性
- 実際の宇宙探査と同じオーダーの速度感覚

---

## 5. コンポーネント設計

### 5.1 コンポーネント階層

```
page.tsx (Client Component)
├─ GameCanvas.tsx (Client Component)
│  └─ threeSetup.ts (Three.js初期化モジュール)
│     └─ physics.ts (物理エンジンモジュール)
├─ HUD.tsx (インタラクティブUI統合コンポーネント)
│  ├─ MiniChart.tsx (リアルタイムグラフ表示)
│  ├─ MissionProgress.tsx (ミッション進捗表示)
│  ├─ ControlsHelp.tsx (操作方法表示)
│  └─ SettingsPanel.tsx (シミュレーション設定)
└─ CameraControls.tsx (カメラ視点切り替え)
```

### 5.2 各コンポーネントの責務

#### 5.2.1 page.tsx

**責務:**
- アプリケーションのルートコンポーネント
- HUD用のReact state管理（useState）
- シミュレーションパラメータ管理（probeSpeedMult, gravityG, starMass）
- 子コンポーネントへのprops配布

**主要state:**
```typescript
const [status, setStatus] = useState<string>('Idle');
const [velocity, setVelocity] = useState<number>(0);
const [distance, setDistance] = useState<number>(0);
const [fuel, setFuel] = useState<number>(100);
const [slingshots, setSlingshots] = useState<number>(0);
const [probeSpeedMult, setProbeSpeedMult] = useState<number>(1.1);
const [gravityG, setGravityG] = useState<number>(1.0);
const [starMass, setStarMass] = useState<number>(4000);
```

**HUD settersの安定化:**
```typescript
const hudSetters = React.useMemo(
    () => ({ setStatus, setVelocity, setDistance, setFuel, setSlingshots }),
    []
);
```
- `useMemo`により、setterオブジェクトの参照を固定
- `GameCanvas`の`useEffect`依存配列に含めても不要な再実行を防ぐ

#### 5.2.2 GameCanvas.tsx

**責務:**
- HTMLCanvasElementの管理（useRef）
- Three.jsの初期化とクリーンアップ
- 固定タイムステップアニメーションループ
- キーボード入力処理
- 物理シミュレーションステップの呼び出し
- HUD更新のスロットリング
- 軌跡ポイントの追加
- OrbitControlsの更新

**Props:**
```typescript
interface Props {
    hudSetters?: HUDSetters;
    probeSpeedMult?: number;
    gravityG?: number;
    starMass?: number;
}
```

**キーイベント処理:**
- `keydown`/`keyup`で入力状態を管理
- 各物理ステップ前にデルタvを計算し適用
- `R`キーでシーンを破棄・再初期化

**HUD更新ロジック:**
```typescript
const shouldUpdateTime = nowMs - lastMs > 200; // 200msスロットリング
const largeChange = Math.abs(speed - lastVals.velocity) > 0.5 || /* 他の閾値チェック */;

if (shouldUpdateTime || largeChange) {
    // setState呼び出し
}
```

#### 5.2.3 threeSetup.ts

**責務:**
- Three.jsシーンの構築（Scene, Camera, Renderer）
- 照明の設定（AmbientLight, DirectionalLight）
- 天体メッシュの作成と配置
- OrbitControlsの初期化
- 軌跡（trail）可視化のセットアップ
- 物理エンジンとの統合
- 重心補正の実行
- スイングバイイベントのビジュアルフィードバック

**エクスポート関数:**
```typescript
export function initThreeJS(
    canvas: HTMLCanvasElement,
    options?: { probeSpeedMult?: number; G?: number; starMass?: number }
): {
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    dispose: () => void;
    state: ProbeState;
    probe: THREE.Mesh;
    controls: OrbitControls;
    addTrailPoint: (p: THREE.Vector3) => void;
    stepSimulation: (dt: number) => void;
}
```

**内部処理フロー:**
1. シーン・カメラ・レンダラーの生成
2. 中央星と8惑星のメッシュ作成
3. 各天体を`Body`型の配列に登録
4. 円軌道速度の計算と初期速度設定
5. 重心速度・位置の補正
6. OrbitControlsとTrail機能の初期化
7. `stepSimulation`関数の定義（physics.tsを呼び出し、結果をメッシュに反映）

**グローバルAPI:**
- `window.__applyDeltaVToProbe(dv: Vec3)`: 探査機の速度を外部から変更するためのデバッグAPI

#### 5.2.4 physics.ts

**責務:**
- Three.jsに依存しない純粋な物理演算
- N体シミュレーションの実装
- Leapfrog/Velocity-Verlet積分器
- スイングバイ検出ロジック
- ベクトル演算ユーティリティ

**エクスポート型:**
```typescript
export type Vec3 = [number, number, number];

export type Body = {
    id: string;
    mass: number;
    position: Vec3;
    velocity: Vec3;
    radius?: number;
    isProbe?: boolean;
    isStatic?: boolean;
    _lastEncounterAt?: number;
};

export type StepResult = {
    bodies: Body[];
    events: { swingBys: Array<{ probeId: string; bodyId: string; deltaV: number; time: number }> };
};
```

**主要関数:**
```typescript
export function stepBodies(
    origBodies: Body[],
    dt: number,
    G = 1.0,
    simTime = 0,
    softening = 0.1,
    opts?: SwingByOptions
): StepResult
```

**ユニットテスト可能:**
- 純粋関数として設計
- ブラウザAPIに依存しない
- Vitestでテスト実行可能

#### 5.2.5 HUD.tsx

**責務:**
- 探査機のテレメトリ情報を1行のコンパクト表示
- ドロップダウンパネルの統合管理
- 4つのボタンの排他的な動作制御
- 子コンポーネント（グラフ、ミッション、操作方法、設定）の条件付きレンダリング

**Props:**
```typescript
interface HUDProps {
    status?: string;
    velocity?: number;
    distance?: number;
    fuel?: number;
    slingshots?: number;
    velocityHistory?: DataPoint[];
    distanceHistory?: DataPoint[];
    probeSpeedMult?: number;
    setProbeSpeedMult?: (v: number) => void;
    gravityG?: number;
    setGravityG?: (v: number) => void;
    starMass?: number;
    setStarMass?: (v: number) => void;
}
```

**内部state:**
- `showCharts`: グラフパネルの表示状態
- `showMissions`: ミッションパネルの表示状態
- `showHelp`: 操作方法パネルの表示状態
- `showSettings`: 設定パネルの表示状態

**排他制御:**
- 1つのパネルが開くと、他のパネルは自動的に閉じる

#### 5.2.6 MiniChart.tsx

**責務:**
- 速度または距離のリアルタイムグラフを描画
- Canvas APIを使用した軽量レンダリング
- 自動スケーリングとグリッド線の表示

**Props:**
```typescript
interface MiniChartProps {
    data: DataPoint[];
    color: string;
    label: string;
    unit: string;
    width?: number;
    height?: number;
}
```

**描画処理:**
- グリッド線（4分割）
- データポイントの折れ線グラフ
- 現在値の点表示
- 最小値・最大値のテキスト表示

#### 5.2.7 MissionProgress.tsx

**責務:**
- 5つのミッションの進捗を表示
- 達成状態の判定とビジュアル化
- 全体進捗率の計算

**Props:**
```typescript
interface MissionProgressProps {
    distance: number;
    velocity: number;
    slingshots: number;
    fuel: number;
}
```

**ミッション定義:**
- 各ミッションのID、タイトル、説明、目標値、達成条件

#### 5.2.8 ControlsHelp.tsx

**責務:**
- キーボード操作方法の表示
- 静的な情報表示（props不要）

**表示内容:**
- 矢印キーの説明
- Rキーの説明
- 注意事項

#### 5.2.9 SettingsPanel.tsx

**責務:**
- シミュレーションパラメータのスライダーUI
- リアルタイムで値を表示

**Props:**
```typescript
interface SettingsPanelProps {
    probeSpeedMult: number;
    setProbeSpeedMult: (v: number) => void;
    gravityG: number;
    setGravityG: (v: number) => void;
    starMass: number;
    setStarMass: (v: number) => void;
}
```

#### 5.2.10 CameraControls.tsx

**責務:**
- カメラ視点切り替えボタンの表示
- 画面左下に独立配置

**Props:**
```typescript
interface CameraControlsProps {
    cameraView: CameraView;
    setCameraView: (v: CameraView) => void;
}
```

**表示内容:**
- 自由視点ボタン
- 真上視点ボタン
- 探査機追従ボタン

#### 5.2.11 Controls.tsx（廃止）

**旧仕様:**
- シミュレーションパラメータの調整UI
- カメラ視点切り替えボタン
- 操作方法のガイド表示

**現在の状態:**
- このコンポーネントは使用されていません（display: none）
- 機能はHUD.tsx、SettingsPanel.tsx、CameraControls.tsxに分割されました

---

## 6. 技術詳細

### 6.1 Three.js統合

**初期化パターン:**
```typescript
useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const { scene, camera, renderer, dispose } = initThreeJS(canvas);

    // アニメーションループ開始
    const animate = () => { /* ... */ };
    requestAnimationFrame(animate);

    return () => {
        cancelAnimationFrame(rafRef.current);
        dispose();
    };
}, [/* dependencies */]);
```

**メモリ管理:**
- `dispose()`関数でジオメトリ・マテリアル・レンダラーを明示的に破棄
- コンポーネントアンマウント時に`useEffect`のクリーンアップで実行

### 6.2 パフォーマンス最適化

#### 6.2.1 HUD更新のスロットリング

**問題:**
- 60FPSループで毎フレームsetStateを呼ぶとReactの再レンダリング負荷が高い

**解決策:**
- 200msスロットリング（最大5Hz更新）
- 閾値ベースの即時更新（大きな変化時のみ）

#### 6.2.2 Setter参照の安定化

**問題:**
- 親コンポーネントの再レンダリングでsetter関数オブジェクトが再生成される
- `GameCanvas`の`useEffect`依存配列に含まれる場合、不要な再実行が発生

**解決策:**
- `useMemo`で空依存配列を指定し、参照を固定

#### 6.2.3 軌跡の間引き

**実装:**
- 最大2000ポイントでリングバッファ化
- Catmull-Rom曲線で滑らかに補間
- 分割数を動的調整（最大3000セグメント）

#### 6.2.4 レンダラー設定

```typescript
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
```
- 高DPIディスプレイでの過剰なピクセル描画を抑制
- PixelRatioを2に制限

### 6.3 型安全性

**TypeScript設定:**
- `strict: true`（厳格モード）
- すべてのコンポーネント・関数に明示的な型注釈
- `THREE.Vector3`や`Body`型による型推論の活用

**既知の型警告:**
- `three/examples/jsm`（OrbitControlsなど）の型宣言が不完全
- ランタイムには影響しないが、エディタ上で警告が表示される可能性

---

## 7. ディレクトリ構造とファイル説明

```
space-probe-game-next/
├── src/
│   ├── app/
│   │   ├── layout.tsx          # アプリケーションルートレイアウト
│   │   ├── page.tsx            # メインページ（状態管理・履歴データ管理）
│   │   └── globals.css         # グローバルスタイル（HUD、UI配置、アニメーション）
│   ├── components/
│   │   ├── GameCanvas.tsx      # Three.jsキャンバス・アニメーションループ
│   │   ├── HUD.tsx             # インタラクティブUI統合・ドロップダウン制御
│   │   ├── MiniChart.tsx       # リアルタイムグラフ描画（Canvas）
│   │   ├── MissionProgress.tsx # ミッション進捗表示
│   │   ├── ControlsHelp.tsx    # 操作方法表示
│   │   ├── SettingsPanel.tsx   # シミュレーション設定UI
│   │   ├── CameraControls.tsx  # カメラ視点切り替えボタン
│   │   └── Controls.tsx        # パラメータ調整UI（廃止・非表示）
│   ├── lib/
│   │   ├── threeSetup.ts       # Three.js初期化・シーン構築
│   │   ├── physics.ts          # N体物理エンジン
│   │   └── __tests__/
│   │       ├── physics.test.ts         # 物理エンジン基本テスト
│   │       └── physics.swingby.test.ts # スイングバイ検出テスト
│   └── types/
│       └── index.d.ts          # グローバル型定義
├── public/                     # 静的アセット
│   └── textures/               # 惑星テクスチャ画像
│       ├── earth.jpg           # 地球のテクスチャ
│       ├── mars.jpg            # 火星のテクスチャ（オプション）
│       └── ...                 # 他の惑星（追加可能）
├── node_modules/               # 依存パッケージ
├── package.json                # プロジェクト設定・依存関係
├── package-lock.json           # 依存バージョンロック
├── next.config.js              # Next.js設定
├── tsconfig.json               # TypeScript設定
├── vitest.config.ts            # Vitestテスト設定
├── README.md                   # プロジェクト説明（簡易）
├── REFACTOR_SUMMARY.md         # リファクタリング記録・変更履歴
├── Coding.md                   # 実装詳細レポート
└── SPEC.md                     # 本ドキュメント（仕様書兼設計書）
```

### 7.1 主要ファイル詳細

| ファイル | 行数（概算） | 主要な責務 |
|---------|-------------|-----------|
| `src/app/page.tsx` | 87 | 状態管理、コンポーネント統合、履歴データ管理 |
| `src/components/GameCanvas.tsx` | 170 | Three.js統合、アニメーションループ、入力処理 |
| `src/components/HUD.tsx` | 193 | インタラクティブUI統合、ドロップダウン制御 |
| `src/components/MiniChart.tsx` | 105 | リアルタイムグラフ描画（Canvas） |
| `src/components/MissionProgress.tsx` | 106 | ミッション進捗表示 |
| `src/components/ControlsHelp.tsx` | 20 | 操作方法表示 |
| `src/components/SettingsPanel.tsx` | 62 | シミュレーション設定UI |
| `src/components/CameraControls.tsx` | 37 | カメラ視点切り替えボタン |
| `src/components/Controls.tsx` | 37 | パラメータ調整UI（廃止・非表示） |
| `src/lib/threeSetup.ts` | 350 | Three.jsシーン構築、天体配置、物理統合 |
| `src/lib/physics.ts` | 151 | N体物理エンジン、スイングバイ検出 |

---

## 8. テスト戦略

### 8.1 ユニットテスト

**テストフレームワーク:** Vitest 3.2.4

**テスト対象:**
- `physics.ts`の純粋関数
- N体シミュレーションの数値安定性
- スイングバイ検出ロジック

**テストファイル:**

#### 8.1.1 `src/lib/__tests__/physics.test.ts`

**目的:** 基本的な物理演算の動作確認

**テストケース:**
- 2体（中央星と探査機）での軌道運動の保存性確認
- `stepBodies`が正常に実行され、body配列が返されること

#### 8.1.2 `src/lib/__tests__/physics.swingby.test.ts`

**目的:** スイングバイ検出の精度確認

**テストケース:**
- 3体（中央星、惑星、探査機）での近接通過シナリオ
- 5000ステップ（100秒相当）のシミュレーション
- 少なくとも1回以上のスイングバイイベントが検出されること

**実行方法:**
```bash
npm test
```

**期待結果:**
```
✓ src/lib/__tests__/physics.test.ts (1)
✓ src/lib/__tests__/physics.swingby.test.ts (1)

Test Files  2 passed (2)
     Tests  2 passed (2)
```

### 8.2 統合テスト（未実装）

**提案:**
- Playwrightなどを用いたE2Eテスト
- ブラウザ環境でのThree.jsレンダリング確認
- キーボード操作の自動化
- スクリーンショット比較

### 8.3 パフォーマンステスト（未実装）

**提案:**
- Chrome DevToolsのPerformanceプロファイラ
- FPS計測（60FPS維持の確認）
- メモリリーク検出（長時間実行時）

---

## 9. 既知の制約事項と今後の改善案

### 9.1 既知の制約事項

#### 9.1.1 型宣言の不完全性

**問題:**
- `three/examples/jsm/controls/OrbitControls`の型宣言が不完全
- エディタ上で型警告が表示される（ランタイムには影響なし）

**対策:**
- `@types/three`の最新版への更新
- 必要に応じて`src/types/index.d.ts`に型宣言を追加

#### 9.1.2 物理モデルの簡略化

**現状:**
- 中央星と惑星のみの多体重力（他の惑星同士の相互作用も計算されるが小さい）
- ソフトニング項による数値安定化（物理的に厳密ではない）
- 燃料消費が未実装（HUDは常に100%表示）

**将来の改善:**
- より高精度な積分器（RK4など）
- 燃料消費ロジックの実装
- 相対論的効果の考慮（高速度時）

#### 9.1.3 グローバルAPI依存

**問題:**
- `window.__applyDeltaVToProbe`によるデルタv適用
- グローバル汚染、テストの困難さ

**改善案:**
- `initThreeJS`の戻り値に`applyDeltaVToProbe`関数を含める
- `GameCanvas`側で明示的に保持・呼び出し

#### 9.1.4 SSR対応の不完全性

**現状:**
- `"use client"`により完全にクライアントサイドレンダリング
- Next.jsのSSRメリットを活かせていない

**影響:**
- 初回ロード時のJavaScriptバンドルが大きい
- SEOへの影響は限定的（ゲームアプリのため）

### 9.2 今後の改善案（優先度順）

#### 優先度: 高

1. **物理エンジンの詳細実装**
   - 燃料消費ロジックの追加
   - スイングバイによる燃料節約効果の可視化
   - 積分器の精度向上（RK4への移行検討）

2. **型警告の解消**
   - `@types/three`の更新
   - カスタム型宣言の追加

3. **ユニットテストの拡充**
   - エネルギー保存性のテスト
   - 角運動量保存性のテスト
   - エッジケース（衝突、遠距離）のテスト

#### 優先度: 中

4. **パフォーマンス最適化**
   - ArrowHelperの再利用（方向指示器の追加を検討する場合）
   - 惑星ジオメトリのLOD（Level of Detail）
   - PixelRatioとCSSサイズの整合性確認

5. **HUD・UI改善**
   - スイングバイ統計（累積速度増加、最高速度記録など）
   - ミッションモード（目標距離到達、燃料制限など）
   - タッチデバイス対応（仮想ジョイスティック）

6. **スイングバイ閾値のUI化**
   - `encounterMultiplier`, `deltaVThreshold`, `minGap`をControlsに追加
   - 実行時調整可能にする

#### 優先度: 低

7. **アクセシビリティ改善**
   - ARIA属性の追加
   - キーボードフォーカス管理
   - スクリーンリーダー対応

8. **デプロイ自動化**
   - Vercel連携
   - GitHub ActionsによるCI/CD
   - 自動テスト実行・ビルド検証

9. **追加機能**
   - 多体重力の可視化（重力ポテンシャル等高線など）
   - タイムワープ（シミュレーション速度変更）
   - リプレイ機能（軌道の記録・再生）

---

## 10. 開発・ビルド・デプロイ

### 10.1 開発環境のセットアップ

**前提条件:**
- Node.js 18以上
- npm 9以上

**手順:**
```bash
# リポジトリのクローン（またはディレクトリへ移動）
cd space-probe-game-next

# 依存パッケージのインストール
npm install

# 開発サーバーの起動（ホットリロード有効）
npm run dev
```

**ブラウザアクセス:**
```
http://localhost:3000
```

### 10.2 テストの実行

```bash
# ユニットテストの実行（Vitest）
npm test

# ウォッチモード（ファイル変更時に自動再実行）
npm test -- --watch

# カバレッジレポート生成
npm test -- --coverage
```

### 10.3 プロダクションビルド

```bash
# 最適化ビルド
npm run build

# ビルド成果物の確認
# .next/static/
# .next/server/

# ローカルでプロダクションサーバー起動
npm start
```

### 10.4 リンターの実行

```bash
# ESLintによるコードチェック
npm run lint

# 自動修正可能な問題を修正
npm run lint -- --fix
```

### 10.5 デプロイ（Vercel推奨）

**Vercel連携手順:**
1. GitHubリポジトリにプッシュ
2. Vercelダッシュボードで「New Project」
3. リポジトリを選択し、自動検出されるNext.js設定を確認
4. 「Deploy」をクリック

**自動化:**
- mainブランチへのプッシュで自動デプロイ
- プルリクエストごとにプレビューデプロイ

**環境変数:**
- 現在、環境変数は不要（すべてクライアントサイド）
- 将来的にAPIキーなどが必要な場合、Vercelの環境変数設定を使用

### 10.6 トラブルシューティング

#### 問題: TypeScript型エラーが解消されない

**解決策:**
```bash
# TypeScript Language Serverの再起動（VS Code）
Ctrl+Shift+P → "TypeScript: Restart TS server"

# node_modulesの再インストール
rm -rf node_modules package-lock.json
npm install
```

#### 問題: Three.jsの型警告

**原因:**
- `three/examples/jsm`の型宣言が不完全

**対処:**
- ランタイムには影響しないため、警告を無視
- 必要に応じて`src/types/index.d.ts`に型宣言を追加

#### 問題: ブラウザで「Module not found」エラー

**原因:**
- 開発サーバーの再起動が必要

**対処:**
```bash
# 開発サーバーを停止（Ctrl+C）
npm run dev
```

#### 問題: 物理シミュレーションが不安定

**確認項目:**
- ブラウザのパフォーマンスモニタでFPSを確認
- `fixedTimeStep`が適切か（推奨: 1/60）
- スパイラル・オブ・デス回避のクランプ処理（delta > 0.25）が動作しているか

---

## 付録

### A. 参考文献・資料

- **Three.js公式ドキュメント:** https://threejs.org/docs/
- **Next.js公式ドキュメント:** https://nextjs.org/docs
- **Leapfrog積分法:** Wikipedia - Leapfrog integration
- **N体問題:** Wikipedia - N-body problem
- **スイングバイ（重力アシスト）:** NASA - Gravity Assist

### B. ライセンス

**MIT License**

Copyright (c) 2025 space-probe-game-next Contributors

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

### C. 変更履歴（本ドキュメント）

| 日付 | バージョン | 変更内容 |
|------|-----------|---------|
| 2025-10-22 | 1.0 | 初版作成 - 全セクション完成 |
| 2025-10-24 | 1.1 | UIの大幅改善 - インタラクティブHUD、グラフ、ミッション進捗、カメラコントロール分離 |
| 2025-10-25 | 1.2 | 視覚化の改善 - 背景星のサイズ変更(2→10)、グリッド分割数変更(140→1000)、重力井戸グリッド可視化機能追加 |
| 2025-10-25 | 1.3 | 探査機の3Dデザイン - ボイジャー型探査機の実装、8パーツ構成、メタリック質感、スケール3倍 |
| 2025-10-26 | 1.4 | UI配置の最適化 - Swing-by回数をChartsパネル内に移動、重力井戸チェックボックスをSettingsパネル内に移動、Followカメラ視点距離の調整(-150→-70で探査機により近接) |
| 2025-10-26 | 1.5 | マテリアル明度判定による自己発光制御 - HSL色空間で明度判定（L<0.5）、暗いモデルのみ自己発光追加（ベースカラーの50%）、明るいモデルは元の見た目維持 |
| 2025-10-26 | 1.6 | 平面グリッド表示制御機能 - Settingsパネル内に平面グリッド表示チェックボックス追加、重力井戸グリッドと独立制御可能、両方同時表示・個別表示・完全非表示に対応 |
| 2025-10-26 | 1.7 | GLBモデルロード中の表示制御 - ロード中はVoyagerを非表示にしてチラつきを防止、ロード失敗時は自動的にVoyagerを表示、スムーズなモデル切り替えを実現 |
| 2025-10-26 | 1.8 | 動的モデル切り替え機能（状態保持） - シミュレーション中にモデル切り替え可能、位置・速度・燃料・軌跡など全状態を保持、シーン再初期化なしでモデルのみ置き換え |
| 2025-10-26 | 1.9 | モデル個別回転設定と長手方向自動検出 - バウンディングボックスから最長軸を自動検出、モデルごとにorientation設定（autoAlign, rotationY, invertDirection）、長手方向を進行方向に自動配置 |
| 2025-10-26 | 2.0 | シミュレーション開始制御機能 - "Free mode Start" ボタンの追加、初期ステータス "Stopped"、ボタンクリックまで物理シミュレーション停止、3D描画と物理演算の分離、accumulatorリセットによる時間溜まり防止 |
| 2025-10-26 | 2.1 | Bloomエフェクト実装 - UnrealBloomPassによる太陽の発光エフェクト、EffectComposerでポストプロセッシング、emissiveIntensity 2.5の強い自己発光、threshold 0.85で太陽のみ発光 |
| 2025-10-26 | 2.2 | タッチコントロール実装（スマホ対応） - 矢印ボタン（右下配置、40px×40px）とRボタン（右端中央、45px×45px円形）、レスポンシブデザイン（768px以下で表示）、タッチ/マウスイベント両対応、カメラボタンと統一デザイン |
| 2025-11-04 | 2.3 | 軌道投入ミッション実装 - 3段階達成条件（軌道範囲・速度・滞在時間）、範囲内で常時速度チェック、条件不満足時の自動リセット、時間ベースUI表示、Jupiter軌道投入ミッション追加（5.20 AU、13±1 km/s、10秒滞在）、レンダリング中の状態更新エラー修正（useEffect使用） |
| 2025-11-05 | 2.4 | 惑星視覚化の大幅改善 - 規約ベースの自動テクスチャ読み込み実装（全惑星対応、ファイル配置のみで自動適用）、テクスチャ使用時のcolor白リセット（氷などの白が正しく表示）、全惑星の自転実装（個別速度設定）、実測データに基づく地軸の傾き実装（Mercury 0.034°〜Uranus 97.8°）、金星の逆回転再現、木星・土星の高速回転再現、惑星影響圏（トーラス）非表示化、定数による一元管理（solarDefs配列）、Solar System Scope推奨リンク追加 |
| 2025-11-08 | 2.5 | リアルタイムシャドウイング実装 - 太陽-惑星間の位置関係を反映した影生成、PointLightによる放射状太陽光シミュレーション（DirectionalLightから変更で影の方向が物理的に正確に）、超高解像度シャドウマップ（4096×4096、2048から倍増）、強力なコントラスト設定（Ambient 0.2、PointLight 1.2）、惑星は影を受け取るのみ（castShadow=false、惑星間日食なし）、太陽位置の動的追従、シャドウアクネ軽減バイアス微調整（-0.00005） |
| 2025-11-08 | 2.6 | モバイルUI改善：Resetボタン移動 - 右上のResetボタンを削除（TouchControls）、SettingsパネルにReset Simulationボタンを追加（モバイルのみ表示、768px以下）、サイドバーと同じ背景色（rgba(0,20,40,0.98)）、Space Monoフォント統一、ホバー/アクティブ効果付き、区切り線で視覚的に分離 |
| 2025-11-08 | 2.7 | 映画的ポストプロセッシングエフェクト実装 - Film Grain（0.15強度）で質感追加、Vignetteエフェクト（offset 0.8, darkness 1.2）で中央集中、Bloom調整（strength 0.8, radius 0.3, threshold 0.9）で控えめな輝き、太陽光色温度調整（0xffffee：5500K温白色）、環境光を暗い青紫に変更（0x0a0a1a）、惑星自転速度2倍化、シミュレーションからリアルな宇宙空間への視覚的転換 |
| 2025-11-11 | 2.8 | モバイルSafariクラッシュ対策（4段階の改善） - (1) Three.js初期化の遅延（STARTボタン押下まで初期化しない）、(2) Safari特有の最適化（アンチエイリアス無効、ピクセル比1.5、シャドウ無効、Bloom 1/4解像度、Film/Vignette無効、ジオメトリ簡素化、テクスチャ無効）、(3) メモリスパイクの真因発見（初回アクセス時の8惑星テクスチャ同時読み込み）と段階的テクスチャローディング実装（500ms間隔で順次ロード）、(4) ローディング画面追加（初期化完了まで確実に待機、"INITIALIZING..."表示、スピナーアニメーション）、デバイス別読み込み時間（Safari mobile初回5-6秒/2回目以降1秒、Desktop/Other 1秒） |
| 2025-11-12 | 2.9 | 照明とビジュアル品質の改善 - アンビエントライト強度3倍増（0.2→0.6）、アンビエントライト色明度化（0x0a0a1a→0x404060）、全画面視認性向上、探査機視認性向上（Voyagerプローブ全パーツに発光追加：メインボディ0.3、パラボラアンテナ0.4、RTG電源0.6赤オレンジ、磁力計センサー0.8オレンジ）、GLBモデル発光強化（暗い部分70%/明るい部分40%発光）、リアルな発光表現（RTG放射性同位体、アクティブセンサー）、暗い宇宙でも探査機が常に視認可能 |
| 2025-11-12 | 2.10 | ゲーム説明画面の追加 - ローディング完了後に"HOW TO PLAY"画面を自動表示（START画面→LOADING→説明画面→シミュレーション開始の4段階フロー）、目的・操作方法・ヒントの3セクション構成、青い光るボーダーとグラデーションボタン（#0066cc→#00ccff）のSF風デザイン、"START MISSION"ボタンでゲーム開始、モバイルレスポンシブ対応、初心者に優しいUX、背景に太陽系が微かに見える半透明デザインで没入感維持 |
| 2025-11-16 | 2.11 | 効果音システム実装とモバイルSafari対応 - Howler.js使用の効果音システム実装（8種類定義、ENGINE_THRUST実装済み）、エンジン噴射音のループ再生（上矢印キー押下中）、速度に応じた動的ピッチ調整（1.0x-1.5x）、HTML5 Audio使用でモバイルSafari完全対応、事前ロード（preload: true）で確実な再生、再生状態の手動追跡（playingRef）でモバイルSafariの断続的再生問題を解決、TouchControlsに`onTouchCancel`イベント追加で入力状態の安定化、**イベントハンドラ内での直接再生/停止実装**（キーボード: onKeyDown/onKeyUp、タッチ: handleTouchStart/handleTouchEnd）でモバイル音声ポリシー準拠、アニメーションループからの再生削除（ピッチ調整のみ残す）、`window.__soundEffects`経由でTouchControlsへの共有、光跡色を青白色（0xAADDFF）に変更、詳細なコンソールログでモバイルデバッグサポート |
| 2026-12-25 | 3.0 | ゲームの全面改良 - 得点制のグランドツアー、スイングバイの評価、コンボ、通信時間、ハンガーの強化、ミッション22件、ゴースト、新しい探査機PATHFINDER。描画・音・画面の書き直し、Howler.jsの廃止。詳細は「バージョン3.0」の章 |

---

**ドキュメント終了**

本仕様書兼設計書は、プロジェクトの理解と保守を目的として作成されました。
質問やフィードバックがある場合は、プロジェクトのIssueトラッカーまたはコントリビューターに連絡してください。
