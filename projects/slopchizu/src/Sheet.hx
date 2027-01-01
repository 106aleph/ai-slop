import js.html.CanvasElement;
import js.html.CanvasRenderingContext2D;

/** 地図を、紙に刷る **/
class Sheet {
	static inline final INK = "#26221c";
	static inline final BROWN = "#b07a48";
	static inline final BLUE = "#2f7fae";
	static inline final FONT = '"BIZ UDPGothic", "Hiragino Sans", "Noto Sans CJK JP", sans-serif';

	/** 1 マスの大きさ（絵の点） **/
	public static inline final Z = 11.0;
	public static inline final MARGIN = 46.0;

	final pen:CanvasRenderingContext2D;
	final canvas:CanvasElement;

	public function new(canvas:CanvasElement) {
		this.canvas = canvas;
		canvas.width = Std.int((Land.WIDE - 1) * Z + MARGIN * 2);
		canvas.height = Std.int((Land.TALL - 1) * Z + MARGIN * 2 + 24);
		pen = canvas.getContext2d();
	}

	static inline function px(x:Float)
		return MARGIN + x * Z;

	static inline function py(y:Float)
		return MARGIN + y * Z;

	static inline function spot(at:Int)
		return [Land.x(at) + 0.0, Land.y(at) + 0.0];

	/** 点の列を、角を丸めてつなぐ **/
	function curve(line:Array<Float>) {
		final last = line.length - 2, ring = line[0] == line[last] && line[1] == line[last + 1];
		if (ring) pen.moveTo(px((line[0] + line[2]) / 2), py((line[1] + line[3]) / 2)); else pen.moveTo(px(line[0]), py(line[1]));
		var k = 2;
		while (k < last) {
			pen.quadraticCurveTo(px(line[k]), py(line[k + 1]), px((line[k] + line[k + 2]) / 2), py((line[k + 1] + line[k + 3]) / 2));
			k += 2;
		}
		if (ring) pen.quadraticCurveTo(px(line[0]), py(line[1]), px((line[0] + line[2]) / 2), py((line[1] + line[3]) / 2)); else pen.lineTo(px(line[last]), py(line[last + 1]));
	}

	/** マスの道は、かくかくしているので、2 回ならす **/
	static function ease(path:Array<Int>):Array<Float> {
		var line = [for (at in path) for (v in spot(at)) v];
		for (_ in 0...2) {
			final soft = line.copy();
			for (k in 2...line.length - 2) soft[k] = (line[k - 2] + line[k] * 2 + line[k + 2]) / 4;
			line = soft;
		}
		return line;
	}

	function stroke(color:String, wide:Float, lines:Array<Array<Float>>, ?dash:Array<Float>) {
		pen.strokeStyle = color;
		pen.lineWidth = wide;
		pen.setLineDash(dash == null ? [] : dash);
		pen.beginPath();
		for (line in lines) curve(line);
		pen.stroke();
		pen.setLineDash([]);
	}

	/** せまい画面では、字だけ大きくする **/
	static inline function big()
		return Land.WIDE < 100 ? 1.3 : 1.0;

	function text(what:String, x:Float, y:Float, size:Float, color = INK, weight = 700) {
		size *= big();
		pen.font = '$weight ${size}px $FONT';
		pen.lineWidth = size * 0.28;
		pen.strokeStyle = "#fbf6e6";
		pen.strokeText(what, x, y);
		pen.fillStyle = color;
		pen.fillText(what, x, y);
	}

