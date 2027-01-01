//! 詰将棋。王手だけで詰むかを最後まで読み、新しい問題も作る。
const std = @import("std");
const shogi = @import("shogi.zig");
const Board = shogi.Board;
const Move = shogi.Move;

const Known = struct { key: u64 = 0, depth: i8 = 0, mate: bool = false };
var table: [1 << 16]Known = @splat(.{});

/// 攻めるほうの番。`plies` 手（奇数）以内に、必ず詰むか
pub fn mates(board: *const Board, plies: i32) bool {
    return answer(board, plies) != 0;
}
/// 詰む手を 1 つ。なければ 0
pub fn answer(board: *const Board, plies: i32) Move {
    var moves: shogi.Moves = .{};
    board.rough(&moves, false);
    for (moves.all()) |move| {
        const next = board.attempt(move) orelse continue;
        if (next.checked(next.side) and caught(&next, plies - 1)) return move;
    }
    return 0;
}
/// 逃げるほうの番。どう逃げても、`plies` 手以内に詰むか
pub fn caught(board: *const Board, plies: i32) bool {
    if (plies <= 0) return !board.canMove();
    const known = &table[@intCast(board.hash % table.len)];
    if (known.key == board.hash and known.depth == plies) return known.mate;
    var moves: shogi.Moves = .{};
    board.rough(&moves, false);
    var mate = true;
    for (moves.all()) |move| {
        const next = board.attempt(move) orelse continue;
        if (!mates(&next, plies - 1)) {
            mate = false;
            break;
        }
    }
    known.* = .{ .key = board.hash, .depth = @intCast(plies), .mate = mate };
    return mate;
}
fn ways(board: *const Board, plies: i32) usize {
    var moves: shogi.Moves = .{};
    board.legal(&moves);
    var count: usize = 0;
    for (moves.all()) |move| {
        const next = board.make(move);
        if (next.checked(next.side) and caught(&next, plies - 1)) count += 1;
    }
    return count;
}
pub fn spare(board: *const Board, who: usize) bool {
    for (board.hand[who]) |count| if (count > 0) return true;
    return false;
}
/// 逃げるほうの、いちばんねばる手。同じ長さなら、相手の持ち駒が余らないほう。逃げ切れるなら、その手
pub fn resist(board: *const Board, plies: i32) Move {
    var moves: shogi.Moves = .{};
    board.legal(&moves);
    var best: Move = 0;
    var most: i32 = -1;
    for (moves.all()) |move| {
        const next = board.make(move);
        var length: i32 = 1;
        while (length < plies and !mates(&next, length)) length += 2;
        if (length >= plies) return move;
        const taken: i32 = if (board.at[shogi.target(move)] != 0) 1 else 0;
        const rank = length * 2 + taken;
        if (rank > most) {
            most = rank;
            best = move;
        }
    }
    return best;
}

/// 正しい問題か。ちょうど `plies` 手で詰み、攻める手がいつも 1 つだけで、駒が余らない
pub fn proper(start: *const Board, plies: i32) bool {
    if (start.checked(1) or start.side != 0) return false;
    if (plies > 1 and mates(start, plies - 2)) return false;
    var board = start.*;
    var left = plies;
    while (left > 0) : (left -= 2) {
        if (ways(&board, left) != 1) return false;
        board = board.make(answer(&board, left));
        if (left == 1) break;
        const move = resist(&board, left);
        if (move == 0) return false;
        board = board.make(move);
    }
    return !spare(&board, 0) and !board.canMove();
}

fn dice(seed: *u64, faces: usize) usize {
    return @intCast(shogi.mix(seed) % faces);
}
const MINE = [_]i8{ 1, 1, 2, 3, 3, 4, 4, 5, 5, 6, 7, 9, 14, 15 };
const THEIRS = [_]i8{ 1, 1, 1, 2, 3, 4, 5 };
/// でたらめに並べて、問題になっていたら返す
pub fn invent(plies: i32, seed: *u64, tries: u32) ?Board {
    for (0..tries) |_| {
        var board: Board = .{};
        board.place(dice(seed, 3) * 9 + 6 + dice(seed, 3), -shogi.KING);
        const mine = 1 + dice(seed, 3);
        const theirs = 1 + dice(seed, 4);
        var used: [9]u8 = @splat(0);
        const limit = [9]u8{ 0, 18, 4, 4, 4, 4, 2, 2, 2 };
        for (0..mine + theirs) |i| {
            const own = i < mine;
            const piece = if (own) MINE[dice(seed, MINE.len)] else -THEIRS[dice(seed, THEIRS.len)];
            const r = dice(seed, 5);
            const c = 4 + dice(seed, 5);
            const sq = r * 9 + c;
            const k = shogi.kind(piece);
            if (board.at[sq] != 0) continue;
            // 動けないところには置かない。自分の歩は、同じ筋に 2 枚置かない
            if (own and ((k <= 2 and r == 0) or (k == 3 and r < 2))) continue;
            if (k == 1 and clash(&board, c, piece)) continue;
            const plain = if (k > 8) k - 8 else k;
            if (used[plain] == limit[plain]) continue;
            used[plain] += 1;
            board.place(sq, piece);
        }
        for (0..1 + dice(seed, 2)) |_| {
            const k = 1 + dice(seed, 7);
            if (used[k] == limit[k]) continue;
            used[k] += 1;
            board.hand[0][k] += 1;
        }
        // 残りの駒は、全部、逃げるほうが持っている
        for (1..8) |k| board.hand[1][k] = limit[k] - used[k];
        board.rehash();
        if (board.checked(1) or ways(&board, plies) != 1) continue;
        if (proper(&board, plies)) return board;
    }
    return null;
}
fn clash(board: *const Board, c: usize, piece: i8) bool {
    for (0..9) |r| if (board.at[r * 9 + c] == piece) return true;
    return false;
}

test "頭金は 1 手詰め" {
    const board = try Board.parse("4k4/9/4P4/9/9/9/9/9/9 b G2r2b3g4s4n4l17p");
    try std.testing.expect(mates(&board, 1));
    try std.testing.expect(proper(&board, 1));
}
test "作った問題は、しらみつぶしに読んでも、その手数で詰む" {
    var seed: u64 = 2687;
    for ([_]i32{ 1, 3 }) |plies| for (0..4) |_| {
        const board = invent(plies, &seed, 400000) orelse return error.NotFound;
        try std.testing.expect(blunt(&board, plies));
        if (plies > 1) try std.testing.expect(!blunt(&board, plies - 2));
    };
}
/// 覚え書きも近道も使わない、確かめ用の読み
fn blunt(board: *const Board, plies: i32) bool {
    var moves: shogi.Moves = .{};
    board.legal(&moves);
    for (moves.all()) |move| {
        const next = board.make(move);
        if (!next.checked(next.side)) continue;
        var replies: shogi.Moves = .{};
        next.legal(&replies);
        if (replies.len == 0) return true;
        if (plies == 1) continue;
        for (replies.all()) |reply| {
            if (!blunt(&next.make(reply), plies - 2)) break;
        } else return true;
    }
    return false;
}
