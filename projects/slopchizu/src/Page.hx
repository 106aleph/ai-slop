import js.Browser.document;
import js.Browser.window;
import js.html.ButtonElement;
import js.html.CanvasElement;
import js.html.Element;
import js.html.PointerEvent;

/** 画面 **/
class Page {
	static var land:Land;
	static var sheet:Sheet;
	static var tool = "盛る";
	/** なぞっている場所。断面では、線の始まりも **/
	static var hand:Null<Array<Float>>;
	static var start:Null<Array<Float>>;
	static var cut:Null<Array<Array<Float>>>;
	static var cursor:Null<Array<Float>>;
	static var dirty = false;
	static var lost:Array<String> = [];

	static inline function id(name:String):Element
		return document.getElementById(name);

	static function tell(text:String)
		id("news").textContent = text;

	static function open(seed:Int) {
		land = new Land(seed);
		cut = null;
		cursor = null;
		sheet.print(land);
		profile();
		over();
		tell("");
	}

	/** 地図の上に重ねるもの。指の場所と、断面の線 **/
	static function over() {
		final top:CanvasElement = cast id("over"), pen = top.getContext2d(), zoom = top.width / (Land.WIDE - 1 + Sheet.MARGIN * 2 / Sheet.Z);
		inline function at(v:Float)
			return (v + Sheet.MARGIN / Sheet.Z) * zoom;
		pen.clearRect(0, 0, top.width, top.height);
		if (cut != null) {
			pen.strokeStyle = "#d9363e";
			pen.lineWidth = 5;
			pen.beginPath();
			pen.moveTo(at(cut[0][0]), at(cut[0][1]));
			pen.lineTo(at(cut[1][0]), at(cut[1][1]));
			pen.stroke();
			for (k in 0...2) {
				pen.fillStyle = "#d9363e";
				pen.beginPath();
				pen.arc(at(cut[k][0]), at(cut[k][1]), 15, 0, 7);
				pen.fill();
				pen.fillStyle = "#fff";
				pen.font = "700 20px sans-serif";
				pen.textAlign = "center";
				pen.textBaseline = "middle";
				pen.fillText(k == 0 ? "ア" : "イ", at(cut[k][0]), at(cut[k][1]) + 1);
			}
		}
		final ring = hand != null && tool != "断面" ? hand : cursor;
		if (ring != null) {
			pen.strokeStyle = "#1f5fd1";
			pen.lineWidth = 4;
			pen.beginPath();
			pen.arc(at(ring[0]), at(ring[1]), 6 * zoom, 0, 7);
			pen.stroke();
		}
	}

	/** 線で切った、横から見た形 **/
	static function profile() {
		final box = id("profile");
		box.hidden = cut == null;
		if (cut == null) return;
		final a = cut[0], b = cut[1], long = Math.sqrt(Math.pow(b[0] - a[0], 2) + Math.pow(b[1] - a[1], 2)) * Land.CELL, many = 160;
		final tall = [for (k in 0...many + 1) {
			final x = a[0] + (b[0] - a[0]) * k / many, y = a[1] + (b[1] - a[1]) * k / many, i = Std.int(Math.min(Land.WIDE - 2, x)), j = Std.int(Math.min(Land.TALL - 2, y)), s = x - i, t = y - j, at = j * Land.WIDE + i;
			(land.height[at] * (1 - s) + land.height[at + 1] * s) * (1 - t) + (land.height[at + Land.WIDE] * (1 - s) + land.height[at + Land.WIDE + 1] * s) * t;
		}];
		var top = 200.0;
		for (one in tall) top = Math.max(top, one);
		top = Math.ceil(top / 100) * 100;
		final line = [for (k in 0...many + 1) '${Math.round(40 + k * 720 / many)} ${Math.round(150 - Math.max(-20, tall[k]) * 120 / top)}'].join("L");
		box.innerHTML = '<svg viewBox="0 0 800 190" role="img" aria-label="断面。いちばん高いところは ${Math.round(Lambda.fold(tall, Math.max, -99.0))} メートル"><path d="M40 150H760V178H40z" fill="#a9d3e6"/><path d="M${line}L760 178L40 178z" fill="#d9b98a" stroke="#26221c" stroke-width="2.5"/><path d="M40 30H760M40 150H760" stroke="#26221c" stroke-dasharray="4 6" fill="none"/><g font-size="17" font-weight="700" fill="#26221c"><text x="40" y="22">${top} m</text><text x="14" y="172">ア</text><text x="768" y="172">イ</text><text x="760" y="22" text-anchor="end">${Math.round(long / 100) / 10} km</text></g></svg>';
	}

