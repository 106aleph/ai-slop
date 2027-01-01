import 'dart:io';

import '../lib/network.dart';
import '../lib/plan.dart';

void main(List<String> words_) {
  if (words_.length < 2) {
    print('使い方: sloptrain 手元 炎上 [8:30] [着|終電]\n「着」を付けると、その時刻までに着く行き方を探します。');
    exit(words_.isEmpty ? 0 : 2);
  }
  final Network net;
  try {
    net = Network.read(File(Platform.environment['SLOPTRAIN_LINES'] ?? 'lines.txt').readAsStringSync());
  } on Mistake catch (error) {
    stderr.writeln('lines.txt: $error');
    exit(1);
  }
  final ends = [for (final name in words_.take(2)) net.named(name)];
  for (final (i, end) in ends.indexed) {
    if (end != null) continue;
    stderr.writeln('「${words_[i]}」という駅は、ありません。あるのは: ${net.stations.map((one) => one.name).join('、')}');
    exit(1);
  }
  final now = DateTime.now();
  final time = (words_.length > 2 ? clock(words_[2]) : null) ?? now.hour * 60 + now.minute;
  final found = words_.contains('終電')
      ? [?arriving(net, ends[0]!.id, ends[1]!.id, 1800)]
      : words_.contains('着')
      ? [?arriving(net, ends[0]!.id, ends[1]!.id, time)]
      : plan(net, ends[0]!.id, ends[1]!.id, time);
  if (found.isEmpty) print(ends[0] == ends[1] ? 'もう着いています。' : 'もう電車がありません。そのまま寝てください。');
  for (final (i, one) in found.indexed) {
    print('--- ${i + 1}: ${tell(one.leave)} から ${tell(one.arrive)}、${one.minutes} 分、乗りかえ ${one.rides.length - 1} 回、${one.fare} 円');
    words(net, one).forEach(print);
  }
}
