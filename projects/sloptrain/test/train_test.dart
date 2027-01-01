// 乗り継ぎの答えを、しらみつぶしの探し方と比べる。pub の道具は使わない
import 'dart:io';
import 'dart:math';

import '../lib/network.dart';
import '../lib/plan.dart';

var failed = 0;
void check(String name, bool Function() body) {
  final ok = body();
  if (!ok) failed++;
  print('${ok ? 'ok' : 'だめ'} $name');
}

/// 列車 1 本の 1 駅ぶんを、発車の早い順に全部たどる。遅いが、まちがえようがない
int blunt(Network net, int from, int to, int start) {
  final hops = <(int, int, int, int, int)>[];
  var id = 0;
  for (final way in net.ways) {
    for (final trip in way.trips) {
      id++;
      for (var i = 0; i + 1 < way.stops.length; i++) {
        hops.add((trip.times[i] + way.line.late, trip.times[i + 1] + way.line.late, way.stops[i], way.stops[i + 1], id));
      }
    }
  }
  hops.sort((a, b) => a.$1 != b.$1 ? a.$1 - b.$1 : a.$2 - b.$2);
  final at = <int, int>{from: start - walk};
  final riding = <int>{};
  for (final (leave, arrive, a, b, trip) in hops) {
    if (!riding.contains(trip) && !(at.containsKey(a) && at[a]! + walk <= leave)) continue;
    riding.add(trip);
    if (arrive < (at[b] ?? 1 << 30)) at[b] = arrive;
  }
  return at[to] ?? -1;
}

void main() {
  final text = File('lines.txt').readAsStringSync();
  final net = Network.read(text);
  final dice = Random(2687);

  check('いちばん早く着く時刻が、しらみつぶしと同じ（300 通り。遅れも混ぜる）', () {
    for (var i = 0; i < 300; i++) {
      for (final line in net.lines) {
        line.late = dice.nextInt(4) == 0 ? dice.nextInt(25) : 0;
      }
      final from = dice.nextInt(net.stations.length), to = dice.nextInt(net.stations.length), start = 240 + dice.nextInt(1260);
      if (from == to) continue;
      final found = leaving(net, from, to, start, most: 8);
      final best = found.isEmpty ? -1 : found.last.arrive, want = blunt(net, from, to, start);
      if (best != want) {
        print('${net.stations[from].name} → ${net.stations[to].name} ${tell(start)}: $best と $want');
        return false;
      }
      // 乗りついだ列車が、本当につながっているか
      for (final one in found) {
        for (var k = 1; k < one.rides.length; k++) {
          if (one.rides[k].from != one.rides[k - 1].to || one.rides[k].leave < one.rides[k - 1].arrive + walk) return false;
        }
        if (one.rides.first.from != from || one.rides.last.to != to || one.leave < start) return false;
      }
    }
    for (final line in net.lines) {
      line.late = 0;
    }
    return true;
  });

  check('「着」で探した行き方より、1 分でも遅く出ると、間に合わない', () {
    for (var i = 0; i < 100; i++) {
      final from = dice.nextInt(net.stations.length), to = dice.nextInt(net.stations.length), end = 420 + dice.nextInt(1000);
      if (from == to) continue;
      final one = arriving(net, from, to, end);
      if (one == null) continue;
      if (one.arrive > end || leaving(net, from, to, one.leave + 1).any((next) => next.arrive <= end)) return false;
    }
    return true;
  });

  check('出てくる行き方に、ほかより全部で負けているものはない', () {
    for (var i = 0; i < 100; i++) {
      final from = dice.nextInt(net.stations.length), to = dice.nextInt(net.stations.length);
      final found = plan(net, from, to, 500 + dice.nextInt(600));
      if (from != to && found.isEmpty) return false;
      for (final a in found) {
        if (found.any((b) => b != a && b.leave >= a.leave && b.arrive <= a.arrive && b.rides.length <= a.rides.length)) return false;
      }
    }
    return true;
  });

  check('走っている列車は、いつも路線の上にいる', () {
    for (var now = 300.0; now < 1500; now += 7.3) {
      for (final (:way, :from, :to, :part) in net.running(now)) {
        if (part < 0 || part > 1 || !way.line.stops.contains(from) || !way.line.stops.contains(to)) return false;
      }
    }
    return net.running(180).isEmpty && net.running(720).length > 20;
  });

  check('まちがいは、行の番号で教える', () {
    for (final (text, line) in [('ほげ', 1), ('駅 a 1 1\n駅 a 2 2', 2), ('駅 a 1', 1), ('路線 本線 赤 5 5:00 6:00', 1), ('駅 a 1 1\n路線 x #000000 5 5:00 6:00\na 3 b', 3), ('路線 x #000000 0 5:00 6:00', 1), ('路線 x #000000 5 5:00 6:00', 1)]) {
      try {
        Network.read(text);
        return false;
      } on Mistake catch (error) {
        if (error.line != line) return false;
      }
    }
    return true;
  });
  exit(failed == 0 ? 0 : 1);
}