	/** 地面の使われ方。田、畑、広い葉の林、とがった葉の林、荒れ地 **/
	function plant(land:Land, taken:Array<Bool>) {
		pen.strokeStyle = "#4b6b45";
		pen.lineWidth = 1.5;
		pen.beginPath();
		for (j in 1...Std.int(Land.TALL / 3) - 1) for (i in 1...Std.int(Land.WIDE / 3) - 1) {
			final cx = i * 3 + (j % 2) * 1.5 + Land.noise(i, j, 5) - 0.5, cy = j * 3 + Land.noise(i, j, 6) - 0.5, at = Std.int(cy) * Land.WIDE + Std.int(cx);
			if (taken[at] || land.sea(at) || land.lake(at) || Land.noise(i, j, 7) < 0.25) continue;
			final x = px(cx), y = py(cy), tall = land.height[at], steep = land.slope(at), kind = Land.noise(Std.int(i / 4), Std.int(j / 4), land.seed);
			if (steep < 7 && tall < 70) {
				if (kind < 0.55) {
					pen.moveTo(x - 2.5, y - 5);
					pen.lineTo(x - 2.5, y + 4);
					pen.moveTo(x + 2.5, y - 5);
					pen.lineTo(x + 2.5, y + 4);
				} else {
					pen.moveTo(x - 5, y - 4);
					pen.lineTo(x, y + 4);
					pen.lineTo(x + 5, y - 4);
				}
			} else if (kind < 0.45 || tall > 420) {
				pen.moveTo(x - 4.5, y + 4);
				pen.lineTo(x, y - 6);
				pen.lineTo(x + 4.5, y + 4);
			} else if (kind < 0.85) {
				pen.moveTo(x + 4, y - 1);
				pen.arc(x, y - 1, 4, 0, 6.3);
				pen.moveTo(x - 1, y + 3);
				pen.lineTo(x + 5, y + 5);
			} else for (k in -1...2) {
				pen.moveTo(x + k * 3.5, y + 4);
				pen.lineTo(x + k * 3.5, y - (k == 0 ? 4 : 1));
			}
		}
		pen.stroke();
	}

	/** 町の家。道のそばほど多い **/
	function houses(land:Land, town:Land.Town, taken:Array<Bool>) {
		final size = Math.min(7.5, 1.6 + Math.pow(town.people, 0.33) * 0.15), cx = Land.x(town.at), cy = Land.y(town.at), many = Std.int(Math.min(230, 12 + Math.sqrt(town.people) * 0.9));
		pen.fillStyle = INK;
		for (k in 0...many) {
			final angle = Land.noise(k, town.at, 1) * 6.283, d = Math.pow(Land.noise(k, town.at, 2), 0.7) * size;
			final x = cx + Math.cos(angle) * d, y = cy + Math.sin(angle) * d, at = Math.round(y) * Land.WIDE + Math.round(x);
			if (x < 1 || y < 1 || x > Land.WIDE - 2 || y > Land.TALL - 2 || land.sea(at) || land.lake(at) || land.flow[at] > 150) continue;
			taken[at] = true;
			final w = 3 + Land.noise(k, town.at, 3) * 5;
			pen.save();
			pen.translate(px(x), py(y));
			pen.rotate(angle * 0.25);
			pen.fillRect(-w / 2, -2, w, 4);
			pen.restore();
		}
	}

	/** 建物の記号。文は学校、鳥居は神社、三本の湯気は温泉 **/
	function mark(kind:Int, x:Float, y:Float) {
		pen.strokeStyle = "#fbf6e6";
		pen.fillStyle = "#fbf6e6";
		pen.beginPath();
		pen.arc(x, y, 11, 0, 7);
		pen.fill();
		pen.strokeStyle = INK;
		pen.lineWidth = 2;
		pen.beginPath();
		switch kind {
			case 0:
				pen.moveTo(x, y - 8);
				pen.lineTo(x, y - 4);
				pen.moveTo(x - 8, y - 4);
				pen.lineTo(x + 8, y - 4);
				pen.moveTo(x + 5, y - 4);
				pen.quadraticCurveTo(x + 1, y + 5, x - 7, y + 8);
				pen.moveTo(x - 5, y - 4);
				pen.quadraticCurveTo(x - 1, y + 5, x + 7, y + 8);
			case 1:
				pen.moveTo(x - 9, y - 6);
				pen.lineTo(x + 9, y - 6);
				pen.moveTo(x - 7, y - 1);
				pen.lineTo(x + 7, y - 1);
				pen.moveTo(x - 5, y - 6);
				pen.lineTo(x - 5, y + 8);
				pen.moveTo(x + 5, y - 6);
				pen.lineTo(x + 5, y + 8);
			case 2:
				pen.ellipse(x, y + 4, 8, 4, 0, -0.6, 3.75);
				for (k in -1...2) {
					pen.moveTo(x + k * 4, y + 3);
					pen.quadraticCurveTo(x + k * 4 - 3, y - 1, x + k * 4, y - 4);
					pen.quadraticCurveTo(x + k * 4 + 2, y - 6, x + k * 4, y - 9);
				}
			default:
				pen.arc(x, y, 8, 0, 6.3);
				pen.moveTo(x + 3, y);
				pen.arc(x, y, 3, 0, 6.3);
		}
		pen.stroke();
	}

