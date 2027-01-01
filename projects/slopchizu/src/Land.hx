import haxe.ds.Vector;

typedef Town = {name:String, at:Int, people:Int};
typedef Road = {path:Array<Int>, rail:Bool};

/** 土地。高さを決めると、水の流れと、町と、道が決まる **/
class Land {
	/** 紙の大きさ。せまい画面では、はじめに小さくする **/
	public static var WIDE = 132;
	public static var TALL = 99;
	/** 1 マスは 100 m **/
	public static inline final CELL = 100;

	final COUNT = WIDE * TALL;
	final WAYS = [1, -1, WIDE, -WIDE, WIDE + 1, WIDE - 1, -WIDE + 1, -WIDE - 1];

	public final seed:Int;
	public final height = new Vector<Float>(WIDE * TALL);
	/** くぼみに水がたまったときの、水面の高さ **/
	public final level = new Vector<Float>(WIDE * TALL);
	/** 水が次に流れる先。海と、地図のはじでは -1 **/
	public final next = new Vector<Int>(WIDE * TALL);
	/** そこを通る水が、何マス分の雨か **/
	public final flow = new Vector<Int>(WIDE * TALL);

	public var towns:Array<Town> = [];
	public var roads:Array<Road> = [];
	public var peaks:Array<{name:String, at:Int}> = [];
	public var rivers:Array<{name:String, path:Array<Int>}> = [];

	final dice:Dice;
	final salt:Vector<Int>;

	public function new(seed:Int) {
		this.seed = seed;
		dice = new Dice(seed);
		salt = Vector.fromArrayCopy([for (_ in 0...8) dice.below(100000)]);
		shape();
		water();
		// 長い年月で、くぼみは土でうまる。深いところだけが湖に残る
		for (at in 0...COUNT) if (!sea(at)) height[at] += Math.min(40, level[at] - height[at]) * 0.97;
		water();
		settle();
		build();
	}

	public static inline function x(at:Int)
		return at % WIDE;

	public static inline function y(at:Int)
		return Std.int(at / WIDE);

	public static inline function edge(at:Int)
		return x(at) == 0 || y(at) == 0 || x(at) == WIDE - 1 || y(at) == TALL - 1;

	public inline function sea(at:Int)
		return height[at] <= 0;

	public inline function lake(at:Int)
		return height[at] > 0 && level[at] - height[at] > 4;

	static inline function far(a:Int, b:Int):Float {
		final dx = x(a) - x(b), dy = y(a) - y(b);
		return Math.sqrt(dx * dx + dy * dy);
	}

	/** 場所ごとに、いつも同じでたらめ。0 から 1 **/
	public static function noise(x:Int, y:Int, salt:Int):Float {
		var h = (x * 73856093) ^ (y * 19349663) ^ (salt * 83492791);
		h = (h ^ (h >>> 13)) & 0x7fffffff;
		h = ((h % 46337) * 46199 + salt) & 0x7fffffff;
		return ((h ^ (h >>> 11)) % 100003) / 100003;
	}

	static function smooth(x:Float, y:Float, salt:Int):Float {
		final i = Math.floor(x), j = Math.floor(y);
		var a = x - i, b = y - j;
		a = a * a * (3 - 2 * a);
		b = b * b * (3 - 2 * b);
		return (noise(i, j, salt) * (1 - a) + noise(i + 1, j, salt) * a) * (1 - b) + (noise(i, j + 1, salt) * (1 - a) + noise(i + 1, j + 1, salt) * a) * b;
	}

