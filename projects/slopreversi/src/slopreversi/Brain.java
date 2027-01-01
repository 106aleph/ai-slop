package slopreversi;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;

/** 先を読んで、いちばんよさそうな手を選ぶ。 */
public final class Brain {
    /** value は石の差の見込み（終わりまで読み切ったら exact が true で、本当の差）。 */
    public record Answer(int move, int value, int depth, boolean exact, long looked) {}

    /** 置けるところ 1 つずつの見込み。value は、そこに置いたときの石の差（今の番から見て）。 */
    public record Rate(int move, int value) {}

    /** rates は、よい順。置けるところがなければ空。 */
    public record Rates(List<Rate> rates, int depth, boolean exact) {
        public int value(int move) {
            return rates.stream().filter(rate -> rate.move() == move).findFirst().orElseThrow().value();
        }
    }

    private static final int WIN = 1_000_000;
    private static final int SIZE = 1 << 18;
    private static final long CORNERS = 0x8100000000000081L;
    /** 角の隣。角が空いているうちに置くと、角を取られやすい */
    private static final int[][] TRAPS = {{0, 1, 8, 9}, {7, 6, 15, 14}, {56, 57, 48, 49}, {63, 62, 55, 54}};
    private static final int[] WORTH = {
        30, -12, 0, -1, -1, 0, -12, 30,
        -12, -15, -3, -3, -3, -3, -15, -12,
        0, -3, 0, -1, -1, 0, -3, 0,
        -1, -3, -1, -1, -1, -1, -3, -1,
        -1, -3, -1, -1, -1, -1, -3, -1,
        0, -3, 0, -1, -1, 0, -3, 0,
        -12, -15, -3, -3, -3, -3, -15, -12,
        30, -12, 0, -1, -1, 0, -12, 30};
    /** 同じ値ずつまとめておくと、石の数を数えるだけで済む */
    private static final int[] KINDS = Arrays.stream(WORTH).distinct().toArray();
    private static final long[] PLACES = Arrays.stream(KINDS).mapToLong(kind -> {
        long bits = 0;
        for (int i = 0; i < 64; i++) {
            bits |= WORTH[i] == kind ? 1L << i : 0;
        }
        return bits;
    }).toArray();

    // 一度調べた盤を覚えておく表
    private final long[] mines = new long[SIZE];
    private final long[] yours = new long[SIZE];
    private final int[] values = new int[SIZE];
    private final byte[] depths = new byte[SIZE];
    private final byte[] bounds = new byte[SIZE];
    private final byte[] bests = new byte[SIZE];

    private long looked;
    private long deadline;

    private static final class TimeUp extends RuntimeException {
        private static final long serialVersionUID = 1L;

        TimeUp() {
            super(null, null, false, false);
        }
    }

    /** 制限時間まで、1 手ずつ深く読んでいく。置けるところがなければ move は -1。 */
    public Answer think(Board board, int maxDepth, long milliseconds) {
        looked = 0;
        deadline = System.nanoTime() + milliseconds * 1_000_000;
        // 前の対局の覚え書きは、読む深さの意味が違うことがあるので捨てる
        Arrays.fill(depths, (byte) -1);
        long moves = board.moves();
        if (moves == 0) {
            return new Answer(-1, 0, 0, false, 0);
        }
        int left = Long.bitCount(board.empty());
        Answer best = new Answer(Long.numberOfTrailingZeros(moves), 0, 0, false, 0);
        try {
            for (int depth = 1; depth <= Math.min(maxDepth, left); depth++) {
                // 終わりが近ければ、途中を飛ばして最後まで読む
                int reach = left <= 14 && maxDepth >= left && depth >= 6 ? left : depth;
                int value = search(board, reach, -WIN, WIN, false);
                boolean exact = reach >= left;
                best = new Answer(bests[slot(board)], stones(value, exact), reach, exact, looked);
                if (exact) {
                    break;
                }
            }
        } catch (TimeUp up) {
            // 読みかけの分は捨てて、最後に読み終えた答えを使う
        }
        return best;
    }

    /** 置けるところを全部、同じ深さまで読んで比べる。 */
    public Rates rate(Board board, int maxDepth, long milliseconds) {
        looked = 0;
        deadline = System.nanoTime() + milliseconds * 1_000_000;
        Arrays.fill(depths, (byte) -1);
        int left = Long.bitCount(board.empty());
        Rates best = new Rates(List.of(), 0, false);
        try {
            for (int depth = 1; depth <= Math.min(maxDepth, left); depth++) {
                int reach = left <= 14 && maxDepth >= left && depth >= 6 ? left : depth;
                boolean exact = reach >= left;
                List<Rate> rates = new ArrayList<>();
                for (long moves = board.moves(); moves != 0; moves &= moves - 1) {
                    int at = Long.numberOfTrailingZeros(moves);
                    rates.add(new Rate(at, stones(-search(board.play(at), reach - 1, -WIN, WIN, false), exact)));
                }
                rates.sort(Comparator.comparingInt(Rate::value).reversed());
                best = new Rates(List.copyOf(rates), reach, exact);
                if (exact) {
                    break;
                }
            }
        } catch (TimeUp up) {
            // 読み終えた深さまでで答える
        }
        return best;
    }