	public function print(land:Land) {
		pen.setTransform(1, 0, 0, 1, 0, 0);
		pen.lineJoin = "round";
		pen.lineCap = "butt";
		pen.textAlign = "center";
		pen.textBaseline = "middle";
		pen.fillStyle = "#fbf6e6";
		pen.fillRect(0, 0, canvas.width, canvas.height);
		final right = px(Land.WIDE - 1), bottom = py(Land.TALL - 1);
		pen.save();
		pen.beginPath();
		pen.rect(px(0), py(0), right - px(0), bottom - py(0));
		pen.clip();

		// 高さの色と、北西からの光。1 点ずつぬって、大きくのばす
		final small = js.Browser.document.createCanvasElement();
		small.width = Land.WIDE;
		small.height = Land.TALL;
		final ink = small.getContext2d(), image = ink.createImageData(Land.WIDE, Land.TALL);
		for (at in 0...Land.WIDE * Land.TALL) {
			final tall = land.height[at], wet = land.sea(at) || land.lake(at), light = Land.edge(at) ? 0 : Math.max(-26, Math.min(20, (tall * 2 - land.height[at - 1] - land.height[at - Land.WIDE]) * 0.55));
			final up = Math.min(1, tall / 700), deep = Math.max(-40, land.sea(at) ? tall : land.height[at] - land.level[at]) * 0.5;
			final color = wet ? [196 + deep, 224 + deep * 0.6, 236 + deep * 0.3] : [236 + up * 6 + light, 236 - up * 24 + light, 208 - up * 42 + light];
			for (k in 0...3) image.data[at * 4 + k] = Std.int(color[k]);
			image.data[at * 4 + 3] = 255;
		}
		ink.putImageData(image, 0, 0);
		pen.imageSmoothingEnabled = true;
		pen.drawImage(small, px(-0.5), py(-0.5), Land.WIDE * Z, Land.TALL * Z);

		var tall = 20;
		while (tall < 1400) {
			final lines = land.contour(tall);
			if (lines.length == 0 && tall > 1100) break;
			stroke(BROWN, tall % 100 == 0 ? 2 : 0.9, lines);
			tall += 20;
		}
		// 川は、水の多いところほど太い
		pen.lineCap = "round";
		pen.strokeStyle = BLUE;
		for (at in 0...Land.WIDE * Land.TALL) {
			final to = land.next[at];
			if (land.flow[at] < 70 || to < 0 || land.sea(at) || land.lake(at)) continue;
			pen.lineWidth = Math.min(8, 0.8 + Math.sqrt(land.flow[at]) * 0.09);
			pen.beginPath();
			final end = land.next[to] < 0 ? to : land.next[to];
			pen.moveTo(px((Land.x(at) + Land.x(to)) / 2), py((Land.y(at) + Land.y(to)) / 2));
			pen.quadraticCurveTo(px(Land.x(to)), py(Land.y(to)), px((Land.x(to) + Land.x(end)) / 2), py((Land.y(to) + Land.y(end)) / 2));
			pen.stroke();
		}
		pen.lineCap = "butt";
		stroke(BLUE, 2.4, land.contour(0));

		final taken = [for (_ in 0...Land.WIDE * Land.TALL) false];
		for (road in land.roads) for (at in road.path) for (way in [0, 1, -1, Land.WIDE, -Land.WIDE]) taken[at + way] = true;
		final roads = [for (road in land.roads) if (!road.rail && road.path.length > 2) ease(road.path)], rails = [for (road in land.roads) if (road.rail && road.path.length > 2) ease(road.path)];
		for (town in land.towns) houses(land, town, taken);
		for (peak in land.peaks) for (dy in -2...3) for (dx in -5...6) taken[peak.at + dy * Land.WIDE + dx] = true;
		plant(land, taken);
		stroke(INK, 7.5, roads);
		stroke("#f3c552", 4.5, roads);
		stroke(INK, 6, rails);
		stroke("#fff", 3.6, rails, [14, 14]);

		for (town in land.towns) {
			final x = px(Land.x(town.at)), y = py(Land.y(town.at));
			final marks = town.people > 15000 ? [3, 0, 1, 2] : town.people > 2500 ? [3, 0] : [town.people % 3];
			for (k in 0...marks.length) mark(marks[k], x + [0, 48, -46, 20][k] + (marks.length == 1 ? 24 : 0), y + [0, -24, 30, 46][k]);
			text(town.name, x, y - (town.people > 15000 ? 62 : 30) * big(), town.people > 15000 ? 38 : town.people > 2500 ? 27 : 21);
		}
		for (peak in land.peaks) {
			final x = px(Land.x(peak.at)), y = py(Land.y(peak.at));
			pen.beginPath();
			pen.moveTo(x, y - 9);
			pen.lineTo(x + 8, y + 6);
			pen.lineTo(x - 8, y + 6);
			pen.closePath();
			pen.fillStyle = "#fbf6e6";
			pen.fill();
			pen.strokeStyle = INK;
			pen.lineWidth = 2;
			pen.stroke();
			pen.fillStyle = INK;
			pen.fillRect(x - 1, y, 2, 2);
			text(peak.name, x, y - 24 * big(), 22);
			text('${Math.round(land.height[peak.at])}', x + 32 * big(), y + 2, 17);
		}
		// 川の名前は、流れにそって 1 字ずつ書く。町や山の名前と、ぶつからないところをさがす
		for (river in land.rivers) {
			final letters = river.name.split(""), line = ease(river.path), last = river.path.length - 1, step = 2.4 * big();
			for (part in [0.35, 0.5, 0.65, 0.2, 0.05, 0.8]) {
				final from = Std.int(last * part), to = Std.int(from + letters.length * step);
				if (to > last) continue;
				final falls = line[from * 2 + 1] < line[to * 2 + 1], on = [for (k in 0...letters.length) Std.int(from + (falls ? k : letters.length - 1 - k) * step) * 2];
				final near = (at:Int) -> Lambda.exists(on, k -> Math.abs(line[k] - Land.x(at)) < 7 * big() && Math.abs(line[k + 1] - Land.y(at)) < 5 * big());
				if (Lambda.exists(on, k -> line[k] > Land.WIDE - 4) || Lambda.exists(land.towns, town -> near(town.at)) || Lambda.exists(land.peaks, peak -> near(peak.at))) continue;
				for (k in 0...letters.length) text(letters[k], px(line[on[k]]) + 15, py(line[on[k] + 1]), 20, "#1d628c");
				break;
			}
		}
		final sea = [for (at in 0...Land.WIDE * Land.TALL) if (land.height[at] < -8) at];
		if (sea.length > 250) {
			// 町からも紙のはじからも遠い、海のまんなか
			var best = sea[0], most = -99.0;
			for (at in sea) {
				final x = Land.x(at), y = Land.y(at);
				var room = Math.min(20, Math.min(Math.min(x, Land.WIDE - x) - 8 * big(), Math.min(y, Land.TALL - y) - 1)) - land.height[at] / 20;
				for (town in land.towns) room = Math.min(room, Math.abs(x - Land.x(town.at)) * 0.5 + Math.abs(y - Land.y(town.at)) - 6);
				if (room > most) {
					most = room;
					best = at;
				}
			}
			text(Names.SEAS[land.seed % Names.SEAS.length], px(Land.x(best)), py(Land.y(best)), 34, "#1d628c");
		}
		pen.restore();

		pen.strokeStyle = INK;
		pen.lineWidth = 3;
		pen.strokeRect(px(0), py(0), right - px(0), bottom - py(0));
		pen.lineWidth = 1;
		pen.strokeRect(px(0) - 8, py(0) - 8, right - px(0) + 16, bottom - py(0) + 16);
		pen.textAlign = "left";
		text(title(land), px(0), 21, 25);
		pen.textAlign = "right";
		text("等高線は 20 m おき", right, 21, 20, INK, 400);
		// ものさし。1 マスは 100 m
		final step = 10 * Z, y = bottom + 32, many = Land.WIDE < 100 ? 2 : 4;
		pen.textAlign = "left";
		for (k in 0...many) {
			pen.fillStyle = k % 2 == 0 ? INK : "#fff";
			pen.fillRect(px(0) + k * step, y, step, 9);
			pen.lineWidth = 1.5;
			pen.strokeStyle = INK;
			pen.strokeRect(px(0) + k * step, y, step, 9);
		}
		text('$many km', px(0) + many * step + 12, y + 4, 20);
		pen.textAlign = "right";
		text("この土地は、ありません", right, y + 4, 20, INK, 400);
	}

	public static function title(land:Land):String
		return land.towns.length == 0 ? "だれもいない土地" : land.towns[0].name;
}
