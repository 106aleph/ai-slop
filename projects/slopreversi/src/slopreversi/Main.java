package slopreversi;

import java.nio.file.Path;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Scanner;
import java.util.stream.Collectors;

public final class Main {
    private Main() {}

    private static final String USAGE = """
        使い方:
          play [強さ] [white] 端末で遊ぶ（強さは 1 から 12。0 は接待。書かなければ 6。white なら後手）
          web [ポート]     ブラウザーで遊ぶ（書かなければ 8096）
          watch [強さ 強さ] AI どうしの対局を見る
          review 手の並び  終わった対局をふり返る（d3c3c4… のように）
        """;

    public static void main(String[] args) throws Exception {
        try {
            switch (args.length == 0 ? "" : args[0]) {
                case "play" -> play(Math.max(number(args, 1, 6), 0), args.length < 3 || !args[2].equals("white"));
                case "review" -> review(Server.Game.of(args.length > 1 ? args[1] : "").moves());
                case "web" -> {
                    var server = Server.start(number(args, 1, 8096), Path.of(System.getProperty("web", "web"), "index.html"));
                    System.out.println("http://localhost:" + server.getAddress().getPort() + "/ を開いてください（Ctrl+C で終わり）");
                }
                case "watch" -> watch(number(args, 1, 6), number(args, 2, 2));
                default -> {
                    System.err.print(USAGE);
                    System.exit(2);
                }
            }
        } catch (IllegalArgumentException wrong) {
            System.err.println(wrong.getMessage());
            System.exit(1);
        }
    }

    private static int number(String[] args, int at, int other) {
        if (args.length <= at) {
            return other;
        }
        try {
            return Integer.parseInt(args[at]);
        } catch (NumberFormatException wrong) {
            throw new IllegalArgumentException(args[at] + " は数ではありません");
        }
    }

    private static void play(int level, boolean dark) {
        Brain brain = new Brain();
        Server.Game game = Server.Game.of("");
        // 自分の番が来るたびの盤。1 手前に戻るために、取っておく
        var turns = new ArrayDeque<Server.Game>();
        Scanner in = new Scanner(System.in);
        System.out.println("あなたは " + (dark ? "●" : "○") + " です。d3 のように打ってください。hint で助言、undo で 1 手前に戻ります。終わるときは quit です。");
        while (!game.board().over()) {
            boolean before = game.black();
            if (before == dark) {
                System.out.print("\n" + game.board().draw(dark) + "> ");
                String line = in.hasNextLine() ? in.nextLine().strip() : "quit";
                if (line.equals("quit")) {
                    return;
                }
                if (line.equals("hint")) {
                    // 相手より 2 手だけ先まで読む
                    Brain.Answer best = brain.think(game.board(), Math.clamp(level + 2, 6, 12), 3000);
                    System.out.printf("%s がよさそうです（%d 手先まで読みました）%n", Board.name(best.move()), best.depth());
                    continue;
                }
                if (line.equals("undo")) {
                    if (turns.isEmpty()) {
                        System.out.println("最初の盤です。");
                    } else {
                        game = turns.pop();
                    }
                    continue;
                }
                try {
                    Server.Game next = game.play(Board.parse(line));
                    turns.push(game);
                    game = next;
                } catch (IllegalArgumentException wrong) {
                    System.out.println(wrong.getMessage());
                    continue;
                }
            } else if (level == 0) {
                int at = brain.please(game.board());
                System.out.println("AI は " + Board.name(at) + " に置きました。いやあ、お強い。");
                game = game.play(at);
            } else {
                Brain.Answer answer = brain.think(game.board(), level, 5000);
                System.out.printf("AI は %s に置きました（%d 手先まで、%,d 通り読みました）%n", Board.name(answer.move()), answer.depth(), answer.looked());
                game = game.play(answer.move());
            }
            if (game.black() == before && !game.board().over()) {
                System.out.println((before == dark ? "AI" : "あなた") + "は置けるところがないので、パスします。");
            }
        }
        finish(game);
        System.out.println("ふり返るなら: ./slopreversi review " + game.moves().stream().map(Board::name).collect(Collectors.joining()));
    }

    /** 1 手ずつ、いちばんよい手とどれだけ違ったかを見る。 */
    private static void review(List<Integer> moves) {
        record Loss(int turn, boolean black, int move, int best, int lost) {}
        Brain brain = new Brain();
        Server.Game game = Server.Game.of("");
        var losses = new ArrayList<Loss>();
        for (int move : moves) {
            Brain.Rates all = brain.rate(game.board(), 60, 300);
            int top = all.rates().getFirst().value();
            int got = all.value(move);
            int dark = game.black() ? got : -got;
            System.out.printf("%2d %s %s %s%+d%s%n", losses.size() + 1, game.black() ? "●" : "○", Board.name(move), bar(dark), dark, all.exact() ? "" : " くらい");
            losses.add(new Loss(losses.size() + 1, game.black(), move, all.rates().getFirst().move(), top - got));
            game = game.play(move);
        }
        if (game.board().over()) {
            finish(game);
        }
        var worst = losses.stream().filter(loss -> loss.lost() > 1).sorted(Comparator.comparingInt(Loss::lost).reversed()).limit(3).toList();
        for (Loss loss : worst) {
            System.out.printf("%d 手目の %s %s は、%d 個の損。%s がよさそうでした%n", loss.turn(), loss.black() ? "●" : "○", Board.name(loss.move()), loss.lost(), Board.name(loss.best()));
        }
        if (worst.isEmpty()) {
            System.out.println("大きな間違いはありません。");
        }
    }

    /** 黒がどれだけよいかを、20 文字の帯で。 */
    private static String bar(int dark) {
        int full = Math.clamp(Math.round(10 + dark / 4f), 0, 20);
        return "█".repeat(full) + "░".repeat(20 - full) + " ";
    }

    private static void finish(Server.Game game) {
        System.out.print("\n" + game.board().draw(game.black()));
        int lead = game.black() ? game.board().lead() : -game.board().lead();
        System.out.println(lead == 0 ? "引き分けです" : (lead > 0 ? "●" : "○") + " の勝ちです（" + Math.abs(lead) + " 個差）");
    }

    private static void watch(int dark, int light) {
        Brain brain = new Brain();
        Server.Game game = Server.Game.of("");
        while (!game.board().over()) {
            System.out.print("\n" + game.board().draw(game.black()));
            Brain.Answer answer = brain.think(game.board(), game.black() ? dark : light, 2000);
            System.out.printf("%s は %s%n", game.black() ? "●" : "○", Board.name(answer.move()));
            game = game.play(answer.move());
        }
        finish(game);
    }
}
