//! ブラウザーから呼ぶところ。文字のやりとりは `text` でする。
const std = @import("std");
const shogi = @import("shogi.zig");
const search = @import("search.zig");
const tsume = @import("tsume.zig");
const Game = @import("game.zig").Game;

extern "env" fn now() f64;
fn clock() f64 {
    return now();
}
var game: Game = .{};
var text: [512]u8 = undefined;
var moves: shogi.Moves = .{};
var thought: search.Thought = .{};
var seed: u64 = 1;

export fn textAt() [*]u8 {
    return &text;
}
export fn plant(value: u32) void {
    seed = value;
}
export fn setup(len: usize) bool {
    game.start(shogi.Board.parse(text[0..@min(len, text.len)]) catch return false);
    return true;
}
export fn sfen() usize {
    return game.now().write(&text).len;
}
export fn squares() [*]const i8 {
    return &game.now().at;
}
export fn hands() [*]const u8 {
    return &game.now().hand[0];
}
export fn side() u32 {
    return game.now().side;
}
export fn checked() bool {
    return game.now().checked(game.now().side);
}
export fn count() usize {
    return game.len;
}
export fn legal() usize {
    game.now().legal(&moves);
    return moves.len;
}
export fn legalAt() [*]const u32 {
    return &moves.list;
}
export fn play(move: u32) bool {
    return game.play(move);
}
export fn undo() void {
    game.undo();
}
export fn state() u32 {
    return @backingInt(game.state());
}
export fn think(ms: f64, depth: i32, wobble: u32) u32 {
    search.clock = &clock;
    game.remember();
    thought = search.think(game.now(), ms, depth, wobble, &seed);
    return thought.move;
}
export fn score() i32 {
    return thought.score;
}
export fn depthReached() i32 {
    return thought.depth;
}
export fn nodes() f64 {
    return @floatFromInt(search.nodes);
}
export fn line() [*]const u32 {
    return &thought.line;
}
/// 詰将棋の、次の正解の手
export fn answer(plies: i32) u32 {
    return tsume.answer(game.now(), plies);
}
/// 攻めたあとの、逃げる手。0 なら詰んでいる
export fn resist(plies: i32) u32 {
    return tsume.resist(game.now(), plies);
}
/// いまの番（攻めるほう）から、まだ詰むか
export fn mates(plies: i32) bool {
    return tsume.mates(game.now(), plies);
}
export fn invent(plies: i32, tries: u32) bool {
    game.start(tsume.invent(plies, &seed, tries) orelse return false);
    return true;
}
