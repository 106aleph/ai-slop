package slopreversi;

import java.nio.file.Path;
import java.util.ArrayDeque;
import java.util.Scanner;

public final class Main {
    private Main() {}

    private static final String USAGE = """
        使い方:
          play [強さ]      端末で遊ぶ（強さは 1 から 12。書かなければ 6）
          web [ポート]     ブラウザーで遊ぶ（書かなければ 8096）
          watch [強さ 強さ] AI どうしの対局を見る
        """;

    public static void main(String[] args) throws Exception {
        try {
            switch (args.length == 0 ? "" : args[0]) {
                case "play" -> play(number(args, 1, 6));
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

    private static void play(int level) {
        Brain brain = new Brain();
        Server.Game game = Server.Game.of("");
        // 自分の番が来るたびの盤。1 手前に戻るために、取っておく
        var turns = new ArrayDeque<Server.Game>();
        Scanner in = new Scanner(System.in);
        System.out.println("あなたは ● です。d3 のように打ってください。hint で助言、undo で 1 手前に戻ります。終わるときは quit です。");
        while (!game.board().over()) {
            boolean before = game.black();
            if (before) {
                System.out.print("\n" + game.board().draw(true) + "> ");
                String line = in.hasNextLine() ? in.nextLine().strip() : "quit";
                if (line.equals("quit")) {
                    return;
                }
                if (line.equals("hint")) {
                    // 相手より 2 手だけ先まで読む
                    Brain.Answer best = brain.think(game.board(), Math.min(level + 2, 12), 3000);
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
            } else {
                Brain.Answer answer = brain.think(game.board(), level, 5000);
                System.out.printf("AI は %s に置きました（%d 手先まで、%,d 通り読みました）%n", Board.name(answer.move()), answer.depth(), answer.looked());
                game = game.play(answer.move());
            }
            if (game.black() == before && !game.board().over()) {
                System.out.println((before ? "AI" : "あなた") + "は置けるところがないので、パスします。");
            }
        }
        finish(game);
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