	/** 山と海を作る。大きいうねりに、尾根と、細かいでこぼこを重ねる **/
	function shape() {
		final coast = salt[0] % 628 / 100.0;
		for (at in 0...COUNT) {
			final u = x(at) / 132, v = y(at) / 132;
			var land = 0.0, size = 3.2, power = 1.0;
			for (k in 0...5) {
				final n = smooth(u * size + 9, v * size + 9, salt[2] + k);
				// 2 重めと 3 重めは、とがった尾根にする
				land += power * (k == 1 || k == 2 ? 1 - Math.abs(n * 2 - 1) * 1.5 : n) * (k == 0 ? 1.3 : 0.75);
				size *= 2.1;
				power *= 0.46;
			}
			// 海は、地図の片がわにある
			final side = (u - WIDE / 264) * Math.cos(coast) + (v - TALL / 264) * Math.sin(coast);
			height[at] = land - side * 1.3;
		}
		// 海の広さは、地図の 1 割から 3 割。いちばん高い山を 400 から 1100 m にする
		final sorted = height.toArray();
		sorted.sort((a, b) -> a > b ? 1 : a < b ? -1 : 0);
		final shore = sorted[Std.int(COUNT * (0.1 + salt[1] % 20 / 100.0))], top = sorted[COUNT - 1] - shore, tall = 400 + salt[4] % 700;
		for (at in 0...COUNT) {
			final up = (height[at] - shore) / top;
			height[at] = up > 0 ? Math.pow(up, 1.4) * tall : up * 300;
		}
	}

	/** くぼみをうめながら、海から山へさかのぼって、水の道を決める **/
	public function water() {
		final heap = new Heap(), seen = new Vector<Bool>(COUNT), order = [];
		for (at in 0...COUNT) {
			seen[at] = false;
			flow[at] = 1;
			next[at] = -1;
		}
		for (at in 0...COUNT)
			if (sea(at) || edge(at)) {
				seen[at] = true;
				level[at] = Math.max(0, height[at]);
				heap.push(level[at], at);
			}
		while (heap.size > 0) {
			final at = heap.pop();
			order.push(at);
			for (way in WAYS) {
				final to = at + way;
				if (to < 0 || to >= COUNT || Math.abs(x(to) - x(at)) > 1 || seen[to]) continue;
				seen[to] = true;
				level[to] = Math.max(height[to], level[at] + 0.01);
				next[to] = at;
				heap.push(level[to], to);
			}
		}
		var k = order.length;
		while (--k >= 0) if (next[order[k]] >= 0) flow[next[order[k]]] += flow[order[k]];
	}

	public function slope(at:Int):Float {
		if (edge(at)) return 99;
		return Math.max(Math.abs(height[at + 1] - height[at - 1]), Math.abs(height[at + WIDE] - height[at - WIDE])) / 2;
	}

	/** 平らで、水に近いところに、町ができる **/
	function settle() {
		final score = [for (at in 0...COUNT) {
			if (edge(at) || sea(at) || lake(at) || x(at) < 7 || y(at) < 7 || x(at) > WIDE - 8 || y(at) > TALL - 8) -1e9; else {
				var wet = 0.0;
				for (dy in -3...4) for (dx in -3...4) {
					final to = at + dy * WIDE + dx;
					if (flow[to] > 120) wet += 0.5;
					if (sea(to)) wet += 0.25;
				}
				Math.min(wet, 4) * 2 - slope(at) * 0.55 - height[at] / 60 + noise(x(at), y(at), salt[3]) * 3;
			}
		}];
		final names = dice.shuffle(Names.TOWNS.copy()), ends = Names.ENDS;
		for (k in 0...9) {
			var best = -1;
			for (at in 0...COUNT) if (score[at] > -14 && (best < 0 || score[at] > score[best]) && Lambda.foreach(towns, town -> far(town.at, at) > 17)) best = at;
			if (best < 0) break;
			final people = k == 0 ? 20000 + dice.below(70000) : 40 + dice.below(k < 4 ? 9000 : 900);
			towns.push({name: names[k] + (people > 15000 ? "市" : people > 2500 ? "町" : dice.pick(ends)), at: best, people: people});
		}
	}

