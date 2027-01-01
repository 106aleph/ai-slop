//! 端末で使うほう。将棋の画面のソフトとは、USI という決まりで話す。
const std = @import("std");
const shogi = @import("shogi.zig");
const search = @import("search.zig");
const tsume = @import("tsume.zig");
const Game = @import("game.zig").Game;
const c = struct {
    extern "c" fn getchar() c_int;
    extern "c" fn write(fd: c_int, bytes: [*]const u8, len: usize) isize;
    extern "c" fn clock_gettime(id: c_int, at: *[2]c_long) c_int;
    extern "c" fn atoi(text: [*:0]const u8) c_int;
};

var game: Game = .{};
fn clock() f64 {
    var at: [2]c_long = undefined;
    _ = c.clock_gettime(1, &at);
    return @as(f64, @floatFromInt(at[0])) * 1000 + @as(f64, @floatFromInt(at[1])) / 1e6;
}
fn say(comptime format: []const u8, args: anytype) void {
    var out: [4096]u8 = undefined;
    const text = std.fmt.bufPrint(&out, format, args) catch return;
    _ = c.write(1, text.ptr, text.len);
}
fn hear(out: []u8) ?[]const u8 {
    var n: usize = 0;
    while (true) {
        const letter = c.getchar();
        if (letter < 0) return if (n > 0) out[0..n] else null;
        if (letter == '\n') return std.mem.trim(u8, out[0..n], " \r");
        if (n < out.len) {
            out[n] = @intCast(letter);
            n += 1;
        }
    }
}

const NAMES = [_][]const u8{ " ・", "歩", "香", "桂", "銀", "金", "角", "飛", "玉", "と", "杏", "圭", "全", "", "馬", "龍" };
fn show(board: *const shogi.Board) void {
    for ([_]usize{ 1, 0 }) |who| {
        if (who == 0) {
            say("  ９ ８ ７ ６ ５ ４ ３ ２ １\n", .{});
            for (0..9) |r| {
                for (0..9) |x| {
                    const piece = board.at[r * 9 + x];
                    say("{s}{s}", .{ if (piece < 0) "v" else if (piece > 0) " " else "", NAMES[shogi.kind(piece)] });
                }
                say(" {s}\n", .{([_][]const u8{ "一", "二", "三", "四", "五", "六", "七", "八", "九" })[r]});
            }
        }
        say("{s}の持ち駒:", .{if (who == 0) "先手" else "後手"});
        for ([_]usize{ 7, 6, 5, 4, 3, 2, 1 }) |k| if (board.hand[who][k] > 0) say(" {s}{d}", .{ NAMES[k], board.hand[who][k] });
        say("\n", .{});
    }
}

fn usi() void {
    var buffer: [16384]u8 = undefined;
    var seed: u64 = @intFromFloat(clock());
    while (hear(&buffer)) |heard| {
        var words = std.mem.tokenizeScalar(u8, heard, ' ');
        const order = words.next() orelse continue;
        if (std.mem.eql(u8, order, "usi")) {
            say("id name slopshogi\nid author ai-slop\nusiok\n", .{});
        } else if (std.mem.eql(u8, order, "isready")) {
            say("readyok\n", .{});
        } else if (std.mem.eql(u8, order, "quit")) {
            return;
        } else if (std.mem.eql(u8, order, "position")) {
            place(words.rest()) catch say("info string 読めない局面です\n", .{});
        } else if (std.mem.eql(u8, order, "go")) {
            var ms: f64 = 1000;
            var left: f64 = 0;
            while (words.next()) |word| {
                const value = std.fmt.parseFloat(f64, words.peek() orelse "") catch continue;
                if (std.mem.eql(u8, word, "byoyomi") and value > 0) ms = @max(50, value - 150);
                if (std.mem.eql(u8, word, if (game.now().side == 0) "btime" else "wtime")) left = value;
            }
            if (left > 0) ms = @max(ms, left / 40);
            game.remember();
            const found = search.think(game.now(), ms, 32, 0, &seed);
            if (found.move == 0) {
                say("bestmove resign\n", .{});
                continue;
            }
            var out: [5]u8 = undefined;
            say("info depth {d} nodes {d} score cp {d} pv", .{ found.depth, search.nodes, found.score });
            for (found.line) |move| if (move != 0) say(" {s}", .{shogi.spell(move, &out)});
            say("\nbestmove {s}\n", .{shogi.spell(found.move, &out)});
        }
    }
}
fn place(text: []const u8) !void {
    const cut = std.mem.indexOf(u8, text, "moves");
    const where = std.mem.trim(u8, text[0 .. cut orelse text.len], " ");
    game.start(try shogi.Board.parse(if (std.mem.startsWith(u8, where, "sfen ")) where[5..] else shogi.START));
    if (cut) |at| {
        var words = std.mem.tokenizeScalar(u8, text[at + 5 ..], ' ');
        while (words.next()) |word| if (!game.play(shogi.read(game.now(), word) orelse return error.Broken)) return error.Broken;
    }
}
/// 自分どうしで指す
fn watch(ms: f64) void {
    var seed: u64 = @intFromFloat(clock());
    game.start(shogi.Board.parse(shogi.START) catch unreachable);
    while (game.state() == .playing and game.len < 300) {
        game.remember();
        const found = search.think(game.now(), ms, 32, if (game.len < 8) 60 else 0, &seed);
        var out: [5]u8 = undefined;
        say("{d} {s}\n", .{ game.len + 1, shogi.spell(found.move, &out) });
        _ = game.play(found.move);
    }
    show(game.now());
    say("{s}（{d} 手）\n", .{ switch (game.state()) {
        .mate => if (game.now().side == 1) "先手の勝ち" else "後手の勝ち",
        .repeated => "千日手",
        .perpetual => "王手をかけ続けたので、負け",
        else => "長いので、やめました",
    }, game.len });
}
fn puzzles(plies: i32, many: usize, start: u64) void {
    var seed = start;
    var out: [512]u8 = undefined;
    for (0..many) |_| {
        const board = tsume.invent(plies, &seed, 50_000_000) orelse return;
        say("{s}\n", .{board.write(&out)});
    }
}

pub export fn main(argc: c_int, argv: [*][*:0]u8) c_int {
    search.clock = &clock;
    game.start(shogi.Board.parse(shogi.START) catch unreachable);
    const order = if (argc > 1) std.mem.span(argv[1]) else "";
    const first = if (argc > 2) c.atoi(argv[2]) else 0;
    if (std.mem.eql(u8, order, "usi")) {
        usi();
    } else if (std.mem.eql(u8, order, "watch")) {
        watch(@floatFromInt(std.math.clamp(first, 1, 60000)));
    } else if (std.mem.eql(u8, order, "tsume") and first > 0 and first < 10 and @mod(first, 2) == 1) {
        puzzles(first, if (argc > 3) @intCast(std.math.clamp(c.atoi(argv[3]), 1, 1000)) else 1, if (argc > 4) @intCast(@max(1, c.atoi(argv[4]))) else @intFromFloat(clock()));
    } else {
        say("使い方:\n  slopshogi usi              将棋の画面のソフトから使う\n  slopshogi watch 200        1 手 200 ミリ秒で、自分どうしで指す\n  slopshogi tsume 3 5        3 手詰めの問題を 5 つ作る\n", .{});
        return if (order.len == 0) 0 else 2;
    }
    return 0;
}
