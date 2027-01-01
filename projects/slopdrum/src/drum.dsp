// 太鼓とベースの音。録音は使わず、波と雑音だけで作る。
// ライブラリーは読み込まない。足し算と 1 つ前の値（'）から、全部ここで組み立てる
declare name "slopdrum";
declare license "MIT";

SR = min(192000.0, max(1.0, fconstant(int fSamplingFreq, <math.h>)));
PI = 3.141592653589793;

// ---- 部品 ----
saw(f) = (+(f / SR) : wrap) ~ _ with { wrap(x) = x - floor(x); };
osc(f) = sin(2.0 * PI * saw(f));
square(f) = 2.0 * (saw(f) < 0.5) - 1.0;
noise = (+(12345) ~ *(1103515245)) / 2147483647.0;
// 叩いた強さ。0 から上がった、その瞬間だけ出る
hit(g) = g * ((g > 0.0) & (g' <= 0.0));
// t 秒で、ほとんど聞こえなくなる
fall(t, h) = h : max ~ *(exp(-6.9 / (SR * max(0.002, t))));
// 急に立ち上がると、ぷつっと鳴る。少しだけなだらかにする
soft(t) = *(1.0 - p) : + ~ *(p) with { p = exp(-1.0 / (SR * t)); };
// 2 次のフィルター。低いほうを通す、高いほうを通す、まん中だけを通す
second(b0, b1, b2, a0, a1, a2, x) = b0 / a0 * x + b1 / a0 * x' + b2 / a0 * x'' : + ~ back with { back(y) = 0.0 - a1 / a0 * y - a2 / a0 * y'; };
low(f, q, x) = second((1.0 - c) / 2.0, 1.0 - c, (1.0 - c) / 2.0, 1.0 + k, 0.0 - 2.0 * c, 1.0 - k, x) with { w = 2.0 * PI * min(0.45 * SR, f) / SR; c = cos(w); k = sin(w) / (2.0 * q); };
high(f, q, x) = second((1.0 + c) / 2.0, 0.0 - 1.0 - c, (1.0 + c) / 2.0, 1.0 + k, 0.0 - 2.0 * c, 1.0 - k, x) with { w = 2.0 * PI * min(0.45 * SR, f) / SR; c = cos(w); k = sin(w) / (2.0 * q); };
mid(f, q, x) = second(k, 0.0, 0.0 - k, 1.0 + k, 0.0 - 2.0 * c, 1.0 - k, x) with { w = 2.0 * PI * min(0.45 * SR, f) / SR; c = cos(w); k = sin(w) / (2.0 * q); };
tanh(x) = 2.0 / (1.0 + exp(0.0 - 2.0 * x)) - 1.0;

// ---- つまみ ----
// 急に動かすと音が割れるので、つまみは少し遅れてついてくる
lag = soft(0.02);

// ---- 楽器 ----
kick = (osc(tune * (1.0 + 4.0 * fall(0.055, h) + 6.0 * fall(0.012, h))) * fall(long, h) * 1.5 + noise * fall(0.006, h) * 0.25) : tanh : *(1.1)
with { h = hit(nentry("kick", 0.0, 0.0, 1.0, 0.01)); tune = (hslider("kick_tune", 48.0, 30.0, 90.0, 0.001) : lag); long = (hslider("kick_long", 0.45, 0.1, 1.5, 0.001) : lag); };
snare = (osc(185.0 * tune) * fall(0.11, h) * 0.7 + osc(331.0 * tune) * fall(0.07, h) * 0.45 + (noise : high(1400.0, 0.7)) * fall(long, h) * 0.55) : tanh
with { h = hit(nentry("snare", 0.0, 0.0, 1.0, 0.01)); tune = (hslider("snare_tune", 1.0, 0.6, 1.8, 0.001) : lag); long = (hslider("snare_long", 0.2, 0.05, 0.6, 0.001) : lag); };
// 割り切れない高さの四角い波を 6 つ混ぜると、金物の音になる
metal = square(317.0 * t) + square(421.0 * t) + square(563.0 * t) + square(739.0 * t) + square(859.0 * t) + square(1213.0 * t) : *(0.16) with { t = 1.9; };
hat = (metal : high(7200.0, 0.9)) * (fall(0.06, h) + ring * 0.8) * 3.2
with {
  h = hit(nentry("hat", 0.0, 0.0, 1.0, 0.01)); o = hit(nentry("open", 0.0, 0.0, 1.0, 0.01));
  long = (hslider("open_long", 0.45, 0.1, 1.2, 0.001) : lag);
  // 閉じると、開いていた音は止まる
  ring = o : max ~ *(exp(-6.9 / (SR * long)) * (1.0 - (h > 0.0)));
};
// 何人かの手が、少しずつずれて当たる
clap = (noise : mid(1150.0, 1.1)) * (fall(0.018, h) + fall(0.018, h @ 480) + fall(0.018, h @ 1010) + fall(0.16, h @ 1420) * 0.7) * 2.2
with { h = hit(nentry("clap", 0.0, 0.0, 1.0, 0.01)); };
tom = osc(tune * (1.0 + 0.7 * fall(0.06, h))) * fall(0.32, h) * 0.9
with { h = hit(nentry("tom", 0.0, 0.0, 1.0, 0.01)); tune = (hslider("tom_tune", 120.0, 60.0, 300.0, 0.001) : lag); };
bell = (square(562.0) + square(845.0) : mid(900.0, 1.4)) * (fall(0.03, h) * 0.6 + fall(0.24, h) * 0.5) * 0.45
with { h = hit(nentry("bell", 0.0, 0.0, 1.0, 0.01)); };
bass = (2.0 * saw(f) - 1.0 + square(f * 0.5) * 0.5 : low(min(9000.0, cut * (1.0 + 5.0 * fall(0.22, h))), 3.2)) * (fall(0.5, h) : soft(0.003)) : *(0.9) : tanh : *(0.62)
with { h = hit(nentry("bass", 0.0, 0.0, 1.0, 0.01)); f = nentry("bass_note", 55.0, 20.0, 400.0, 0.01) : soft(0.008); cut = (hslider("bass_cut", 320.0, 80.0, 3000.0, 0.001) : lag); };

// ---- 部屋の響き ----
comb(n, g) = + ~ (@(n - 1) : low1 : *(g)) with { low1 = *(0.7) : + ~ *(0.3); };
room(a, b, c, d) = _ <: comb(a, 0.82), comb(b, 0.80), comb(c, 0.78), comb(d, 0.76) :> *(0.16);

wet = (hslider("room", 0.18, 0.0, 1.0, 0.001) : lag);
k = kick * (hslider("kick_volume", 0.8, 0.0, 1.0, 0.01) : lag);
s = snare * (hslider("snare_volume", 0.8, 0.0, 1.0, 0.01) : lag) * 1.25;
h = hat * (hslider("hat_volume", 0.8, 0.0, 1.0, 0.01) : lag) * 1.1;
c = clap * (hslider("clap_volume", 0.8, 0.0, 1.0, 0.01) : lag) * 1.2;
t = tom * (hslider("tom_volume", 0.8, 0.0, 1.0, 0.01) : lag);
b = bell * (hslider("bell_volume", 0.8, 0.0, 1.0, 0.01) : lag);
l = bass * (hslider("bass_volume", 0.8, 0.0, 1.0, 0.01) : lag);
send = s + c + h * 0.4 + t * 0.6 + b * 0.6 + k * 0.05;
master = *(hslider("master", 1.1, 0.0, 2.0, 0.01)) : tanh;
process = (k + l + s * 0.95 + c * 0.7 + h * 0.75 + t * 1.1 + b * 0.6 + wet * (send : room(1433, 1601, 1867, 2053)) : master),
          (k + l + s + c * 1.1 + h * 1.15 + t * 0.7 + b * 1.1 + wet * (send : room(1493, 1559, 1907, 1999)) : master);
