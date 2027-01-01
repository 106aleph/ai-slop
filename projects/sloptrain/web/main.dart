// 画面から呼ぶところ。やりとりは JSON の文字でする
import 'dart:convert';
import 'dart:js_interop';

import '../lib/network.dart';
import '../lib/plan.dart';

@JS('slopTrain')
external set slopTrain(JSObject value);

extension type Doors._(JSObject _) implements JSObject {
  external factory Doors({JSFunction read, JSFunction plan, JSFunction arriving, JSFunction running, JSFunction delay});
}

late Network net;

Map<String, Object?> _journey(Journey one) => {
  'leave': one.leave, 'arrive': one.arrive, 'minutes': one.minutes, 'fare': one.fare,
  'rides': [
    for (final ride in one.rides)
      {'line': ride.way.line.id, 'leave': ride.leave, 'arrive': ride.arrive, 'late': ride.way.line.late, 'stops': ride.way.stops.sublist(ride.on, ride.off + 1), 'times': [for (final time in ride.trip.times.sublist(ride.on, ride.off + 1)) time + ride.way.line.late]},
  ],
};

void main() {
  slopTrain = Doors(
    read: ((String text) {
      try {
        net = Network.read(text);
      } on Mistake catch (error) {
        return jsonEncode({'why': '$error'}).toJS;
      }
      return jsonEncode({
        'stations': [for (final one in net.stations) {'name': one.name, 'x': one.x, 'y': one.y}],
        'lines': [for (final one in net.lines) {'name': one.name, 'color': one.color, 'stops': one.stops, 'every': one.every}],
      }).toJS;
    }).toJS,
    plan: ((int from, int to, int time) => jsonEncode([for (final one in plan(net, from, to, time)) _journey(one)]).toJS).toJS,
    arriving: ((int from, int to, int time) => jsonEncode([for (final one in [?arriving(net, from, to, time)]) _journey(one)]).toJS).toJS,
    // 毎コマ呼ぶので、数の並びで返す。路線、向き、前の駅、次の駅、どこまで来たか
    running: ((double now) => [for (final (:way, :from, :to, :part) in net.running(now)) ...[way.line.id.toDouble(), from.toDouble(), to.toDouble(), part]].map((one) => one.toJS).toList().toJS).toJS,
    delay: ((int line, int minutes) { net.lines[line].late = minutes; }).toJS,
  );
}
