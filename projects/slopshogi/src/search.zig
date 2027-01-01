//! 次の一手を考える。反復深化のアルファベータ法に、取り合いの読み、置換表、手の並べかえを足したもの。
const std = @import("std");
const shogi = @import("shogi.zig");
const Board = shogi.Board;
const Move = shogi.Move;

pub const MATE = 30000;
const DEEPEST = 40;
//                          歩   香   桂   銀   金   角   飛   玉     と   杏   圭   全        馬    龍
const WORTH = [16]i32{ 0, 90, 260, 280, 420, 480, 720, 860, 0, 520, 460, 470, 480, 0, 1050, 1250 };
const HELD = [8]i32{ 0, 100, 290, 320, 460, 530, 800, 950 };

const Entry = struct { key: u64 = 0, move: u32 = 0, score: i16 = 0, depth: i8 = 0, bound: enum(u8) { none, exact, lower, upper } = .none };
var table: [1 << 18]Entry = @splat(.{});

pub var clock: *const fn () f64 = undefined;
pub var nodes: u64 = 0;
var deadline: f64 = 0;
var stopped = false;
var killers: [DEEPEST + 2][2]Move = undefined;
var history: [2][96][81]i32 = undefined;
/// 本番の対局で、ここまでに出てきた局面
pub var past: [2048]u64 = undefined;
pub var past_len: usize = 0;
var path: [DEEPEST + 32]u64 = undefined;

fn distance(a: usize, b: usize) i32 {
    const r = @as(i32, @intCast(a / 9)) - @as(i32, @intCast(b / 9));
    const c = @as(i32, @intCast(a % 9)) - @as(i32, @intCast(b % 9));
    return @intCast(@max(@abs(r), @abs(c)));
}
/// 手番から見た、形のよさ。歩 1 枚が、だいたい 100
pub fn judge(board: *const Board) i32 {
    var sum: i32 = 0;
    for (board.at, 0..) |piece, sq| {
        if (piece == 0) continue;
        const k = shogi.kind(piece);
        const who: usize = if (piece > 0) 0 else 1;
        const rank: i32 = @intCast(if (who == 0) 8 - sq / 9 else sq / 9); // 自分の陣の奥が 0
        const file: i32 = @intCast(sq % 9);
        var value = WORTH[k];
        if (k == shogi.KING) {
            // 玉は、奥の端のほうが安全
            value += @as(i32, @intCast(@abs(file - 4))) * 14 - rank * 32;
        } else {
            const mine = board.king[who];
            const theirs = board.king[who ^ 1];
            if (k == shogi.GOLD or k == shogi.SILVER or k >= 9) {
                if (mine != 255) value += @max(0, 4 - distance(sq, mine)) * 13;
                if (theirs != 255) value += @max(0, 5 - distance(sq, theirs)) * 15;
            } else if (k == shogi.PAWN) value += rank * 3 else if (k == shogi.KNIGHT) value -= @max(0, rank - 3) * 8;
        }
        sum += if (who == 0) value else -value;
    }
    for (0..2) |who| for (1..8) |k| {
        const value = HELD[k] * board.hand[who][k];
        sum += if (who == 0) value else -value;
    };
    return (if (board.side == 0) sum else -sum) + 12;
}

fn late() bool {
    if (nodes & 1023 == 0 and clock() > deadline) stopped = true;
    return stopped;
}
/// よさそうな手から先に見る
fn rate(board: *const Board, moves: *const shogi.Moves, first: Move, ply: usize, scores: *[shogi.MOST]i32) void {
    for (moves.all(), 0..) |move, i| {
        const to = shogi.target(move);
        const victim = shogi.kind(board.at[to]);
        scores[i] = if (move == first) 1 << 28 else if (victim != 0) blk: {
            const mine = if (shogi.dropped(move) != 0) 0 else WORTH[shogi.kind(board.at[shogi.origin(move)])];
            break :blk (1 << 24) + WORTH[victim] * 16 - mine + if (shogi.promotes(move)) @as(i32, 4000) else 0;
        } else if (move == killers[ply][0] or move == killers[ply][1]) 1 << 23 else @min(1 << 22, history[board.side][shogi.origin(move)][to]) + if (shogi.promotes(move)) @as(i32, 1 << 21) else 0;
    }
}
fn pick(moves: *shogi.Moves, scores: *[shogi.MOST]i32, from: usize) Move {
    var best = from;
    for (from + 1..moves.len) |i| if (scores[i] > scores[best]) {
        best = i;
    };
    std.mem.swap(Move, &moves.list[from], &moves.list[best]);
    std.mem.swap(i32, &scores[from], &scores[best]);
    return moves.list[from];
}

