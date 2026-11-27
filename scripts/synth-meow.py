#!/usr/bin/env python3
# 合成 meow 提示音（零版权兜底方案，见 docs/02-技术方案.md）
# 用法: python3 scripts/synth-meow.py → 生成 assets/sounds/meow.wav
# 音色设计: FM 滑音 700→900→650Hz + 25Hz 颤音 + 快起音缓释包络 + 简单带通（1.2kHz 附近共振峰感）
import math
import os
import struct
import wave

SR = 44100
DUR = 0.6


def freq(t):
    if t < 0.35:
        return 700 + (900 - 700) * (t / 0.35)
    return 900 + (650 - 900) * ((t - 0.35) / 0.65)


samples = []
phase = 0.0
n = int(SR * DUR)
for i in range(n):
    t = i / n
    f = freq(t) * (1 + 0.015 * math.sin(2 * math.pi * 25 * i / SR))
    phase += 2 * math.pi * f / SR
    env = min(1.0, t / 0.08) * math.exp(-2.2 * t)  # 快起音、缓释
    samples.append(math.sin(phase) * env)

# 简单带通：一阶高通（差分）+ 短窗滑动平均，突出共振峰感
out = []
prev = 0.0
window = []
for s in samples:
    hp = s - prev
    prev = s
    window.append(hp)
    if len(window) > 8:
        window.pop(0)
    lp = sum(window) / len(window)
    out.append(hp * 0.6 + lp * 0.4)

peak = max(abs(x) for x in out) or 1.0
out = [x / peak * 0.85 for x in out]

os.makedirs('assets/sounds', exist_ok=True)
with wave.open('assets/sounds/meow.wav', 'w') as w:
    w.setnchannels(1)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes(b''.join(struct.pack('<h', int(x * 32767)) for x in out))
print('✅ 已生成 assets/sounds/meow.wav')
