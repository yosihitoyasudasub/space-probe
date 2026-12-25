"""Builds every sound effect of ORBITAL LINES and saves them as MP3 files.

    python tools/audio/build_sounds.py public/sounds/fx [name ...]

Needs numpy (the Python inside Blender has it) and ffmpeg on the PATH. Give names to rebuild only those.

Each sound is a stack of layers: a weight layer (sub), a body (shaped noise, resonances), detail (sparks,
debris) and a room. Single oscillators sound like an old games console, so none is ever left bare.
"""
import subprocess
import sys
import zlib
from pathlib import Path

import numpy as np

SR = 48000
TAU = 2 * np.pi
D4 = 293.66
SCALE = [0, 3, 5, 7, 10]  # D minor pentatonic, as in src/audio/sound.ts
rng = np.random.default_rng(1)


def note(step):
    return D4 * 2 ** (step // 5 + SCALE[step % 5] / 12)


def clock(seconds):
    return np.arange(int(seconds * SR)) / SR


def smooth(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# ------------------------------------------------------------------ layers (all return stereo, shape 2 x n)

def shaped_noise(seconds, shape, width=1.0):
    """Noise whose spectrum changes over time. shape(f, t) gives the amplitude at f Hz and t seconds."""
    size, hop = 2048, 512
    n = int(seconds * SR)
    frames = n // hop + 5
    f = np.fft.rfftfreq(size, 1 / SR)[None, :]
    t = ((np.arange(frames) - 2) * hop / SR)[:, None]
    amplitude = shape(np.maximum(f, 1), np.maximum(t, 0)) * np.ones((frames, f.shape[1]))
    window = np.hanning(size + 1)[:-1]

    def channel():
        spectrum = (rng.normal(size=amplitude.shape) + 1j * rng.normal(size=amplitude.shape)) * amplitude
        blocks = np.fft.irfft(spectrum, axis=1) * window
        out = np.zeros(frames * hop + size)
        for i in range(frames):
            out[i * hop:i * hop + size] += blocks[i]
        return out[size:size + n] if len(out) >= size + n else np.pad(out[size:], (0, n))[:n]

    middle, left, right = channel(), channel(), channel()
    x = np.stack([middle * (1 - width * 0.5) + left * width * 0.7, middle * (1 - width * 0.5) + right * width * 0.7])
    return x / (np.abs(x).max() + 1e-9)


def band(f, centre, octaves):
    """A soft bump around `centre`."""
    return np.exp(-(np.log2(f / centre) / octaves) ** 2)


def tilt(f, knee, slope):
    """Flat below the knee, falling above it: how large, distant things sound."""
    return 1 / (1 + (f / knee) ** slope)


def env(t, attack, decay, curve=1.0):
    return smooth(t, 0, attack) * np.exp(-np.maximum(t - attack, 0) / decay) ** curve


def sub(seconds, start, end, glide, decay, drive=1.6):
    """A falling bass note, driven a little so small speakers can hint at it."""
    t = clock(seconds)
    f = end + (start - end) * np.exp(-t / glide)
    level = env(t, 0.004, decay)
    # Overtones carry the punch where the bass itself is out of reach (laptops, phones)
    x = np.tanh((np.sin(TAU * np.cumsum(f) / SR) + 0.35 * level) * drive * 1.5 * level)
    return np.stack([x, x])


def modal(seconds, base, partials, spread=0.0015, attack=0.002):
    """Struck glass or metal: partials are (ratio, level, decay)."""
    t = clock(seconds)
    out = np.zeros((2, len(t)))
    for ratio, level, decay in partials:
        for c in range(2):
            f = base * ratio * (1 + (c - 0.5) * spread + rng.normal() * spread * 0.3)
            if f < SR * 0.45:
                out[c] += level * np.sin(TAU * f * t + rng.uniform(0, TAU)) * np.exp(-t / decay)
    return out * smooth(t, 0, attack)


GLASS = [(1, 1, 0.42), (2.003, 0.32, 0.26), (2.76, 0.20, 0.16), (5.40, 0.09, 0.07), (8.93, 0.04, 0.035)]
PLATE = [(1, 1, 0.5), (1.59, 0.7, 0.42), (2.14, 0.6, 0.34), (2.92, 0.5, 0.25), (3.6, 0.36, 0.2), (4.9, 0.3, 0.14), (6.7, 0.2, 0.09)]


def pad(seconds, freqs, bright, voices=5, detune=0.0045):
    """A choir of slightly detuned strings. bright(t) = cutoff in Hz."""
    t = clock(seconds)
    cutoff = bright(t)
    out = np.zeros((2, len(t)))
    for f0 in freqs:
        for v in range(voices):
            f = f0 * (1 + detune * (v / (voices - 1) * 2 - 1) + rng.normal() * 0.0004)
            pan = 0.5 + 0.42 * (v / (voices - 1) * 2 - 1) * (1 if rng.random() > 0.5 else -1)
            wobble = 0.0012 / (TAU * 5) * TAU * f * np.sin(TAU * rng.uniform(3.5, 5) * t + rng.uniform(0, TAU))
            phase, offset = TAU * f * t + wobble, rng.uniform(0, TAU)
            x = np.zeros(len(t))
            for k in range(1, 19):
                if f * k > 9000:
                    break
                x += np.sin(k * phase + offset * k * k) / k * tilt(f * k, cutoff, 3)
            out[0] += x * np.sqrt(1 - pan)
            out[1] += x * np.sqrt(pan)
    return out / (np.abs(out).max() + 1e-9)


def sparks(seconds, count, when, low, high, decay=0.03):
    """Many tiny glints, each at its own time, pitch and place."""
    out = np.zeros((2, int(seconds * SR)))
    for _ in range(count):
        at = int(np.clip(when(), 0, seconds - 0.05) * SR)
        length = min(int(decay * 6 * SR), out.shape[1] - at)
        t = np.arange(length) / SR
        x = np.sin(TAU * low * (high / low) ** rng.random() * t) * np.exp(-t / (decay * rng.uniform(0.5, 1.5))) * smooth(t, 0, 0.001)
        pan, level = rng.random(), rng.uniform(0.2, 1)
        out[0, at:at + length] += x * level * np.sqrt(1 - pan)
        out[1, at:at + length] += x * level * np.sqrt(pan)
    return out / (np.abs(out).max() + 1e-9)


def debris(seconds, count, spread, low=180, high=2600):
    """Bits of rock: short, dull, inharmonic knocks that thin out."""
    out = np.zeros((2, int(seconds * SR)))
    for _ in range(count):
        at = int(min(rng.exponential(spread), seconds - 0.06) * SR)
        base = low * (high / low) ** rng.random()
        size = (low / base) ** 0.4
        length = min(int(0.09 * SR), out.shape[1] - at)
        t = np.arange(length) / SR
        x = sum(np.sin(TAU * base * r * t + rng.uniform(0, 6)) * np.exp(-t / (0.018 * size / r ** 0.5)) for r in (1, 1.47, 2.09, 2.83))
        x += rng.normal(size=length) * np.exp(-t / 0.004) * 1.4
        pan, level = rng.uniform(0.1, 0.9), rng.uniform(0.25, 1) * size
        out[0, at:at + length] += x * level * np.sqrt(1 - pan)
        out[1, at:at + length] += x * level * np.sqrt(pan)
    return out / (np.abs(out).max() + 1e-9)


# ------------------------------------------------------------------ treatment

def room(x, seconds=1.6, wet=0.3, dark=2600, predelay=0.018, tail=None):
    """Reverb. High tones die sooner than low ones, as in any real space."""
    n = int(seconds * 1.3 * SR)
    ir = shaped_noise(seconds * 1.3, lambda f, t: np.exp(-6.9 * t / (seconds * (0.25 + 0.75 * tilt(f, dark, 1.4)))) * tilt(f, dark * 2.2, 1.2) * smooth(f, 60, 220), 1.0)
    ir *= smooth(clock(seconds * 1.3)[:n], 0, 0.012)
    ir /= np.sqrt((ir ** 2).sum(axis=1, keepdims=True))
    delay = int(predelay * SR)
    keep = x.shape[1] + int((tail if tail is not None else seconds * 0.75) * SR)
    size = 1 << int(np.ceil(np.log2(x.shape[1] + ir.shape[1])))
    hall = np.fft.irfft(np.fft.rfft(x, size) * np.fft.rfft(ir, size), size)
    out = np.zeros((2, keep))
    out[:, :x.shape[1]] = x
    m = min(keep - delay, size)
    out[:, delay:delay + m] += hall[:, :m] * wet
    return out


def mix(*layers):
    """Layers are (level, sound) or (level, sound, start in seconds)."""
    ends = [int((l[2] if len(l) > 2 else 0) * SR) + l[1].shape[1] for l in layers]
    out = np.zeros((2, max(ends)))
    for layer in layers:
        at = int((layer[2] if len(layer) > 2 else 0) * SR)
        n = layer[1].shape[1]
        # A layer that stops dead while others go on is heard as a click
        end = 1 - smooth(np.arange(n) / n, 0.6, 1)
        out[:, at:at + n] += layer[0] * layer[1] * end
    return out


def shape(x, curve):
    return x * curve(clock(x.shape[1] / SR + 1)[:x.shape[1]])


def drive(x, amount):
    return np.tanh(x * amount) / np.tanh(amount)


def whoosh(seconds, peak, start, middle, end, octaves=1.0, sharp=0.16):
    """Something large rushing past: rises, passes at `peak`, falls away in pitch."""
    def spectrum(f, t):
        centre = np.where(t < peak, start * (middle / start) ** smooth(t, 0, peak), middle * (end / middle) ** smooth(t, peak, seconds))
        level = np.where(t < peak, np.exp(-((t - peak) / (peak * 0.45)) ** 2), np.exp(-(t - peak) / (sharp * 2)))
        return (band(f, centre, octaves) + 0.35 * band(f, centre * 0.32, octaves * 1.2)) * level
    return shaped_noise(seconds, spectrum, 0.8)


def thunder(seconds, knee, decay, slope=1.7):
    """Weighty noise that loses its top end as it dies."""
    return shaped_noise(seconds, lambda f, t: tilt(f, knee * np.exp(-t / (decay * 0.8)) + 70, slope) * smooth(f, 24, 60) * np.exp(-t / decay), 0.9)


def crack(seconds=0.05, decay=0.007):
    return shape(shaped_noise(seconds, lambda f, t: smooth(f, 500, 2500), 0.5), lambda t: np.exp(-t / decay))


def air(seconds, low, peak):
    """The breathy shimmer above a chord."""
    return shaped_noise(seconds, lambda f, t: smooth(f, low, low * 1.8) * tilt(f, 11000, 5) * np.exp(-((t - peak) / (peak + 0.12)) ** 2 * 2))


def chord(seconds, steps, attack, decay, top, octave=1.0):
    x = pad(seconds, [note(s) * octave for s in steps], lambda t: 250 + top * smooth(t, 0, attack * 1.8) * np.exp(-t / (decay * 1.1)))
    return shape(x, lambda t: smooth(t, 0, attack) * np.exp(-np.maximum(t - attack, 0) / decay))


def bells(seconds, steps, spacing, scale=1.0):
    parts = [(1 - 0.08 * i, modal(seconds, note(s) * scale, [(r, l, d * 1.9) for r, l, d in GLASS]), i * spacing) for i, s in enumerate(steps)]
    x = mix(*parts)
    return x / (np.abs(x).max() + 1e-9)


# ------------------------------------------------------------------ the sounds: name -> (loudness in dB, builder)

def tick(base, length=0.05):
    return mix((1, modal(length, base, [(1, 1, 0.012), (1.8, 0.5, 0.008), (3.1, 0.3, 0.004)], attack=0.0005)), (0.5, crack(0.02, 0.002)))


def orb(step):
    base = note(step)
    return room(mix(
        (1, modal(0.8, base, GLASS, attack=0.003)),
        (0.30, modal(0.5, base / 2, [(1, 1, 0.12)], attack=0.004)),
        (0.10, shape(shaped_noise(0.12, lambda f, t: band(f, base * 4, 0.7)), lambda t: env(t, 0.004, 0.025))),
    ), 1.1, 0.34, 4200, tail=0.35)


def gold():
    return room(mix(
        (0.8, bells(1.0, [7, 10, 14], 0.045)),
        (0.35, chord(0.9, [5, 7, 10], 0.03, 0.28, 3200)),
        (0.16, sparks(0.8, 26, lambda: rng.exponential(0.16), 3500, 9000)),
        (0.35, sub(0.4, 150, 73, 0.05, 0.12)),
    ), 1.5, 0.4, 4000, tail=0.6)


def gate():
    """A soft breath of air and a warm chord. Rings come in rows, so nothing here may buzz, ring or hiss."""
    breath = shaped_noise(0.6, lambda f, t: band(f, 520 + 380 * np.exp(-((t - 0.12) / 0.12) ** 2), 0.75) * np.exp(-((t - 0.12) / 0.13) ** 2), 0.7)
    t = clock(1.1)
    warm = np.zeros((2, len(t)))
    for step, level in ((0, 1), (3, 0.7), (5, 0.55)):
        for c in range(2):
            f = note(step) * (1 + (c - 0.5) * 0.003)
            warm[c] += level * (np.sin(TAU * f * t + c) + 0.18 * np.sin(TAU * 2 * f * t))
    warm *= smooth(t, 0, 0.07) * np.exp(-t / 0.26)
    return room(mix((0.34, breath), (0.30, warm, 0.04), (0.30, sub(0.4, 105, 73.4, 0.06, 0.13, 0.8), 0.05)), 1.6, 0.38, 1900, tail=0.5)

def slingshot(level):
    steps = {0: [0, 3, 5], 1: [0, 3, 5, 7], 2: [0, 3, 5, 7, 10]}[level]
    long = 1.3 + level * 0.55
    layers = [
        (0.95, sub(1.1 + level * 0.25, 170, 33, 0.10, 0.30 + level * 0.1, 2.2), 0.04),
        (0.85, whoosh(1.5, 0.10, 700, 3400 + level * 700, 170, 1.3, 0.2 + level * 0.05)),
        (0.45, drive(thunder(1.4, 2600, 0.22 + level * 0.06), 2.2), 0.05),
        (0.30 + level * 0.08, chord(long, steps, 0.07, 0.42 + level * 0.18, 3000 + level * 1100, 0.5), 0.05),
        (0.20 + level * 0.05, modal(1.2, 220, PLATE), 0.05),
    ]
    if level > 0:
        layers.append((0.10 * level, sparks(1.6, 40 * level, lambda: 0.08 + rng.exponential(0.3), 2800, 9500), 0))
    if level > 1:
        layers += [(0.16, air(2.0, 5200, 0.35), 0.05), (0.26, bells(1.8, [10, 15], 0.09), 0.12)]
    return room(drive(mix(*layers), 1.3), 2.0 + level * 0.5, 0.30, 3000, 0.028, tail=0.8 + level * 0.35)


def smash():
    return room(drive(mix(
        (0.8, sub(0.4, 210, 46, 0.035, 0.09, 2.4)), (0.7, crack()), (0.75, thunder(0.7, 4200, 0.09, 1.5)), (0.75, debris(0.9, 46, 0.13), 0.008),
    ), 1.8), 1.2, 0.24, 2400, tail=0.35)


def hit():
    """The hull takes it: a blow, bent metal, and the shield tearing."""
    t = clock(0.5)
    zap = shaped_noise(0.5, lambda f, s: band(f, 1500 + 900 * np.sin(s * 70), 0.35) * np.exp(-s / 0.13)) * (0.45 + 0.55 * np.sign(np.sin(TAU * 47 * t)) * (rng.random() * 0.2 + 0.8))
    return room(drive(mix(
        (1, sub(0.7, 150, 36, 0.05, 0.17, 3)), (0.8, crack(0.06, 0.009)), (0.8, thunder(0.9, 3000, 0.14)),
        (0.42, modal(1.1, 137, PLATE, 0.01)), (0.30, zap, 0.03), (0.25, debris(0.7, 14, 0.14, 500, 3500), 0.03),
    ), 2.0), 1.5, 0.24, 2200, tail=0.45)


def explosion():
    return room(drive(mix(
        (1, sub(2.4, 120, 25, 0.16, 0.6, 3)), (0.8, crack(0.08, 0.012)), (1, thunder(3.0, 5200, 0.55, 1.6)),
        (0.7, thunder(2.4, 1500, 0.40), 0.13), (0.38, debris(2.2, 90, 0.5, 120, 2400), 0.05), (0.2, modal(1.8, 83, PLATE, 0.012), 0.02),
    ), 2.4), 3.2, 0.42, 1700, 0.03, tail=1.4)


def ignition():
    rise = shaped_noise(2.8, lambda f, t: tilt(f, 240 + 3000 * smooth(t, 0, 0.35) * np.exp(-t / 1.1), 1.6) * smooth(f, 25, 70) * smooth(t, 0, 0.05) * np.exp(-np.maximum(t - 0.4, 0) / 0.75), 0.9)
    t = clock(2.8)
    flutter = 1 + 0.22 * np.interp(t, np.arange(0, 3, 0.035), rng.normal(size=86))
    return room(drive(mix(
        (0.9, sub(1.8, 105, 30, 0.22, 0.6, 2.6)), (0.5, crack(0.08, 0.014)), (1, rise * flutter),
        (0.22, shaped_noise(2.0, lambda f, s: band(f, 3800, 0.9) * smooth(s, 0, 0.1) * np.exp(-s / 0.5))),
    ), 1.9), 2.4, 0.25, 2000, tail=0.8)


def periapsis():
    """Time stretches: the world is sucked away and only a heartbeat is left."""
    pull = shaped_noise(1.1, lambda f, t: band(f, 3000 * (170 / 3000) ** smooth(t, 0, 0.9), 0.8) * smooth(t, 0, 0.1) * np.exp(-t / 0.5))
    beat = mix((1, sub(0.5, 82, 38, 0.03, 0.12, 2)), (0.14, thunder(0.3, 380, 0.05)))
    return room(mix((0.5, pull), (1, beat, 0.02), (0.72, beat, 0.27)), 2.4, 0.36, 1300, tail=0.6)


def near_miss():
    return room(mix((1, whoosh(0.7, 0.14, 500, 2300, 260, 0.75, 0.07)), (0.35, thunder(0.5, 500, 0.1), 0.1)), 0.9, 0.16, 2600, tail=0.15)


def discovery():
    """First sight of a new world: wide, slow and warm."""
    return room(mix(
        (0.75, chord(3.0, [0, 3, 5, 7], 0.28, 1.1, 2400, 0.5)), (0.30, chord(3.0, [10, 12, 15], 0.5, 0.9, 3400, 0.5), 0.1),
        (0.65, sub(1.8, 80, 36.7, 0.1, 0.8, 1.4)), (0.28, bells(2.0, [10, 13, 15], 0.17), 0.12), (0.10, air(2.4, 4500, 0.6)),
    ), 3.2, 0.5, 3000, 0.04, tail=1.0)


def reward(steps, top, weight, long):
    """Missions, combos, laps: one chord that blooms instead of notes running up a ladder."""
    return room(mix(
        (0.6, chord(long, steps, 0.035, long * 0.33, top, 0.5)), (0.42, bells(long, [steps[-1] + 5, steps[-1] + 7], 0.07), 0.02),
        (weight, sub(0.5, 140, 55, 0.05, 0.14)), (0.07, sparks(long, int(30 * long), lambda: rng.exponential(0.2 * long), 4000, 9500)),
    ), 1.8, 0.4, 3600, tail=0.55)


def finale():
    parts = []
    for i, steps in enumerate(([0, 3, 5], [2, 5, 7], [3, 7, 10, 12])):
        long = 2.2 + i * 1.1
        parts += [(0.55 + i * 0.1, chord(long, steps, 0.10, 0.7 + i * 0.55, 3000 + i * 1200, 0.5), i * 0.75),
                  (0.6, sub(1.4, 130, note([0, 2, 3][i]) / 8, 0.05, 0.5 + i * 0.2, 1.8), i * 0.75),
                  (0.12 + i * 0.05, thunder(1.4, 1800, 0.25), i * 0.75)]
    parts += [(0.3, bells(3.0, [10, 13, 15, 20], 0.16), 1.6), (0.14, air(3.6, 4800, 1.0), 0.9), (0.08, sparks(3.6, 130, lambda: 1.5 + rng.exponential(0.7), 3500, 10000))]
    return room(drive(mix(*parts), 1.2), 4.0, 0.5, 3200, 0.04, tail=1.6)


def rank(good):
    slam = mix((1, sub(0.9, 150, 34, 0.05, 0.25, 2.6)), (0.6, crack(0.05, 0.008)), (0.6, thunder(0.8, 2200, 0.12)), (0.2, modal(0.9, 180, PLATE)))
    if not good:
        return room(mix((1, slam), (0.32, chord(1.6, [0, 3], 0.05, 0.5, 1400, 0.5), 0.03)), 1.8, 0.32, 2200, tail=0.5)
    return room(drive(mix((0.95, slam), (0.62, chord(2.6, [0, 3, 5, 7, 10], 0.05, 0.9, 4200, 0.5), 0.03), (0.3, bells(2.2, [10, 15], 0.08), 0.06),
                          (0.10, sparks(2.0, 70, lambda: 0.05 + rng.exponential(0.4), 3500, 9500))), 1.2), 2.8, 0.42, 3400, tail=0.9)


def buzz(base, length, decay):
    """A soft warning tone: rich enough to be noticed, rounded enough not to hurt."""
    t = clock(length)
    x = np.stack([np.sin(TAU * base * t + 1.5 * np.exp(-t / 0.05) * np.sin(TAU * base * 2 * t + c) + 0.5 * np.sin(TAU * base * 0.5 * t)) for c in (0, 0.5)])
    return x * smooth(t, 0, 0.008) * np.exp(-t / decay) * smooth(-t, -length, -length + 0.03)


def alarm(urgent):
    pulses = [(1, buzz(b, 0.2, 0.09), i * 0.17) for i, b in enumerate([466, 440, 466] if urgent else [392, 330])]
    return room(mix(*pulses), 0.9, 0.28, 2400, tail=0.3)


def ping(base, low):
    return room(mix((1, buzz(base, 0.4, 0.09)), (0.5, modal(0.5, base * 2, GLASS)), (low, sub(0.3, 120, 60, 0.03, 0.07))), 1.5, 0.35, 3000, tail=0.4)


def radio():
    """Opening a channel: squelch, then a trace of the tone that keyed Apollo's transmitters."""
    burst = shaped_noise(0.16, lambda f, t: band(f, 1500, 0.8))
    t = clock(0.13)
    tone = np.stack([np.sin(TAU * 2525 * t)] * 2) * smooth(t, 0, 0.005) * smooth(-t, -0.13, -0.11)
    return mix((0.7, shape(burst, lambda s: env(s, 0.002, 0.035))), (0.16, tone, 0.045), (0.4, shape(burst, lambda s: env(s, 0.001, 0.012)), 0.18))


def lost():
    static = shaped_noise(2.0, lambda f, t: band(f, 1800 - 500 * t, 1.1) * np.exp(-t / 0.75))
    t = clock(2.0)
    gate_ = 0.25 + 0.75 * (np.interp(t, np.arange(0, 2.1, 0.03), rng.random(70)) > 0.25 + t * 0.3)
    down = chord(2.2, [0, 3], 0.02, 0.8, 1500, 0.5)
    k = np.minimum((clock(2.2) - 0.0) ** 1 * (1 - 0.13 * clock(2.2)), 2.19) * SR
    down = np.stack([np.interp(k, np.arange(down.shape[1]), c) for c in down])
    return room(mix((0.5, static * gate_), (0.6, down), (0.6, sub(1.4, 90, 27, 0.3, 0.5))), 2.6, 0.42, 1800, tail=0.8)


def comet():
    return room(mix((0.5, air(2.4, 3800, 0.8)), (0.3, sparks(2.4, 110, lambda: rng.normal(0.8, 0.45), 2600, 9000, 0.06)),
                    (0.35, chord(2.4, [10, 12, 15], 0.6, 0.7, 3600, 0.5))), 2.8, 0.55, 4200, tail=0.7)


def speed_mark():
    return room(mix((0.7, whoosh(1.1, 0.28, 300, 3600, 900, 0.8, 0.14)), (0.6, sub(0.6, 60, 118, 0.2, 0.25, 2)), (0.42, chord(1.3, [5, 7, 10], 0.22, 0.35, 4200, 0.5), 0.04)), 1.8, 0.36, 3600, tail=0.5)


def sun_dive():
    return mix((0.8, slingshot(2)), (0.75, drive(thunder(3.0, 1700, 0.8), 2)), (0.35, whoosh(2.2, 0.35, 200, 1500, 110, 1.3, 0.4)))


def bought():
    return room(mix((0.6, tick(420, 0.12)), (0.5, sub(0.4, 170, 70, 0.03, 0.09)), (0.3, modal(0.6, 330, PLATE), 0.07), (0.45, chord(1.0, [5, 7, 10], 0.04, 0.3, 3600, 0.5), 0.07)), 1.4, 0.32, 3400, tail=0.4)


SOUNDS = {
    'click': (-31, lambda: room(mix((1, tick(1250)), (0.4, sub(0.08, 260, 120, 0.01, 0.02))), 0.5, 0.12, 4000, tail=0.1)),
    'back': (-32, lambda: room(mix((1, tick(820)), (0.5, sub(0.1, 190, 90, 0.02, 0.025))), 0.5, 0.12, 3000, tail=0.1)),
    'bought': (-22, bought),
    'denied': (-27, lambda: room(mix((1, buzz(138, 0.1, 0.05)), (1, buzz(130, 0.14, 0.06), 0.11)), 0.6, 0.15, 1200, tail=0.1)),
    'count': (-37, lambda: tick(1900, 0.03)),
    'countdown': (-22, lambda: ping(293.66, 0.7)),
    'ignition': (-13, ignition),
    'orb-low': (-27, lambda: orb(2)),
    'orb-mid': (-28, lambda: orb(7)),
    'orb-high': (-30, lambda: orb(12)),
    'gold': (-22, gold),
    'gate': (-23, gate),
    'discovery': (-19, discovery),
    'periapsis': (-16, periapsis),
    'slingshot-good': (-17, lambda: slingshot(0)),
    'slingshot-great': (-15, lambda: slingshot(1)),
    'slingshot-perfect': (-13, lambda: slingshot(2)),
    'lap': (-22, lambda: reward([5, 7, 10], 2600, 0.3, 1.0)),
    'sun-dive': (-12, sun_dive),
    'hit': (-12, hit),
    'smash-1': (-15, smash),
    'smash-2': (-15, smash),
    'smash-3': (-15, smash),
    'near-miss-1': (-18, near_miss),
    'near-miss-2': (-18, near_miss),
    'combo-up': (-23, lambda: reward([5, 7, 10], 3800, 0.35, 0.7)),
    'combo-drop': (-26, lambda: room(shape(mix((0.6, chord(0.6, [2, 3], 0.01, 0.14, 900, 0.5)), (0.6, sub(0.4, 150, 50, 0.1, 0.12))), lambda t: 1 + 0 * t), 0.9, 0.25, 1500, tail=0.2)),
    'speed-mark': (-19, speed_mark),
    'comet': (-25, comet),
    'alarm': (-25, lambda: alarm(False)),
    'alarm-urgent': (-23, lambda: alarm(True)),
    'last-second': (-25, lambda: ping(392, 0.3)),
    'radio': (-34, radio),
    'mission': (-20, lambda: reward([3, 5, 7, 10], 4000, 0.5, 1.6)),
    'explosion': (-9, explosion),
    'lost': (-17, lost),
    'finale': (-13, finale),
    'rank-good': (-13, lambda: rank(True)),
    'rank-low': (-16, lambda: rank(False)),
}


# Loops are exactly periodic, so they can be cut anywhere; the file holds a little more than one period
PERIOD = 4.0


def periodic_noise(spectrum):
    n = int(PERIOD * SR)
    f = np.maximum(np.fft.rfftfreq(n, 1 / SR), 1)
    a = spectrum(f)
    x = np.stack([np.fft.irfft((rng.normal(size=len(f)) + 1j * rng.normal(size=len(f))) * a, n) for _ in range(2)])
    return x / x.std()


def wander(low, high, depth):
    """Slow periodic changes in level, so a loop never stands still."""
    x = periodic_noise(lambda f: ((f >= low) & (f <= high)).astype(float))[:1]
    return 1 + depth * np.clip(x, -2, 2) * 0.5


def loop_roar():
    body = periodic_noise(lambda f: tilt(f, 260, 1.5) * smooth(f, 28, 70)) * wander(3, 22, 0.55)
    hiss = periodic_noise(lambda f: band(f, 2600, 1.0)) * wander(5, 40, 0.5)
    return np.tanh((body + hiss * 0.16) * 0.8)


def loop_wind():
    return periodic_noise(lambda f: band(f, 620, 0.55) + 0.5 * band(f, 1700, 0.3) + 0.25 * band(f, 210, 0.5)) * wander(0.3, 2.5, 0.8)


def loop_reactor():
    """The ship at rest: a low chord of detuned machinery."""
    t = np.arange(int(PERIOD * SR)) / SR
    out = np.zeros((2, len(t)))
    for base in (36.75, 55, 73.5, 110.25):
        for k in range(1, 9):
            for c in range(2):
                f = round(base * k * PERIOD + (c - 0.5) * 2 * (1 + k % 3)) / PERIOD
                out[c] += np.sin(TAU * f * t + rng.uniform(0, TAU)) / k ** 1.5
    return out / out.std() * wander(0.25, 1.5, 0.4)


LOOPS = {'loop-roar': (-14, loop_roar), 'loop-wind': (-16, loop_wind), 'loop-reactor': (-18, loop_reactor)}


# ------------------------------------------------------------------ output

def loudness(x):
    """Loudest tenth of a second in dB, with bass and extreme treble counting less, as they do for ears."""
    n = x.shape[1]
    f = np.maximum(np.fft.rfftfreq(n, 1 / SR), 1)
    heard = np.fft.irfft(np.fft.rfft(x) * (f / 120) ** 2 / (1 + (f / 120) ** 2) * tilt(f, 9000, 4), n)
    power = np.concatenate([[0], np.cumsum((heard ** 2).mean(axis=0))])
    w = min(int(0.1 * SR), n)
    return 10 * np.log10((power[w:] - power[:-w]).max() / w + 1e-12)


PRESENCE = {'ignition': 3.2, 'explosion': 3.4, 'hit': 3.6, 'smash': 2.4, 'slingshot': 1.9, 'sun-dive': 2.4, 'near-miss': 1.5, 'loop-roar': 1.8}


def master(x, target, fade, presence):
    f = np.fft.rfftfreq(x.shape[1], 1 / SR)
    x = np.fft.irfft(np.fft.rfft(x) * smooth(f, 15, 32), x.shape[1])
    f = np.maximum(f, 1)
    middle, side = np.fft.rfft((x[0] + x[1]) / 2), np.fft.rfft((x[0] - x[1]) / 2)
    colour = (0.55 + 0.45 * smooth(f, 60, 170)) * (1 + (presence - 1) * smooth(f, 900, 3200))
    # Deep notes belong in the middle: spread out, they lose their weight
    middle, side = (np.fft.irfft(c, x.shape[1]) for c in (middle * colour, side * colour * smooth(f, 110, 320) * 0.85))
    x = np.stack([middle + side, middle - side])
    x = x * 10 ** ((target - loudness(x)) / 20)
    # Round off peaks above -5 dB so nothing clips
    knee, top = 0.56, 0.9
    size = np.abs(x)
    x = np.where(size > knee, np.sign(x) * (knee + (top - knee) * np.tanh((size - knee) / (top - knee))), x)
    if fade:
        n = min(int(0.25 * SR), x.shape[1] // 3)
        x[:, -n:] *= np.cos(np.linspace(0, np.pi / 2, n)) ** 2
    return x


def small(x):
    """What is left of a sound on speakers that cannot move much air."""
    f = np.fft.rfftfreq(x.shape[1], 1 / SR)
    return np.fft.irfft(np.fft.rfft(x) * smooth(f, 130, 260), x.shape[1])


def save(path, x, bitrate):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-c:a', 'libmp3lame', '-b:a', bitrate, str(path)],
                   input=x.T.astype('<f4').tobytes(), check=True)


if __name__ == '__main__':
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    wanted = sys.argv[2:]
    for name, (target, build) in {**SOUNDS, **LOOPS}.items():
        if wanted and name not in wanted:
            continue
        rng = np.random.default_rng(zlib.crc32(name.encode()))
        looped = name in LOOPS
        sound = build()
        if looped:
            sound = np.concatenate([sound, sound[:, :SR // 2]], axis=1)
        presence = next((v for k, v in PRESENCE.items() if name.startswith(k)), 1)
        sound = master(sound, target, not looped, presence)
        save(out / f'{name}.mp3', sound, '128k')
        print(f'{name:18} {sound.shape[1] / SR:5.2f}s  loudness {loudness(sound):6.1f}  on a laptop {loudness(small(sound)):6.1f}  peak {np.abs(sound).max():.2f}')
