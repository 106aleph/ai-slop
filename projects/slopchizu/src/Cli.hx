/** 端末に地図を出す。使い方: haxe -cp src --run Cli [番号] **/
class Cli {
	static function main() {
		final land = new Land(Sys.args().length > 0 ? Std.parseInt(Sys.args()[0]) ?? 2687 : 2687), road = new Map<Int, Bool>();
		for (one in land.roads) for (at in one.path) road[at] = true;
		for (j in 0...Std.int(Land.TALL / 3)) {
			final line = new StringBuf();
			for (i in 0...Std.int(Land.WIDE / 2)) {
				final cells = [for (b in 0...3) for (a in 0...2) (j * 3 + b) * Land.WIDE + i * 2 + a], at = cells[2];
				line.add(if (Lambda.exists(land.towns, town -> cells.contains(town.at))) "@" else if (land.sea(at)) "~" else if (Lambda.exists(cells, one -> road.exists(one))) "#" else if (Lambda.exists(cells, one -> land.flow[one] > 200)) "," else ".:-=+*%"
					.charAt(Std.int(Math.min(6, land.height[at] / 90))));
			}
			Sys.println(line.toString());
		}
		for (town in land.towns) Sys.println('${town.name}　${town.people} 人');
	}
}