	static function dig(x:Float, y:Float, tall:Float) {
		lost = lost.concat(land.dig(x, y, 5, tall));
		dirty = true;
	}

	/** 手をはなしたら、道を引き直す **/
	static function done() {
		land.build();
		sheet.print(land);
		profile();
		tell(lost.length > 0 ? '${lost.join("と")}が、水にしずみました。' : land.towns.length == 0 ? "もう、だれもいません。" : "");
		lost = [];
	}

	static function choose(box:Element, names:Array<String>, now:String, tap:String->Void) {
		for (name in names) {
			final one:ButtonElement = document.createButtonElement();
			one.type = "button";
			one.textContent = name;
			one.setAttribute("aria-pressed", '${name == now}');
			one.onclick = () -> {
				for (other in box.children) other.setAttribute("aria-pressed", '${other == one}');
				tap(name);
			};
			box.appendChild(one);
		}
	}

	static function main() {
		if (window.innerWidth < 600) {
			Land.WIDE = 68;
			Land.TALL = 80;
		}
		sheet = new Sheet(cast id("map"));
		final top:CanvasElement = cast id("over"), map:CanvasElement = cast id("map");
		top.width = map.width;
		top.height = map.height;
		choose(id("tools"), ["盛る", "けずる", "断面"], tool, name -> tool = name);
		open(2687);
		final where = (event:PointerEvent) -> {
			final box = top.getBoundingClientRect(), zoom = map.width / box.width / Sheet.Z, edge = Sheet.MARGIN / Sheet.Z;
			return [Math.max(0, Math.min(Land.WIDE - 1, (event.clientX - box.left) * zoom - edge)), Math.max(0, Math.min(Land.TALL - 1, (event.clientY - box.top) * zoom - edge))];
		};
		top.onpointerdown = (event:PointerEvent) -> {
			top.setPointerCapture(event.pointerId);
			cursor = null;
			hand = start = where(event);
			over();
		};
		top.onpointermove = (event:PointerEvent) -> {
			if (hand == null) return;
			hand = where(event);
			if (tool == "断面") {
				cut = [start, hand];
				profile();
			}
			over();
		};
		top.onpointerup = top.onpointercancel = (_) -> {
			if (hand == null) return;
			hand = null;
			if (tool != "断面") done();
			over();
		};
		top.onkeydown = (event:js.html.KeyboardEvent) -> {
			final side = ["ArrowUp", "ArrowRight", "ArrowDown", "ArrowLeft"].indexOf(event.key);
			if (side < 0 && event.key != " " && event.key != "Enter") return;
			event.preventDefault();
			if (cursor == null) cursor = [Land.WIDE / 2, Land.TALL / 2]; else if (side >= 0) cursor = [Math.max(0, Math.min(Land.WIDE - 1, cursor[0] + [0, 3, 0, -3][side])), Math.max(0, Math.min(Land.TALL - 1, cursor[1] + [-3, 0, 3, 0][side]))]; else if (tool == "断面") {
				cut = [start == null ? cursor : start, cursor];
				start = cursor;
				profile();
			} else {
				dig(cursor[0], cursor[1], tool == "盛る" ? 90 : -90);
				done();
			}
			over();
		};
		top.onblur = () -> {
			cursor = null;
			over();
		};
		id("new").onclick = () -> open(1 + Std.random(999999));
		id("back").onclick = () -> open(land.seed);
		id("save").onclick = () -> {
			final link = document.createAnchorElement();
			link.href = map.toDataURL("image/png");
			link.download = Sheet.title(land) + "の地図.png";
			link.click();
		};
		// 押しているあいだ、土が動き続ける
		function tick(_:Float) {
			window.requestAnimationFrame(tick);
			if (hand != null && tool != "断面") dig(hand[0], hand[1], tool == "盛る" ? 14 : -14);
			if (!dirty) return;
			dirty = false;
			sheet.print(land);
		}
		window.requestAnimationFrame(tick);
	}
}
