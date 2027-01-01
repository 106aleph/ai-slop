//! 将棋の決まり。盤は 81 マス、左上（９一）が 0、右下（１九）が 80。先手は上へ進む。
const std = @import("std");

pub const PAWN = 1;
pub const LANCE = 2;
pub const KNIGHT = 3;
pub const SILVER = 4;
pub const GOLD = 5;
pub const BISHOP = 6;
pub const ROOK = 7;
pub const KING = 8;
/// 成った駒は、元の駒に 8 を足す（と = 9、馬 = 14、龍 = 15）
pub const PROMOTED = 8;

/// 行き先 | 元のマス << 7 | 成る << 14。打つときは、元のマスが 81 + 駒
pub const Move = u32;
pub const MOST = 600;
pub const Moves = struct {
    list: [MOST]Move = undefined,
    len: usize = 0,
    fn add(self: *Moves, move: Move) void {
        self.list[self.len] = move;
        self.len += 1;
    }
    pub fn all(self: *const Moves) []const Move {
        return self.list[0..self.len];
    }
};
pub fn target(move: Move) usize {
    return move & 127;
}
pub fn origin(move: Move) usize {
    return (move >> 7) & 127;
}
pub fn promotes(move: Move) bool {
    return move >> 14 != 0;
}
pub fn dropped(move: Move) usize {
    return if (origin(move) > 81) origin(move) - 81 else 0;
}
pub fn kind(piece: i8) usize {
    return @abs(piece);
}

// 先手から見た向き。後手は符号を逆にする
const Step = struct { r: i32, c: i32 };
const AROUND = [8]Step{ .{ .r = -1, .c = 0 }, .{ .r = 1, .c = 0 }, .{ .r = 0, .c = -1 }, .{ .r = 0, .c = 1 }, .{ .r = -1, .c = -1 }, .{ .r = -1, .c = 1 }, .{ .r = 1, .c = -1 }, .{ .r = 1, .c = 1 } };
const LEAPS = [2]Step{ .{ .r = -2, .c = -1 }, .{ .r = -2, .c = 1 } };
/// 1 マスだけ動ける向き（AROUND の番号のビット）
fn short(k: usize) u8 {
    return switch (k) {
        PAWN => 0b00000001,
        SILVER => 0b11110001,
        GOLD, 9, 10, 11, 12 => 0b00111111,
        KING => 0b11111111,
        14 => 0b00001111,
        15 => 0b11110000,
        else => 0,
    };
}
/// どこまでも動ける向き
fn long(k: usize) u8 {
    return switch (k) {
        LANCE => 0b00000001,
        BISHOP, 14 => 0b11110000,
        ROOK, 15 => 0b00001111,
        else => 0,
    };
}

const Keys = struct { board: [81][32]u64, hand: [2][8][20]u64, side: u64 };
const KEYS: Keys = blk: {
    @setEvalBranchQuota(1_000_000);
    var seed: u64 = 2687;
    var keys: Keys = undefined;
    for (&keys.board) |*one| for (one) |*key| {
        key.* = mix(&seed);
    };
    for (&keys.hand) |*side| for (side) |*one| for (one) |*key| {
        key.* = mix(&seed);
    };
    keys.side = mix(&seed);
    break :blk keys;
};
/// splitmix64。でたらめな数を作る
pub fn mix(seed: *u64) u64 {
    seed.* +%= 0x9e3779b97f4a7c15;
    var z = seed.*;
    z = (z ^ (z >> 30)) *% 0xbf58476d1ce4e5b9;
    z = (z ^ (z >> 27)) *% 0x94d049bb133111eb;
    return z ^ (z >> 31);
}

