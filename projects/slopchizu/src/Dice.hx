/** 同じ番号からは、いつも同じ目が出るサイコロ **/
class Dice {
	var state:Int;

	public function new(seed:Int)
		state = seed == 0 ? 2687 : seed;

	public function next():Float {
		state ^= state << 13;
		state ^= state >>> 17;
		state ^= state << 5;
		return (state & 0x3fffffff) / 0x40000000;
	}

	public inline function below(n:Int):Int
		return Std.int(next() * n);

	public inline function pick<T>(list:Array<T>):T
		return list[below(list.length)];

	public function shuffle<T>(list:Array<T>):Array<T> {
		var k = list.length;
		while (--k > 0) {
			final j = below(k + 1), one = list[k];
			list[k] = list[j];
			list[j] = one;
		}
		return list;
	}
}
