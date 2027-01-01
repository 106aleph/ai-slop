import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Path;
import java.util.Random;
import slopreversi.Board;
import slopreversi.Brain;
import slopreversi.Server;

public final class ReversiTest {
    private static int failed;

    private static void check(boolean ok, String what) {
        System.out.println((ok ? "ok     " : "だめ   ") + what);
        failed += ok ? 0 : 1;
    }

    /** 先の枝分かれを全部数える。正しい数は、昔からよく知られている */
    private static long count(Board b, int depth) {
        if (depth == 0) {
            return 1;
        }
        long moves = b.moves();
        if (moves == 0) {
            return b.pass().moves() == 0 ? 1 : count(b.pass(), depth - 1);
        }
        long sum = 0;
        for (; moves != 0; moves &= moves - 1) {
            sum += count(b.play(Long.numberOfTrailingZeros(moves)), depth - 1);
        }
        return sum;
    }

    /** 工夫せずに、全部読む */
    private static int solve(Board b) {
        long moves = b.moves();
        if (moves == 0) {
            return b.pass().moves() == 0 ? b.lead() : -solve(b.pass());
        }
        int best = -64;
        for (; moves != 0; moves &= moves - 1) {
            best = Math.max(best, -solve(b.play(Long.numberOfTrailingZeros(moves))));
        }
        return best;
    }

    private static int dice(Board b, Random random) {
        long moves = b.moves();
        for (int skip = random.nextInt(Long.bitCount(moves)); skip > 0; skip--) {
            moves &= moves - 1;
        }
        return Long.numberOfTrailingZeros(moves);
    }

    private static String get(int port, String path, int status) throws Exception {
        var answer = HttpClient.newHttpClient().send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path)).build(), HttpResponse.BodyHandlers.ofString());
        check(answer.statusCode() == status, path + " は " + status);
        return answer.body();
    }

    public static void main(String[] args) throws Exception {
        long[] known = {1, 4, 12, 56, 244, 1396, 8200, 55092, 390216, 3005288};
        boolean same = true;
        for (int i = 0; i < known.length; i++) {
            same &= count(Board.START, i) == known[i];
        }
        check(same, "9 手先までの枝分かれの数が、知られている数と同じ");

        Random random = new Random(2687);
        Brain brain = new Brain();
        int right = 0;
        int solved = 0;
        while (solved < 60) {
            Board b = Board.START;
            while (!b.over() && Long.bitCount(b.empty()) > 8) {
                b = b.moves() == 0 ? b.pass() : b.play(dice(b, random));
            }
            if (b.over() || b.moves() == 0) {
                continue;
            }
            solved++;
            int truth = solve(b);
            Brain.Answer a = brain.think(b, 60, 60_000);
            right += a.exact() && a.value() == truth && -solve(b.play(a.move())) == truth ? 1 : 0;
        }
        check(right == 60, "残り 8 マスの読み切りが、全部調べた答えと同じ（60 問中 " + right + " 問）");

        int won = 0;
        for (int i = 0; i < 20; i++) {
            Board b = Board.START;
            boolean mine = i % 2 == 0;
            for (; !b.over(); mine = !mine) {
                b = b.moves() == 0 ? b.pass() : b.play(mine ? brain.think(b, 4, 5000).move() : dice(b, random));
            }
            won += (mine ? b.lead() : -b.lead()) > 0 ? 1 : 0;
        }
        check(won >= 19, "でたらめに置く相手には、だいたい勝つ（20 回中 " + won + " 回）");
        int lost = 0;
        for (int i = 0; i < 20; i++) {
            Board b = Board.START;
            boolean mine = i % 2 == 0;
            for (; !b.over(); mine = !mine) {
                b = b.moves() == 0 ? b.pass() : b.play(mine ? brain.please(b) : dice(b, random));
            }
            lost += (mine ? b.lead() : -b.lead()) < 0 ? 1 : 0;
        }
        check(lost >= 18, "接待なら、でたらめに置く相手にも、だいたい負ける（20 回中 " + lost + " 回）");

        int rated = 0;
        for (int i = 0; i < 40; ) {
            Board b = Board.START;
            while (!b.over() && Long.bitCount(b.empty()) > 7) {
                b = b.moves() == 0 ? b.pass() : b.play(dice(b, random));
            }
            if (b.over() || b.moves() == 0) {
                continue;
            }
            i++;
            Board from = b;
            Brain.Rates all = brain.rate(b, 60, 60_000);
            rated += all.exact() && all.rates().size() == Long.bitCount(b.moves()) && all.rates().stream().allMatch(r -> r.value() == -solve(from.play(r.move()))) ? 1 : 0;
        }
        check(rated == 40, "置けるところ全部の見込みが、全部調べた答えと同じ（40 問中 " + rated + " 問）");
        check(brain.rate(new Board(-1L, 0), 5, 1000).rates().isEmpty(), "置けるところがなければ、見込みもない");
        check(brain.think(new Board(-1L, 0), 5, 1000).move() == -1, "置けるところがなければ、置かない");
        long start = System.nanoTime();
        brain.think(Board.START.play(Board.parse("d3")), 60, 200);
        check(System.nanoTime() - start < 1_000_000_000L, "時間が来たら、途中でも答える");

        var server = Server.start(0, Path.of(args[0]));
        int port = server.getAddress().getPort();
        check(get(port, "/", 200).contains("リバーシ"), "ページが出る");
        check(get(port, "/api/game?moves=", 200).contains("\"cells\":\"...................*......*ox......xo*......*...................\""), "最初の盤");
        check(get(port, "/api/play?moves=&at=d3", 200).contains("\"moves\":\"d3\"") , "置ける");
        check(get(port, "/api/think?moves=d3&level=3", 200).contains("\"depth\":3"), "AI が考える");
        check(get(port, "/api/rate?moves=&level=4", 200).contains("\"depth\":4"), "置けるところの見込み");
        check(!get(port, "/api/think?moves=d3&level=0", 200).contains("depth"), "接待");
        check(get(port, "/api/play?moves=&at=a1", 400).contains("a1 には置けません"), "置けないところは断る");
        get(port, "/api/play?moves=d3&at=%3Cb%3E", 400);
        get(port, "/api/think?moves=" + "d3".repeat(61), 400);
        get(port, "/../check.sh", 404);
        server.stop(0);
        System.out.println(failed == 0 ? "全部通りました" : "だめでした");
        System.exit(failed == 0 ? 0 : 1);
    }
}