pub const Board = struct {
    at: [81]i8 = @splat(0),
    hand: [2][8]u8 = @splat(@splat(0)),
    king: [2]u8 = .{ 255, 255 },
    side: u8 = 0,
    hash: u64 = 0,

    pub fn sign(self: *const Board) i8 {
        return if (self.side == 0) 1 else -1;
    }
    fn put(self: *Board, sq: usize, piece: i8) void {
        const old = self.at[sq];
        if (old != 0) self.hash ^= KEYS.board[sq][@intCast(@as(i32, old) + 16)];
        if (piece != 0) self.hash ^= KEYS.board[sq][@intCast(@as(i32, piece) + 16)];
        self.at[sq] = piece;
        if (piece == KING) self.king[0] = @intCast(sq);
        if (piece == -KING) self.king[1] = @intCast(sq);
    }
    fn hold(self: *Board, who: usize, k: usize, count: u8) void {
        self.hash ^= KEYS.hand[who][k][self.hand[who][k]] ^ KEYS.hand[who][k][count];
        self.hand[who][k] = count;
    }

    pub fn make(self: *const Board, move: Move) Board {
        var next = self.*;
        const me = self.side;
        const to = target(move);
        const drop = dropped(move);
        if (drop != 0) {
            next.hold(me, drop, next.hand[me][drop] - 1);
            next.put(to, @as(i8, @intCast(drop)) * self.sign());
        } else {
            const from = origin(move);
            const taken = kind(self.at[to]);
            if (taken != 0 and taken != KING) {
                const k = if (taken > 8) taken - 8 else taken;
                next.hold(me, k, next.hand[me][k] + 1);
            }
            const piece = self.at[from];
            next.put(from, 0);
            next.put(to, if (promotes(move)) piece + PROMOTED * self.sign() else piece);
        }
        next.side ^= 1;
        next.hash ^= KEYS.side;
        return next;
    }
    /// 手番だけを渡す（読みを速くするためのもので、本当の将棋にはない）
    pub fn pass(self: *const Board) Board {
        var next = self.*;
        next.side ^= 1;
        next.hash ^= KEYS.side;
        return next;
    }

    /// `by` の駒が、そのマスに利いているか
    pub fn attacked(self: *const Board, sq: usize, by: usize) bool {
        const up: i32 = if (by == 0) 1 else -1;
        const r: i32 = @intCast(sq / 9);
        const c: i32 = @intCast(sq % 9);
        for (AROUND, 0..) |step, i| {
            const bit = @as(u8, 1) << @intCast(i);
            var y = r - step.r * up;
            var x = c - step.c * up;
            var near = true;
            while (y >= 0 and y < 9 and x >= 0 and x < 9) : ({
                y -= step.r * up;
                x -= step.c * up;
                near = false;
            }) {
                const piece = self.at[@intCast(y * 9 + x)];
                if (piece == 0) continue;
                if ((piece > 0) == (by == 0)) {
                    const k = kind(piece);
                    if (long(k) & bit != 0 or (near and short(k) & bit != 0)) return true;
                }
                break;
            }
        }
        for (LEAPS) |step| {
            const y = r - step.r * up;
            const x = c - step.c * up;
            if (y >= 0 and y < 9 and x >= 0 and x < 9 and self.at[@intCast(y * 9 + x)] == KNIGHT * @as(i8, if (by == 0) 1 else -1)) return true;
        }
        return false;
    }
    /// 王手をかけられているか（詰将棋では、攻めるほうに玉がないこともある）
    pub fn checked(self: *const Board, who: usize) bool {
        return self.king[who] != 255 and self.attacked(self.king[who], who ^ 1);
    }

    fn arrive(self: *const Board, moves: *Moves, from: usize, to: usize, k: usize) void {
        const move: Move = @intCast(to | from << 7);
        const last = if (self.side == 0) to / 9 else 8 - to / 9;
        const first = if (self.side == 0) from / 9 else 8 - from / 9;
        if (k < GOLD or k == BISHOP or k == ROOK) if (last < 3 or first < 3) moves.add(move | 1 << 14);
        // 次に動けなくなるところへは、成らないと行けない
        if (((k == PAWN or k == LANCE) and last == 0) or (k == KNIGHT and last < 2)) return;
        moves.add(move);
    }
    /// 玉が取られるかどうかは見ない手。`forced` なら、取る手と成る手だけ
    pub fn rough(self: *const Board, moves: *Moves, forced: bool) void {
        const me = self.side;
        const up: i32 = self.sign();
        var pawns: u16 = 0;
        for (self.at, 0..) |piece, from| {
            if (piece == 0 or (piece > 0) != (me == 0)) continue;
            const k = kind(piece);
            if (k == PAWN) pawns |= @as(u16, 1) << @intCast(from % 9);
            const r: i32 = @intCast(from / 9);
            const c: i32 = @intCast(from % 9);
            if (k == KNIGHT) {
                for (LEAPS) |step| {
                    const y = r + step.r * up;
                    const x = c + step.c * up;
                    if (y < 0 or y > 8 or x < 0 or x > 8) continue;
                    const to: usize = @intCast(y * 9 + x);
                    const there = self.at[to];
                    if (there != 0 and (there > 0) == (me == 0)) continue;
                    if (!forced or there != 0) self.arrive(moves, from, to, k);
                }
                continue;
            }
            for (AROUND, 0..) |step, i| {
                const bit = @as(u8, 1) << @intCast(i);
                const far = long(k) & bit != 0;
                if (!far and short(k) & bit == 0) continue;
                var y = r + step.r * up;
                var x = c + step.c * up;
                while (y >= 0 and y < 9 and x >= 0 and x < 9) : ({
                    y += step.r * up;
                    x += step.c * up;
                }) {
                    const to: usize = @intCast(y * 9 + x);
                    const there = self.at[to];
                    if (there != 0 and (there > 0) == (me == 0)) break;
                    const deep = (if (me == 0) y else 8 - y) < 3;
                    if (!forced or there != 0 or (k == PAWN and deep)) self.arrive(moves, from, to, k);
                    if (there != 0 or !far) break;
                }
            }
        }
        if (forced) return;
        for (1..8) |k| {
            if (self.hand[me][k] == 0) continue;
            for (self.at, 0..) |there, to| {
                if (there != 0) continue;
                const last = if (me == 0) to / 9 else 8 - to / 9;
                if ((k == PAWN or k == LANCE) and last == 0) continue;
                if (k == KNIGHT and last < 2) continue;
                if (k == PAWN and pawns >> @intCast(to % 9) & 1 != 0) continue; // 二歩
                moves.add(@intCast(to | (81 + k) << 7));
            }
        }
    }
    /// 手を指したあとの盤。自分の玉が取られる手と、打ち歩詰めなら null
    pub fn attempt(self: *const Board, move: Move) ?Board {
        const next = self.make(move);
        if (next.checked(self.side)) return null;
        if (dropped(move) == PAWN and next.checked(next.side) and !next.canMove()) return null;
        return next;
    }
    pub fn canMove(self: *const Board) bool {
        var moves: Moves = .{};
        self.rough(&moves, false);
        for (moves.all()) |move| if (self.attempt(move) != null) return true;
        return false;
    }
    pub fn legal(self: *const Board, moves: *Moves) void {
        var rough_moves: Moves = .{};
        self.rough(&rough_moves, false);
        moves.len = 0;
        for (rough_moves.all()) |move| if (self.attempt(move) != null) moves.add(move);
    }
    pub fn rehash(self: *Board) void {
        self.hash = if (self.side == 1) KEYS.side else 0;
        for (self.at, 0..) |piece, sq| if (piece != 0) {
            self.hash ^= KEYS.board[sq][@intCast(@as(i32, piece) + 16)];
        };
        for (0..2) |who| for (1..8) |k| {
            self.hash ^= KEYS.hand[who][k][self.hand[who][k]];
        };
    }
    pub fn place(self: *Board, sq: usize, piece: i8) void {
        self.put(sq, piece);
    }

    /// SFEN（将棋ソフトが使う、局面の書き方）を読む
    pub fn parse(text: []const u8) error{Broken}!Board {
        var board: Board = .{};
        var words = std.mem.tokenizeScalar(u8, text, ' ');
        const rows = words.next() orelse return error.Broken;
        var sq: usize = 0;
        var up: i8 = 0;
        var row_end: usize = 9;
        for (rows) |letter| switch (letter) {
            '/' => {
                if (sq != row_end or up != 0) return error.Broken;
                row_end += 9;
            },
            '+' => up = PROMOTED,
            '1'...'9' => sq += letter - '0',
            else => {
                const k = named(letter) orelse return error.Broken;
                if (sq >= row_end or sq >= 81 or (up != 0 and (k == GOLD or k == KING))) return error.Broken;
                const piece = @as(i8, @intCast(k)) + up;
                if (k == KING and board.king[if (letter < 'a') 0 else 1] != 255) return error.Broken;
                board.put(sq, if (letter < 'a') piece else -piece);
                up = 0;
                sq += 1;
            },
        };
        if (sq != 81 or row_end != 81 or board.king[1] == 255) return error.Broken;
        const side = words.next() orelse "b";
        board.side = if (std.mem.eql(u8, side, "w")) 1 else 0;
        var count: u8 = 0;
        for (words.next() orelse "-") |letter| switch (letter) {
            '-' => {},
            '0'...'9' => count = count *| 10 +| (letter - '0'),
            else => {
                const k = named(letter) orelse return error.Broken;
                if (k == KING or count > 18) return error.Broken;
                board.hand[if (letter < 'a') 0 else 1][k] = @max(1, count);
                count = 0;
            },
        };
        board.rehash();
        return board;
    }
    pub fn write(self: *const Board, out: []u8) []u8 {
        var n: usize = 0;
        for (0..9) |r| {
            if (r > 0) {
                out[n] = '/';
                n += 1;
            }
            var empty: u8 = 0;
            for (0..9) |c| {
                const piece = self.at[r * 9 + c];
                if (piece == 0) {
                    empty += 1;
                    continue;
                }
                if (empty > 0) {
                    out[n] = '0' + empty;
                    n += 1;
                    empty = 0;
                }
                var k = kind(piece);
                if (k > 8) {
                    out[n] = '+';
                    n += 1;
                    k -= 8;
                }
                out[n] = if (piece > 0) LETTERS[k] else LETTERS[k] + 32;
                n += 1;
            }
            if (empty > 0) {
                out[n] = '0' + empty;
                n += 1;
            }
        }
        out[n] = ' ';
        out[n + 1] = if (self.side == 0) 'b' else 'w';
        out[n + 2] = ' ';
        n += 3;
        const before = n;
        for (0..2) |who| for ([_]usize{ 7, 6, 5, 4, 3, 2, 1 }) |k| {
            const count = self.hand[who][k];
            if (count == 0) continue;
            if (count >= 10) {
                out[n] = '1';
                n += 1;
            }
            if (count > 1) {
                out[n] = '0' + count % 10;
                n += 1;
            }
            out[n] = LETTERS[k] + @as(u8, if (who == 0) 0 else 32);
            n += 1;
        };
        if (n == before) {
            out[n] = '-';
            n += 1;
        }
        return out[0..n];
    }
};