/// 駒の取り合いが終わるまで読む
fn settle(board: *const Board, low: i32, high: i32, ply: usize, left: u32) i32 {
    nodes += 1;
    if (late()) return 0;
    var alpha = low;
    const stand = judge(board);
    if (stand >= high or left == 0 or ply >= DEEPEST) return stand;
    alpha = @max(alpha, stand);
    var moves: shogi.Moves = .{};
    board.rough(&moves, true);
    var scores: [shogi.MOST]i32 = undefined;
    rate(board, &moves, 0, ply, &scores);
    for (0..moves.len) |i| {
        const move = pick(&moves, &scores, i);
        const victim = shogi.kind(board.at[shogi.target(move)]);
        if (victim == shogi.KING) return MATE - @as(i32, @intCast(ply));
        // 取っても届かないなら、見ない
        if (stand + WORTH[victim] * 2 + (if (shogi.promotes(move)) @as(i32, 500) else 0) + 100 < alpha) continue;
        const next = board.make(move);
        if (next.checked(board.side)) continue;
        const score = -settle(&next, -high, -alpha, ply + 1, left - 1);
        if (stopped) return 0;
        if (score >= high) return score;
        alpha = @max(alpha, score);
    }
    return alpha;
}

fn look(board: *const Board, want: i32, low: i32, high: i32, ply: usize, may_pass: bool) i32 {
    const checked = board.checked(board.side);
    const depth = if (checked) want + 1 else want;
    if (depth <= 0) return settle(board, low, high, ply, 8);
    nodes += 1;
    if (late()) return 0;
    if (ply >= DEEPEST) return judge(board);
    // 同じ局面に戻ったら、引き分けと見る
    var back = ply;
    while (back > 1) {
        back -= 1;
        if (path[back] == board.hash) return 0;
    }
    for (past[0..past_len]) |one| if (one == board.hash) return 0;
    path[ply] = board.hash;

    var alpha = low;
    const entry = &table[@intCast(board.hash % table.len)];
    var first: Move = 0;
    if (entry.key == board.hash and entry.bound != .none) {
        first = entry.move;
        const score: i32 = entry.score;
        if (entry.depth >= depth and @abs(score) < MATE - 200) switch (entry.bound) {
            .exact => return score,
            .lower => if (score >= high) return score,
            .upper => if (score <= alpha) return score,
            .none => {},
        };
    }
    const wide = high - low > 1;
    const here = if (checked) -MATE else judge(board);
    if (!wide and !checked and may_pass and depth >= 2 and here >= high and high < MATE - 200) {
        const score = -look(&board.pass(), depth - 3, -high, -high + 1, ply + 1, false);
        if (stopped) return 0;
        if (score >= high and score < MATE - 200) return score;
    }

    var moves: shogi.Moves = .{};
    board.rough(&moves, false);
    var scores: [shogi.MOST]i32 = undefined;
    rate(board, &moves, first, ply, &scores);
    var best: i32 = -MATE + @as(i32, @intCast(ply));
    var choice: Move = 0;
    var tried: i32 = 0;
    for (0..moves.len) |i| {
        const move = pick(&moves, &scores, i);
        const quiet = board.at[shogi.target(move)] == 0 and !shogi.promotes(move);
        // 残りが浅く、形勢も足りないなら、静かな手は見ない
        if (quiet and !checked and tried > 0 and depth <= 2 and here + 180 * depth < alpha and best > -MATE + 200) continue;
        const next = if (shogi.dropped(move) == shogi.PAWN) (board.attempt(move) orelse continue) else board.make(move);
        if (next.checked(board.side)) continue;
        tried += 1;
        var score: i32 = undefined;
        if (tried == 1) score = -look(&next, depth - 1, -high, -alpha, ply + 1, true) else {
            const less: i32 = if (quiet and !checked and depth >= 3 and tried > 4) (if (tried > 20) 2 else 1) else 0;
            score = -look(&next, depth - 1 - less, -alpha - 1, -alpha, ply + 1, true);
            if (!stopped and score > alpha and less > 0) score = -look(&next, depth - 1, -alpha - 1, -alpha, ply + 1, true);
            if (!stopped and score > alpha and score < high) score = -look(&next, depth - 1, -high, -alpha, ply + 1, true);
        }
        if (stopped) return 0;
        if (score > best) {
            best = score;
            choice = move;
        }
        alpha = @max(alpha, score);
        if (alpha >= high) {
            if (quiet) {
                if (killers[ply][0] != move) {
                    killers[ply][1] = killers[ply][0];
                    killers[ply][0] = move;
                }
                history[board.side][shogi.origin(move)][shogi.target(move)] += depth * depth;
            }
            break;
        }
    }
    if (tried == 0) return -MATE + @as(i32, @intCast(ply));
    entry.* = .{ .key = board.hash, .move = choice, .score = @intCast(best), .depth = @intCast(depth), .bound = if (best >= high) .lower else if (best > low) .exact else .upper };
    return best;
}

