"""The crowd at a penalty shootout (src/windows/campus/crowdNoise.ts), made
from recordings of real ones: layered so a few hundred voices are a few
thousand, spread across both ears, and cut so the loop has no join.

    python3 tools/campus/crowd.py ETW TUX

ETW is Eat the Whistle's data folder (Debian/Ubuntu's etw-data:
usr/share/games/etw), TUX is Tux Football's sound folder (tuxfootball:
usr/share/games/tuxfootball/sound). Needs numpy and ffmpeg. Writes
public/campus/crowd/*.mp3; who made what, and the licence it's under, is in
README.txt beside them.
"""

import pathlib
import subprocess
import sys

import numpy as np

SR = 44100
OUT = pathlib.Path(__file__).resolve().parents[2] / 'public/campus/crowd'
rng = np.random.default_rng(7)


def load(path, rate=1.0, low=110, high=8500):
    """Mono, its rumble and hiss taken off, played at `rate`"""
    # (brought to one rate first, whatever it was recorded at, or `rate` isn't the rate)
    f = f'aresample={SR},highpass=f={low}:poles=2,lowpass=f={high},asetrate={int(SR * rate)},aresample={SR}'
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-ac', '1', '-ar', str(SR), '-af', f, '-f', 'f32le', '-'], check=True, capture_output=True).stdout
    x = np.frombuffer(raw, np.float32).astype(np.float64)
    had = float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', str(path)], check=True, capture_output=True, text=True).stdout)
    assert abs(len(x) / SR - had / rate) < 0.1, f'{path}: {len(x) / SR:.2f} s, not {had / rate:.2f}'
    return x - x.mean()


def level(x, rms):
    return x * (10 ** (rms / 20) / (np.sqrt(np.mean(x**2)) + 1e-9))


def fade(x, a, b):
    y = x.copy()
    n, m = int(a * SR), int(b * SR)
    shape = (-1, 1) if x.ndim > 1 else (-1,)
    y[:n] *= (np.sin(np.linspace(0, np.pi / 2, n)) ** 2).reshape(shape)
    y[len(y) - m :] *= (np.cos(np.linspace(0, np.pi / 2, m)) ** 2).reshape(shape)
    return y


def lasting(x, n, join=0.45):
    """x over and over, each run into the next, for n samples from somewhere in it"""
    j = int(join * SR)
    ramp = np.linspace(0, np.pi / 2, j)
    out = np.zeros(n + 2 * len(x))
    at = 0
    while at < n + len(x):
        p = x.copy()
        p[:j] *= np.sin(ramp)
        p[-j:] *= np.cos(ramp)
        out[at : at + len(p)] += p
        at += len(x) - j
    start = rng.integers(j, len(x))
    return out[start : start + n]


def seamless(x, join=1.2):
    """Its end run into its beginning: goes round and round"""
    j = int(join * SR)
    ramp = np.linspace(0, np.pi / 2, j)[:, None]
    body = x[:-j].copy()
    body[:j] = body[:j] * np.sin(ramp) + x[-j:] * np.cos(ramp)
    return body


def ground(x, much=0.2):
    """The far side of the ground: short, dull and different in each ear"""
    n = int(0.55 * SR)
    t = np.arange(n) / SR
    out = x.copy()
    for ch in range(2):
        tail = rng.standard_normal(n) * np.exp(-t / 0.13)
        tail = np.convolve(tail, np.ones(14) / 14, 'same')
        tail[: int(0.018 * SR)] = 0
        tail /= np.sqrt(np.sum(tail**2))
        size = 1 << int(np.ceil(np.log2(len(x) + n)))
        wet = np.fft.irfft(np.fft.rfft(x[:, ch], size) * np.fft.rfft(tail, size), size)[: len(x)]
        out[:, ch] += much * wet
    return out


def pan(x, p):
    """-1 left … 1 right"""
    a = (p + 1) * np.pi / 4
    return np.stack([x * np.cos(a), x * np.sin(a)], 1)


def layers(n, parts):
    """[(samples, start in seconds, pan, gain)] laid over each other"""
    out = np.zeros((n, 2))
    for x, at, p, g in parts:
        i = int(at * SR)
        m = min(len(x), n - i)
        if m > 0:
            out[i : i + m] += pan(x[:m], p) * g
    return out


def write(name, x, rms, rate='80k', peak=0.89):
    x = level(x, rms)
    # (the odd clap or shout held down, not the whole thing turned down for it)
    x = np.tanh(x / peak) * peak
    raw = (np.clip(x, -1, 1) * 32767).astype('<i2').tobytes()
    OUT.mkdir(parents=True, exist_ok=True)
    f = OUT / f'{name}.mp3'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(SR), '-ac', '2', '-i', '-', '-ar', '32000', '-b:a', rate, str(f)], input=raw, check=True)
    print(f'{name}: {len(x) / SR:.2f} s, {f.stat().st_size // 1024} KB, peak {np.abs(x).max():.2f}')