    /** 接待。相手がいちばん喜ぶ手を選ぶ。 */
    public int please(Board board) {
        return rate(board, Long.bitCount(board.empty()) > 10 ? 4 : 60, 2000).rates().getLast().move();
    }

    /** 中で使う大きさを、石の数に直す。途中で終わる盤は 1000 倍してある */
    private static int stones(int value, boolean exact) {
        return exact ? value : Math.abs(value) >= 1000 ? value / 1000 : Math.round(value / 10f);
    }

    private static int slot(Board b) {
        long h = (b.mine() * 0x9e3779b97f4a7c15L ^ b.yours()) * 0xbf58476d1ce4e5b9L;
        return (int) (h >>> 46);
    }

    private int search(Board b, int depth, int low, int high, boolean passed) {
        if ((++looked & 2047) == 0 && System.nanoTime() > deadline) {
            throw new TimeUp();
        }
        int left = Long.bitCount(b.empty());
        boolean toEnd = depth >= left;
        if (left == 0) {
            return b.lead();
        }
        if (depth <= 0) {
            return guess(b);
        }
        long moves = b.moves();
        if (moves == 0) {
            if (passed || b.pass().moves() == 0) {
                // 途中で終わったときは、見込みよりずっと大事な答えとして扱う
                return toEnd ? b.lead() : b.lead() * 1000;
            }
            return -search(b.pass(), depth, -high, -low, true);
        }
        int slot = slot(b);
        boolean known = mines[slot] == b.mine() && yours[slot] == b.yours() && depths[slot] >= 0;
        // 最後まで読んだ答え（石の差）と、途中までの見込みは単位が違うので、混ぜない
        if (known && depths[slot] >= depth && (depths[slot] >= left) == toEnd) {
            int value = values[slot];
            if (bounds[slot] == 0 || (bounds[slot] > 0 && value >= high) || (bounds[slot] < 0 && value <= low)) {
                return value;
            }
        }
        int first = known ? bests[slot] : -1;
        int best = -WIN * 2;
        int choice = -1;
        int floor = low;
        while (moves != 0) {
            int at = ordered(b, moves, first, depth);
            moves &= ~(1L << at);
            Board next = b.play(at);
            int value;
            if (choice < 0) {
                value = -search(next, depth - 1, -high, -floor, false);
            } else {
                // 2 つ目からは、超えるかどうかだけを先に調べる。超えたら、きちんと調べ直す
                value = -search(next, depth - 1, -floor - 1, -floor, false);
                if (value > floor && value < high) {
                    value = -search(next, depth - 1, -high, -floor, false);
                }
            }
            if (value > best) {
                best = value;
                choice = at;
                floor = Math.max(floor, value);
            }
            if (floor >= high) {
                break;
            }
        }
        mines[slot] = b.mine();
        yours[slot] = b.yours();
        values[slot] = best;
        depths[slot] = (byte) depth;
        bounds[slot] = (byte) (best >= high ? 1 : best <= low ? -1 : 0);
        bests[slot] = (byte) choice;
        return best;
    }

    /** 次に調べる手。角、相手の置けるところが減る手、の順。よい手から調べるほど、早く終わる */
    private static int ordered(Board b, long moves, int first, int depth) {
        if (first >= 0 && (moves & 1L << first) != 0) {
            return first;
        }
        int best = -1;
        int top = Integer.MIN_VALUE;
        for (long rest = moves; rest != 0; rest &= rest - 1) {
            int at = Long.numberOfTrailingZeros(rest);
            int score = WORTH[at];
            if (depth > 2) {
                Board next = b.play(at);
                score -= 6 * Long.bitCount(next.moves()) + 40 * Long.bitCount(next.moves() & CORNERS);
            }
            if (score > top) {
                top = score;
                best = at;
            }
        }
        return best;
    }

    /** 途中の盤のよさを、だいたいで見積もる。石の差の 10 倍くらいの大きさ。 */
    static int guess(Board b) {
        int mine = Long.bitCount(b.moves());
        int yours = Long.bitCount(b.pass().moves());
        if (mine == 0 && yours == 0) {
            return b.lead() * 1000;
        }
        int score = 8 * (mine - yours);
        for (int i = 0; i < KINDS.length; i++) {
            score += KINDS[i] * (Long.bitCount(b.mine() & PLACES[i]) - Long.bitCount(b.yours() & PLACES[i]));
        }
        // 角を取ったあとは、隣に置いても損ではない
        for (int[] trap : TRAPS) {
            long corner = 1L << trap[0];
            if (((b.mine() | b.yours()) & corner) != 0) {
                for (int i = 1; i < 4; i++) {
                    long bit = 1L << trap[i];
                    score += (b.mine() & bit) != 0 ? -WORTH[trap[i]] : (b.yours() & bit) != 0 ? WORTH[trap[i]] : 0;
                }
            }
        }
        // 空いているマスに触れている石は、あとで取られやすい
        long around = spread(b.empty());
        score -= 2 * (Long.bitCount(b.mine() & around) - Long.bitCount(b.yours() & around));
        return score;
    }

    private static long spread(long bits) {
        long side = bits | (bits & ~0x8080808080808080L) << 1 | (bits & ~0x0101010101010101L) >>> 1;
        return side | side << 8 | side >>> 8;
    }
}