pub const Thought = struct { move: Move = 0, score: i32 = 0, depth: i32 = 0, line: [12]Move = @splat(0) };
/// `wobble` を大きくすると、そのぶん、いいかげんに選ぶ
pub fn think(board: *const Board, ms: f64, deepest: i32, wobble: u32, seed: *u64) Thought {
    nodes = 0;
    stopped = false;
    deadline = clock() + ms;
    killers = @splat(@splat(0));
    history = @splat(@splat(@splat(0)));
    var moves: shogi.Moves = .{};
    board.legal(&moves);
    var found: Thought = .{};
    if (moves.len == 0) return found;
    path[0] = board.hash;
    var noise: [shogi.MOST]i32 = @splat(0);
    if (wobble > 0) for (noise[0..moves.len]) |*one| {
        one.* = @intCast(shogi.mix(seed) % wobble);
    };
    found.move = moves.list[0];
    var depth: i32 = 1;
    while (depth <= @min(deepest, DEEPEST - 8)) : (depth += 1) {
        var best: i32 = -MATE;
        var top: usize = 0;
        for (moves.all(), 0..) |move, i| {
            const next = board.make(move);
            var score: i32 = undefined;
            // いいかげんに選ぶときは、全部の手の点がいる
            if (i == 0 or wobble > 0) score = -look(&next, depth - 1, -MATE, if (wobble > 0) MATE else -best, 1, true) else {
                score = -look(&next, depth - 1, -best - 1, -best, 1, true);
                if (!stopped and score > best) score = -look(&next, depth - 1, -MATE, -best, 1, true);
            }
            if (stopped) break;
            if (@abs(score) < MATE - 200) score += noise[i];
            if (score > best) {
                best = score;
                top = i;
            }
        }
        // 途中で時間が来ても、前の深さでいちばんよかった手が先頭にあるので、そこまでの答えは使える
        if (stopped and (top == 0 or best == -MATE)) break;
        const move = moves.list[top];
        std.mem.copyBackwards(Move, moves.list[1 .. top + 1], moves.list[0..top]);
        moves.list[0] = move;
        const loud = noise[top];
        std.mem.copyBackwards(i32, noise[1 .. top + 1], noise[0..top]);
        noise[0] = loud;
        found.move = move;
        found.score = best;
        found.depth = depth;
        if (stopped or moves.len == 1 or @abs(best) > MATE - 200) break;
    }
    // 読み筋
    var now = board.*;
    var move = found.move;
    for (&found.line) |*one| {
        var legal: shogi.Moves = .{};
        now.legal(&legal);
        if (move == 0 or std.mem.indexOfScalar(Move, legal.all(), move) == null) break;
        one.* = move;
        now = now.make(move);
        const entry = table[@intCast(now.hash % table.len)];
        move = if (entry.key == now.hash) entry.move else 0;
    }
    return found;
}

fn frozen() f64 {
    return 0;
}
test "ただで取れる飛車は取る。1 手で詰むなら詰ます" {
    clock = &frozen;
    var seed: u64 = 1;
    const gift = try Board.parse("4k4/9/9/4r4/9/9/9/4L4/4K4 b -");
    var out: [5]u8 = undefined;
    try std.testing.expectEqualStrings("5h5d", shogi.spell(think(&gift, 1, 4, 0, &seed).move, &out));
    const mate = try Board.parse("4k4/9/4P4/9/9/9/9/9/4K4 b G");
    const found = think(&mate, 1, 3, 0, &seed);
    try std.testing.expectEqualStrings("G*5b", shogi.spell(found.move, &out));
    try std.testing.expectEqual(MATE - 1, found.score);
}