def main(etw, tux):
    etw, tux = pathlib.Path(etw), pathlib.Path(tux)
    fondo = lambda r: load(etw / 'snd/fondo.wav', r, low=170)

    # the ground, full, with nothing much going on: goes round for ever (the
    # half second past the end is the beginning again: see LOOP in crowdNoise.ts)
    n = int(17.2 * SR)
    bed = layers(n, [(level(lasting(fondo(r), n), -20), 0, p, 1) for r, p in [(1, -0.8), (0.93, 0.75), (1.07, 0.1), (0.88, -0.35), (1.13, 0.45), (0.97, 0.95)]])
    # (that one's mostly hiss up top, being as old as it is: taken down; and the
    # voices of one that's happy enough, the steady middle of a cheer over and
    # over, to give it people)
    size = 1 << int(np.ceil(np.log2(n)))
    f = np.fft.rfftfreq(size, 1 / SR)
    dull = 1 / np.sqrt(1 + (f / 1500) ** 2)
    bed = np.stack([np.fft.irfft(np.fft.rfft(bed[:, c], size) * dull, size)[:n] for c in range(2)], 1)
    for r, p, g in [(1.0, -0.7, 0.75), (0.93, 0.6, 0.75), (1.06, 0.05, 0.6), (0.87, 0.95, 0.6)]:
        c = load(tux / 'crowdcheer.wav', r, high=5000)
        c = c[int(1.3 * SR) : int(4.6 * SR)]
        env = np.sqrt(np.convolve(c**2, np.ones(SR // 2) / (SR // 2), 'same')) + 1e-6
        bed += layers(n, [(level(lasting(c / env, n, 0.7), -21), 0, p, g)])
    bed = seamless(ground(bed, 0.12))
    write('bed', np.concatenate([bed, bed[: int(0.5 * SR)]]), -21, '72k')

    # what they're drumming and chanting
    for name, src in [('chant1', 'crowd05'), ('chant2', 'crowd01'), ('chant3', 'crowd14')]:
        a = load(etw / f'crowd/{src}.wav', 1.0, low=60)
        b = load(etw / f'crowd/{src}.wav', 1.0, low=300)
        m = len(a) + int(0.5 * SR)
        x = layers(m, [(a, 0, -0.15, 1), (b, 0.013, 0.8, 0.5), (b, 0.021, -0.85, 0.5)])
        write(name, fade(ground(x, 0.25), 0.05, 0.5), -19, '64k')

    # it's in
    m = int(6.6 * SR)
    cheer = [(level(load(tux / 'crowdcheer.wav', r), -16), at, p, 1) for r, at, p in [(1, 0, -0.55), (0.93, 0.05, 0.6), (1.08, 0.11, 0.05), (0.88, 0.02, 0.9)]]
    goal = [(level(load(etw / 'snd/crowd.wav', r), -15), at, p, 1) for r, at, p in [(1, 0.02, 0.3), (0.9, 0.12, -0.8), (0.8, 0.4, 0.75), (0.86, 1.2, -0.2)]]
    write('roar', fade(ground(layers(m, cheer + goal), 0.22), 0.02, 2.2), -14, '80k')

    # and it isn't
    m = int(2.6 * SR)
    ooh = [(level(load(tux / 'crowdooh.wav', r), -16), at, p, 1) for r, at, p in [(1, 0, -0.5), (0.9, 0.04, 0.55), (1.07, 0.09, 0.0), (0.83, 0.07, -0.9), (0.95, 0.13, 0.9)]]
    boou = [(level(load(etw / 'snd/boou.wav', r), -24), 0.25, p, 1) for r, p in [(1, -0.4), (0.92, 0.5)]]
    write('ooh', fade(ground(layers(m, ooh + boou), 0.3), 0.01, 1.2), -16, '72k')

    # someone of theirs putting the ball down
    m = int(7.4 * SR)
    jeer = [(level(load(tux / 'crowdboo.wav', r), -18), at, p, 1) for r, at, p in [(1, 0, -0.5), (0.94, 0.3, 0.6)]]
    jeer += [(level(load(etw / 'snd/boou.wav', r), -21), at, p, 1) for r, at, p in [(1, 0.1, 0.2), (0.93, 2.6, -0.7)]]
    write('jeer', fade(ground(layers(m, jeer), 0.2), 0.25, 1.5), -18, '64k')


main(*sys.argv[1:3])
