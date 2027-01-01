/// 駅と路線を読んで、1 日ぶんの時刻表を作る。時刻は、0 時からの分。24 時を過ぎても、そのまま数える
library;

class Mistake implements Exception {
  Mistake(this.line, this.why);
  final int line;
  final String why;
  @override
  String toString() => '$line 行目: $why';
}

class Station {
  Station(this.id, this.name, this.x, this.y);
  final int id;
  final String name;
  final double x, y;
}

/// 1 本の列車。何番目の駅に、いつ着いて、いつ出るか
class Trip {
  Trip(this.times);
  final List<int> times;
}

/// 片方の向き。同じ駅を、同じ順に通る列車の集まり
class Way {
  Way(this.id, this.line, this.stops, this.trips);
  final int id;
  final Line line;
  final List<int> stops;
  final List<Trip> trips;
}

class Line {
  Line(this.id, this.name, this.color, this.stops, this.minutes, {required this.every, required this.first, required this.last, required this.loop});
  final int id, every, first, last;
  final String name, color;
  final List<int> stops, minutes;
  final bool loop;

  /// いま、何分遅れているか
  int late = 0;
}

/// 「24:10」を、分にする
int? clock(String text) {
  final found = RegExp(r'^(\d{1,2}):([0-5]\d)$').firstMatch(text);
  return found == null ? null : int.parse(found[1]!) * 60 + int.parse(found[2]!);
}

String tell(int minutes) => '${minutes ~/ 60 % 24}:${(minutes % 60).toString().padLeft(2, '0')}';

class Network {
  final stations = <Station>[];
  final lines = <Line>[];
  final ways = <Way>[];

  /// 駅ごとに、そこを通る向きと、その向きで何番目か
  late final List<List<(Way, int)>> passing;
  final _names = <String, Station>{};

  Station? named(String name) => _names[name];

  static Network read(String text) {
    final net = Network();
    Line? Function(List<String>, int)? waiting;
    final rows = text.split('\n');
    for (var i = 0; i < rows.length; i++) {
      final words = rows[i].replaceFirst(RegExp(r'//.*'), '').trim().split(RegExp(r'\s+'));
      if (words.first.isEmpty) continue;
      if (waiting != null) {
        waiting(words, i + 1);
        waiting = null;
      } else if (words.first == '駅') {
        final [x, y] = words.length == 4 ? [for (final word in words.skip(2)) double.tryParse(word)] : [null, null];
        if (x == null || y == null) throw Mistake(i + 1, '「駅 名前 横 縦」と書いてください');
        if (net._names.containsKey(words[1])) throw Mistake(i + 1, '「${words[1]}」は、もうあります');
        final station = Station(net.stations.length, words[1], x, y);
        net.stations.add(station);
        net._names[station.name] = station;
      } else if (words.first == '路線') {
        final head = words;
        final every = words.length >= 6 ? int.tryParse(words[3]) : null;
        final first = words.length >= 6 ? clock(words[4]) : null, last = words.length >= 6 ? clock(words[5]) : null;
        if (every == null || every < 1 || first == null || last == null || last < first) throw Mistake(i + 1, '「路線 名前 色 間隔 始発 終電」と書いてください');
        if (!RegExp(r'^#[0-9a-f]{6}$').hasMatch(words[2])) throw Mistake(i + 1, '色は、「#d9363e」のように書いてください');
        waiting = (words, at) {
          if (words.length < 3 || words.length.isEven) throw Mistake(at, '駅と、次の駅までの分を、交互に書いてください');
          final stops = <int>[], minutes = <int>[];
          for (var k = 0; k < words.length; k++) {
            if (k.isEven) {
              final station = net._names[words[k]];
              if (station == null) throw Mistake(at, '「${words[k]}」という駅は、ありません');
              stops.add(station.id);
            } else {
              final value = int.tryParse(words[k]);
              if (value == null || value < 1) throw Mistake(at, '「${words[k]}」は、分の数にしてください');
              minutes.add(value);
            }
          }
          final loop = head.length > 6 && head[6] == '輪';
          if (loop && stops.first != stops.last) throw Mistake(at, '輪の終わりは、始まりと同じ駅にしてください');
          final line = Line(net.lines.length, head[1], head[2], stops, minutes, every: every, first: first, last: last, loop: loop);
          net.lines.add(line);
          return line;
        };
      } else {
        throw Mistake(i + 1, '「${words.first}」は、読めません');
      }
    }
    if (waiting != null) throw Mistake(rows.length, '路線の駅が、書いてありません');
    net._run();
    return net;
  }

  void _run() {
    for (final line in lines) {
      for (final back in [false, true]) {
        var stops = back ? line.stops.reversed.toList() : [...line.stops];
        var minutes = back ? line.minutes.reversed.toList() : [...line.minutes];
        // 輪は、2 周ぶんを 1 本と数える。始まりの駅をまたいで乗れるように
        if (line.loop) {
          stops = [...stops, ...stops.skip(1)];
          minutes = [...minutes, ...minutes];
        }
        // 輪は 1 周ごとに次の列車が来るので、2 本が重ならないよう、始まりだけ乗れる列車を並べる
        final trips = [
          for (var start = line.first + (back ? line.every ~/ 2 : 0); start <= line.last; start += line.every) Trip([start, for (var i = 0, sum = start; i < minutes.length; i++) sum += minutes[i]]),
        ];
        ways.add(Way(ways.length, line, stops, trips));
      }
    }
    passing = [for (final _ in stations) <(Way, int)>[]];
    for (final way in ways) {
      for (var i = 0; i < way.stops.length; i++) {
        passing[way.stops[i]].add((way, i));
      }
    }
  }

  /// いま走っている列車の場所。0 番目の駅から 1 番目の駅へ、どこまで来たか
  Iterable<({Way way, int from, int to, double part})> running(double now) sync* {
    for (final way in ways) {
      // 輪は 1 本が 2 周するので、見せるのは 1 周めだけにする
      final end = way.line.loop ? way.stops.length ~/ 2 : way.stops.length - 1;
      for (final trip in way.trips) {
        final t = now - way.line.late;
        if (t < trip.times.first || t > trip.times[end]) continue;
        for (var i = 0; i < end; i++) {
          if (t > trip.times[i + 1]) continue;
          // 駅では、少し止まる
          final part = ((t - trip.times[i]) / (trip.times[i + 1] - trip.times[i]) * 1.25 - 0.125).clamp(0.0, 1.0);
          yield (way: way, from: way.stops[i], to: way.stops[i + 1], part: part);
          break;
        }
      }
    }
  }
}
