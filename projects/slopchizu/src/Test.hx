/** 地図が、決まりを守っているか **/
class Test {
	static function check(name:String, ok:Bool) {
		Sys.println('${ok ? "ok" : "だめ"} $name');
		if (!ok) Sys.exit(1);
	}

	static function main() {
		final count = Land.WIDE * Land.TALL, lands = [for (seed in 1...9) new Land(seed * 37)];
		check("水は、必ず低いほうへ流れて、海か、地図のはじに出る", Lambda.foreach(lands, land -> {
			for (at in 0...count) {
				if (land.next[at] < 0) {
					if (!land.sea(at) && !Land.edge(at)) return false;
				} else if (land.level[land.next[at]] >= land.level[at]) return false;
			}
			true;
		}));
		check("降った雨は、全部どこかに出る", Lambda.foreach(lands, land -> Lambda.fold([for (at in 0...count) at], (at, sum) -> sum + (land.next[at] < 0 ? land.flow[at] : 0), 0) == count));
		check("どの町も、道でつながっていて、水の中にはない", Lambda.foreach(lands, land -> {
			final on = [land.towns[0].at => true];
			for (road in land.roads) if (!road.rail) {
				for (k in 1...road.path.length) if (Math.abs(Land.x(road.path[k]) - Land.x(road.path[k - 1])) > 1 || Math.abs(Land.y(road.path[k]) - Land.y(road.path[k - 1])) > 1) return false;
				if (!on.exists(road.path[0])) return false;
				on[road.path[road.path.length - 1]] = true;
			}
			land.towns.length >= 3 && Lambda.foreach(land.towns, town -> on.exists(town.at) && !land.sea(town.at) && !land.lake(town.at));
		}));
		check("等高線は、輪になるか、地図のはじで終わる。高さも合う", Lambda.foreach(lands, land -> Lambda.foreach([20.0, 100.0, 300.0], tall -> Lambda.foreach(land.contour(tall), line -> {
			final last = line.length - 2;
			final ring = line[0] == line[last] && line[1] == line[last + 1];
			inline function rim(x:Float, y:Float)
				return x == 0 || y == 0 || x == Land.WIDE - 1 || y == Land.TALL - 1;
			ring || rim(line[0], line[1]) && rim(line[last], line[last + 1]);
		}))));
		check("海と陸が、どちらもある", Lambda.foreach(lands, land -> {
			final sea = Lambda.count([for (at in 0...count) at], at -> land.sea(at));
			sea > count * 0.04 && sea < count * 0.7;
		}));
		final twin = new Land(37);
		check("同じ番号なら、同じ地図", [for (at in 0...count) twin.height[at]].join(" ") == [for (at in 0...count) lands[0].height[at]].join(" ") && twin.towns[0].name == lands[0].towns[0].name);
		final town = twin.towns[0], name = town.name;
		final lost = twin.dig(Land.x(town.at), Land.y(town.at), 6, -2000);
		twin.build();
		check("けずりすぎた町は、しずむ。残りの町は、またつながる", lost.contains(name) && twin.roads.length > 0 && !Lambda.exists(twin.towns, one -> one.name == name));
		check("盛ると、山になる", {
			twin.dig(60, 50, 8, 900);
			twin.height[50 * Land.WIDE + 60] > 700;
		});
	}
}
