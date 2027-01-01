//! 1 局ぶんの進み方。待った、千日手、投了までを見る。
const std = @import("std");
const shogi = @import("shogi.zig");
const search = @import("search.zig");

pub const LONGEST = 1000;
pub const State = enum(u8) { playing, mate, repeated, perpetual, long };
pub const Game = struct {
    boards: [LONGEST + 1]shogi.Board = undefined,
    moves: [LONGEST]shogi.Move = undefined,
    len: usize = 0,

    pub fn start(self: *Game, board: shogi.Board) void {
        self.boards[0] = board;
        self.len = 0;
    }
    pub fn now(self: *const Game) *const shogi.Board {
        return &self.boards[self.len];
    }
    pub fn play(self: *Game, move: shogi.Move) bool {
        if (self.len == LONGEST) return false;
        var legal: shogi.Moves = .{};
        self.now().legal(&legal);
        if (std.mem.indexOfScalar(shogi.Move, legal.all(), move) == null) return false;
        self.moves[self.len] = move;
        self.boards[self.len + 1] = self.now().make(move);
        self.len += 1;
        return true;
    }
    pub fn undo(self: *Game) void {
        self.len -|= 1;
    }
    /// いまの局面が、どうなっているか。`perpetual` は、王手をかけ続けた側（いま指した側）の負け
    pub fn state(self: *const Game) State {
        const board = self.now();
        if (!board.canMove()) return .mate;
        var times: u32 = 0;
        var first: usize = self.len;
        for (self.boards[0 .. self.len + 1], 0..) |one, i| if (one.hash == board.hash) {
            times += 1;
            first = @min(first, i);
        };
        if (times >= 4) {
            var i = first;
            while (i <= self.len) : (i += 2) if (!self.boards[i].checked(board.side)) return .repeated;
            return .perpetual;
        }
        return if (self.len == LONGEST) .long else .playing;
    }
    /// 考える前に、ここまでの局面を教えておく。同じ局面に戻る手を、引き分けと見るため
    pub fn remember(self: *const Game) void {
        search.past_len = self.len;
        for (self.boards[0..self.len], 0..) |one, i| search.past[i] = one.hash;
    }
};

var game: Game = .{};
test "同じ局面が 4 回で千日手。王手をかけ続けたなら、かけたほうの負け" {
    game.start(try shogi.Board.parse(shogi.START));
    for (0..3) |i| {
        try std.testing.expectEqual(if (i < 3) State.playing else State.repeated, game.state());
        for ([_][]const u8{ "2h3h", "8b7b", "3h2h", "7b8b" }) |text| try std.testing.expect(game.play(shogi.read(game.now(), text).?));
    }
    try std.testing.expectEqual(State.repeated, game.state());
    game.undo();
    try std.testing.expectEqual(State.playing, game.state());
    game.start(try shogi.Board.parse("4k4/9/9/9/9/9/9/5R3/K8 b -"));
    for ([_][]const u8{"4h5h"}) |text| try std.testing.expect(game.play(shogi.read(game.now(), text).?));
    for (0..3) |_| for ([_][]const u8{ "5a4a", "5h4h", "4a5a", "4h5h" }) |text| try std.testing.expect(game.play(shogi.read(game.now(), text).?));
    try std.testing.expectEqual(State.perpetual, game.state());
    try std.testing.expect(!game.play(0));
}
