/// 乗り継ぎを探す。乗る回数を 1 回ずつ増やしながら、どの駅にいつ着けるかを広げていく（RAPTOR という方法）
library;

import 'network.dart';

/// 乗りかえに歩く分
const walk = 2;

/// 1 回の乗車
class Ride {
  Ride(this.way, this.trip, this.on, this.off);
  final Way way;
  final Trip trip;

  /// 何番目の駅で乗って、何番目で降りるか
  final int on, off;
  int get leave => trip.times[on] + way.line.late;
  int get arrive => trip.times[off] + way.line.late;
  int get from => way.stops[on];
  int get to => way.stops[off];
}

class Journey {
  Journey(this.rides);
  final List<Ride> rides;
  int get leave => rides.first.leave;
  int get arrive => rides.last.arrive;
  int get minutes => arrive - leave;

  /// 乗っている分で決まる。会社は 1 つなので、乗りかえても初乗りは 1 回
  int get fare {
    final riding = rides.fold(0, (sum, ride) => sum + ride.arrive - ride.leave);
    return 150 + (riding > 6 ? ((riding - 6) / 4).ceil() * 30 : 0);
  }
}

const _never = 1 << 30;

/// `start` 分に出て、いちばん早く着く行き方。乗る回数ごとに、早くなるものだけを返す
List<Journey> leaving(Network net, int from, int to, int start, {int most = 5}) {
  if (from == to) return [];
  final count = net.stations.length;
  // best: いままででいちばん早い時刻。reached: ちょうどその回数で着いた時刻
  final best = List.filled(count, _never);
  final how = <List<Ride?>>[];
  var reached = List.filled(count, _never);
  best[from] = reached[from] = start;
  var marked = {from};
  final found = <Journey>[];
  for (var round = 0; round < most && marked.isNotEmpty; round++) {
    // 前の回で早くなった駅を通る向きを、いちばん手前の駅から調べる
    final scan = <Way, int>{};
    for (final stop in marked) {
      for (final (way, at) in net.passing[stop]) {
        scan.update(way, (before) => at < before ? at : before, ifAbsent: () => at);
      }
    }
    final next = List.filled(count, _never);
    final came = List<Ride?>.filled(count, null);
    marked = {};
    for (final MapEntry(key: way, value: begin) in scan.entries) {
      Trip? trip;
      var on = 0;
      for (var i = begin; i < way.stops.length; i++) {
        final stop = way.stops[i];
        if (trip != null) {
          final time = trip.times[i] + way.line.late;
          if (time < best[stop] && time < best[to]) {
            best[stop] = next[stop] = time;
            came[stop] = Ride(way, trip, on, i);
            marked.add(stop);
          }
        }
        if (reached[stop] == _never) continue;
        final ready = reached[stop] + (round == 0 ? 0 : walk) - way.line.late;
        if (trip != null && trip.times[i] <= ready) continue;
        final earlier = _catch(way, i, ready);
        if (earlier != null && (trip == null || earlier.times[i] < trip.times[i])) {
          trip = earlier;
          on = i;
        }
      }
    }
    how.add(came);
    if (came[to] != null) {
      final rides = <Ride>[];
      var stop = to;
      for (var k = round; k >= 0; k--) {
        final ride = how[k][stop]!;
        rides.add(ride);
        stop = ride.from;
      }
      found.add(Journey(rides.reversed.toList()));
    }
    reached = next;
  }
  return found;
}

/// `ready` 分からあとで、いちばん早く来る列車
Trip? _catch(Way way, int stop, int ready) {
  var low = 0, high = way.trips.length;
  while (low < high) {
    final middle = (low + high) >> 1;
    if (way.trips[middle].times[stop] < ready) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low < way.trips.length ? way.trips[low] : null;
}

/// 出る時刻から探す。同じ時刻に着くなら、家をゆっくり出るほうを選ぶ
List<Journey> plan(Network net, int from, int to, int start) {
  final kept = <Journey>[];
  final seen = <String>{};
  for (var later = start, tries = 0; tries < 40 && kept.length < 4; tries++) {
    final found = leaving(net, from, to, later);
    if (found.isEmpty) break;
    for (final one in found) {
      // 出るのを遅らせても、乗る回数が同じで、着くのが遅くならないか
      var journey = one;
      for (var i = 0; i < 20; i++) {
        final next = leaving(net, from, to, journey.leave + 1).where((next) => next.rides.length <= one.rides.length && next.arrive <= one.arrive);
        if (next.isEmpty) break;
        journey = next.first;
      }
      if (seen.add('${journey.leave} ${journey.arrive} ${journey.rides.length}')) kept.add(journey);
    }
    later = found.map((one) => one.leave).reduce((a, b) => a < b ? a : b) + 1;
  }
  // 早く出て、遅く着いて、乗りかえも多いものは、いらない
  bool worse(Journey a, Journey b) => b.leave >= a.leave && b.arrive <= a.arrive && b.rides.length <= a.rides.length && (b.leave > a.leave || b.arrive < a.arrive || b.rides.length < a.rides.length);
  return kept.where((one) => !kept.any((other) => worse(one, other))).toList()..sort((a, b) => a.arrive != b.arrive ? a.arrive - b.arrive : a.rides.length - b.rides.length);
}

/// `end` 分までに着く行き方のうち、いちばん遅く出るもの。終電も、これで探す
Journey? arriving(Network net, int from, int to, int end) {
  // 早く出れば早く着くので、半分ずつに分けて探せる
  var low = 0, high = end;
  Journey? answer;
  while (low <= high) {
    final middle = (low + high) >> 1;
    final found = leaving(net, from, to, middle).where((one) => one.arrive <= end);
    if (found.isEmpty) {
      high = middle - 1;
    } else {
      answer = found.reduce((a, b) => b.leave > a.leave || (b.leave == a.leave && b.rides.length < a.rides.length) ? b : a);
      low = middle + 1;
    }
  }
  return answer;
}

/// 文にする。画面と端末で、同じものを使う
List<String> words(Network net, Journey journey) => [
  for (final (i, ride) in journey.rides.indexed) ...[
    '${tell(ride.leave)} ${net.stations[ride.from].name}',
    '  ${ride.way.line.name}、${ride.off - ride.on} 駅${ride.way.line.late > 0 ? '（${ride.way.line.late} 分遅れ）' : ''}',
    '${tell(ride.arrive)} ${net.stations[ride.to].name}${i < journey.rides.length - 1 ? ' で乗りかえ（${journey.rides[i + 1].leave - ride.arrive} 分待つ）' : ''}',
  ],
];