	/** いちばん楽な道をさがす。坂はつらい。橋は高い **/
	function walk(from:Int, to:Int, rail:Bool, used:Vector<Bool>):Array<Int> {
		final cost = new Vector<Float>(COUNT), back = new Vector<Int>(COUNT), heap = new Heap();
		for (at in 0...COUNT) {
			cost[at] = 1e18;
			back[at] = -1;
		}
		cost[from] = 0;
		heap.push(0, from);
		final steep = rail ? 0.9 : 0.28;
		while (heap.size > 0) {
			final at = heap.pop();
			if (at == to) break;
			for (way in WAYS) {
				final on = at + way;
				if (on < 0 || on >= COUNT || edge(on)) continue;
				final long = way == 1 || way == -1 || way == WIDE || way == -WIDE ? 1.0 : 1.414, climb = Math.abs(height[on] - height[at]) / long;
				var hard = 1 + climb * steep + climb * climb * 0.02;
				if (sea(on)) hard += 30; else if (lake(on)) hard += 12; else if (flow[on] > 150) hard += 3;
				// 前にできた道があれば、そこを通る
				if (used[on] && !rail) hard *= 0.35;
				if (rail && used[on]) hard += 0.8;
				final now = cost[at] + hard * long;
				if (now < cost[on]) {
					cost[on] = now;
					back[on] = at;
					heap.push(now + far(on, to) * (rail ? 1 : 0.35), on);
				}
			}
		}
		final path = [to];
		while (path[0] != from && back[path[0]] >= 0) path.unshift(back[path[0]]);
		return path;
	}

	/** 道と線路と、名前。土地の形が変わったら、引き直す **/
	public function build() {
		final used = new Vector<Bool>(COUNT);
		for (at in 0...COUNT) used[at] = false;
		roads = [];
		final joined = towns.slice(0, 1), rest = towns.slice(1);
		function lay(a:Town, b:Town, rail:Bool) {
			final path = walk(a.at, b.at, rail, used);
			if (!rail) for (at in path) used[at] = true;
			roads.push({path: path, rail: rail});
		}
		// 近い町から順につなぐ
		while (rest.length > 0) {
			var a = joined[0], b = rest[0];
			for (one in joined) for (other in rest) if (far(one.at, other.at) < far(a.at, b.at)) {
				a = one;
				b = other;
			}
			lay(a, b, false);
			joined.push(b);
			rest.remove(b);
		}
		final big = towns.copy();
		big.sort((a, b) -> b.people - a.people);
		if (big.length > 1) lay(big[0], big[1], true);
		if (big.length > 3) lay(big[1], big[2], true);
		name();
	}

	function name() {
		final names = new Dice(seed + 1), tops = names.shuffle(Names.PEAKS.copy()), streams = names.shuffle(Names.RIVERS.copy());
		peaks = [];
		final high = [for (at in 0...COUNT) if (!edge(at) && height[at] > 90 && x(at) > 5 && x(at) < WIDE - 12 && y(at) > 5 && y(at) < TALL - 5 && Lambda.foreach(WAYS, way -> height[at + way] <= height[at])) at];
		high.sort((a, b) -> height[b] > height[a] ? 1 : -1);
		for (at in high) if (peaks.length < 7 && Lambda.foreach(peaks, one -> far(one.at, at) > 15)) peaks.push({name: tops[peaks.length], at: at});
		// 川は、河口から、水の多いほうへさかのぼる
		rivers = [];
		final mouths = [for (at in 0...COUNT) if (flow[at] > 320 && !sea(at) && (next[at] < 0 || sea(next[at]))) at];
		mouths.sort((a, b) -> flow[b] - flow[a]);
		for (mouth in mouths.slice(0, 4)) {
			final path = [mouth];
			while (true) {
				final at = path[path.length - 1];
				var best = -1;
				for (way in WAYS) {
					final up = at + way;
					if (up >= 0 && up < COUNT && next[up] == at && (best < 0 || flow[up] > flow[best])) best = up;
				}
				if (best < 0 || flow[best] < 60) break;
				path.push(best);
			}
			if (path.length > 14) rivers.push({name: streams[rivers.length], path: path});
		}
	}