pub const LETTERS = " PLNSGBRK";
fn named(letter: u8) ?usize {
    return if (std.mem.indexOfScalar(u8, LETTERS[1..], std.ascii.toUpper(letter))) |i| i + 1 else null;
}
pub const START = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b -";

/// 7g7f、8h2b+、P*5e のような書き方（USI）
pub fn spell(move: Move, out: *[5]u8) []u8 {
    const to = target(move);
    if (dropped(move) != 0) {
        out[0] = LETTERS[dropped(move)];
        out[1] = '*';
    } else {
        out[0] = '9' - @as(u8, @intCast(origin(move) % 9));
        out[1] = 'a' + @as(u8, @intCast(origin(move) / 9));
    }
    out[2] = '9' - @as(u8, @intCast(to % 9));
    out[3] = 'a' + @as(u8, @intCast(to / 9));
    out[4] = '+';
    return out[0..if (promotes(move)) 5 else 4];
}
/// 書いてあるとおりの、指せる手。なければ null
pub fn read(board: *const Board, text: []const u8) ?Move {
    var moves: Moves = .{};
    board.legal(&moves);
    for (moves.all()) |move| {
        var out: [5]u8 = undefined;
        if (std.mem.eql(u8, spell(move, &out), text)) return move;
    }
    return null;
}