	/** 土を盛る、けずる。しずんだ町の名前を返す **/
	public function dig(cx:Float, cy:Float, wide:Float, tall:Float):Array<String> {
		for (at in 0...COUNT) {
			final dx = x(at) - cx, dy = y(at) - cy, d = (dx * dx + dy * dy) / (wide * wide);
			if (d < 6) height[at] = Math.max(-60, Math.min(1400, height[at] + tall * Math.exp(-d)));
		}
		water();
		final lost = [for (town in towns) if (sea(town.at) || lake(town.at)) town];
		for (town in lost) towns.remove(town);
		return [for (town in lost) town.name];
	}

	/** 高さが tall の線。つながった点の列にする **/
	public function contour(tall:Float):Array<Array<Float>> {
		final ends = new Map<Int, Array<Int>>();
		// 横の辺は at * 2、たての辺は at * 2 + 1 と呼ぶ
		inline function cut(a:Int, b:Int)
			return (height[a] > tall) != (height[b] > tall);
		function tie(a:Int, b:Int) {
			for (pair in [[a, b], [b, a]]) {
				if (!ends.exists(pair[0])) ends[pair[0]] = [];
				ends[pair[0]].push(pair[1]);
			}
		}
		for (j in 0...TALL - 1) for (i in 0...WIDE - 1) {
			final at = j * WIDE + i, sides = [];
			if (cut(at, at + 1)) sides.push(at * 2);
			if (cut(at + 1, at + 1 + WIDE)) sides.push((at + 1) * 2 + 1);
			if (cut(at + WIDE, at + 1 + WIDE)) sides.push((at + WIDE) * 2);
			if (cut(at, at + WIDE)) sides.push(at * 2 + 1);
			if (sides.length == 2) tie(sides[0], sides[1]); else if (sides.length == 4) {
				final mid = (height[at] + height[at + 1] + height[at + WIDE] + height[at + WIDE + 1]) / 4 > tall;
				if (mid == (height[at] > tall)) {
					tie(sides[0], sides[1]);
					tie(sides[2], sides[3]);
				} else {
					tie(sides[3], sides[0]);
					tie(sides[1], sides[2]);
				}
			}
		}
		final lines = [], starts = [for (side => to in ends) if (to.length == 1) side].concat([for (side in ends.keys()) side]);
		for (start in starts) {
			if (!ends.exists(start) || ends[start].length == 0) continue;
			final line = [];
			var at = start;
			while (true) {
				final a = at >> 1, b = a + (at & 1 == 0 ? 1 : WIDE), t = (tall - height[a]) / (height[b] - height[a]);
				line.push(x(a) + (at & 1 == 0 ? t : 0));
				line.push(y(a) + (at & 1 == 0 ? 0 : t));
				final to = ends[at].pop();
				if (to == null) break;
				ends[to].remove(at);
				at = to;
			}
			if (line.length > 6) lines.push(line);
		}
		return lines;
	}
}

/** 小さいものから取り出せる山 **/
class Heap {
	public var size = 0;

	final keys:Array<Float> = [];
	final items:Array<Int> = [];

	public function new() {}

	public function push(key:Float, item:Int) {
		var at = size++;
		while (at > 0) {
			final up = (at - 1) >> 1;
			if (keys[up] <= key) break;
			keys[at] = keys[up];
			items[at] = items[up];
			at = up;
		}
		keys[at] = key;
		items[at] = item;
	}

	public function pop():Int {
		final top = items[0], key = keys[--size], item = items[size];
		var at = 0;
		while (true) {
			var down = at * 2 + 1;
			if (down >= size) break;
			if (down + 1 < size && keys[down + 1] < keys[down]) down++;
			if (keys[down] >= key) break;
			keys[at] = keys[down];
			items[at] = items[down];
			at = down;
		}
		keys[at] = key;
		items[at] = item;
		return top;
	}
}