pub fn perft(board: *const Board, depth: u32) u64 {
    var moves: Moves = .{};
    board.legal(&moves);
    if (depth == 1) return moves.len;
    var sum: u64 = 0;
    for (moves.all()) |move| sum += perft(&board.make(move), depth - 1);
    return sum;
}

const expect = std.testing.expectEqual;
test "はじめの局面から 4 手の枝分かれが、知られている数と同じ" {
    const board = try Board.parse(START);
    try expect(30, perft(&board, 1));
    try expect(900, perft(&board, 2));
    try expect(25470, perft(&board, 3));
    try expect(719731, perft(&board, 4));
}
test "指せる手がいちばん多い局面は、593 手" {
    const board = try Board.parse("R8/2K1S1SSk/4B4/9/9/9/9/9/1L1L1L3 b RBGSNLP3g3n17p");
    try expect(593, perft(&board, 1));
}
test "打ち歩詰めと二歩は指せない" {
    // １一の玉の頭に歩を打つと詰む。だから打てない
    const mate = try Board.parse("6Snk/9/7GG/9/9/9/9/9/4K4 b P");
    var moves: Moves = .{};
    mate.legal(&moves);
    for (moves.all()) |move| try std.testing.expect(!(dropped(move) == PAWN and target(move) == 17));
    const twice = try Board.parse("4k4/9/9/9/9/9/4P4/9/4K4 b P");
    twice.legal(&moves);
    for (moves.all()) |move| try std.testing.expect(!(dropped(move) == PAWN and target(move) % 9 == 4));
}
test "局面を書いて読むと、元に戻る。こわれた局面は断る" {
    var out: [256]u8 = undefined;
    for ([_][]const u8{ START, "R8/2K1S1SSk/4B4/9/9/9/9/9/1L1L1L3 b RBGSNLP3g3n17p", "4k4/9/4+P4/9/9/9/9/9/4K4 w 2G10p" }) |text| {
        const board = try Board.parse(text);
        try std.testing.expectEqualStrings(text, board.write(&out));
        var again = board;
        again.rehash();
        try expect(board.hash, again.hash);
    }
    for ([_][]const u8{ "", "9/9", "k8/9/9/9/9/9/9/9/8 b -", "x8/9/9/9/9/9/9/9/9", "kk7/9/9/9/9/9/9/9/9", "+k8/9/9/9/9/9/9/9/9" }) |text| try std.testing.expectError(error.Broken, Board.parse(text));
}
test "指すたびに直した目印が、作り直した目印と同じ" {
    var seed: u64 = 1;
    for (0..20) |_| {
        var board = try Board.parse(START);
        for (0..120) |_| {
            var moves: Moves = .{};
            board.legal(&moves);
            if (moves.len == 0) break;
            board = board.make(moves.list[mix(&seed) % moves.len]);
            var again = board;
            again.rehash();
            try expect(board.hash, again.hash);
        }
    }
}
