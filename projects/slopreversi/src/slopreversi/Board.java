package slopreversi;

/** 盤。64 マスを 1 ビットずつ、自分の石と相手の石の 2 つの数で持つ。左上の a1 が 0 ビット目。 */
public record Board(long mine, long yours) {
    public static final Board START = new Board(1L << 28 | 1L << 35, 1L << 27 | 1L << 36);
    private static final long INNER = 0x7e7e7e7e7e7e7e7eL;
    private static final int[] STEPS = {1, 8, 7, 9};

    /** 自分の石を 1 マスずらしたものが、横の端をまたがないようにする。縦だけは、またぐ心配がない */
    private static long wall(int step) {
        return step == 8 ? -1L : INNER;
    }

    /** 置けるマス全部。 */
    public long moves() {
        long found = 0;
        for (int step : STEPS) {
            long other = yours & wall(step);
            long up = other & mine << step;
            long down = other & mine >>> step;
            for (int i = 0; i < 5; i++) {
                up |= other & up << step;
                down |= other & down >>> step;
            }
            found |= up << step | down >>> step;
        }
        return found & empty();
    }

    /** そこに置くと、ひっくり返る石。置けなければ 0。 */
    public long flips(int at) {
        long stone = 1L << at;
        if ((stone & empty()) == 0) {
            return 0;
        }
        long all = 0;
        for (int step : STEPS) {
            long other = yours & wall(step);
            long line = 0;
            long next = stone << step;
            while ((next & other) != 0) {
                line |= next;
                next <<= step;
            }
            all |= (next & mine) != 0 ? line : 0;
            line = 0;
            next = stone >>> step;
            while ((next & other) != 0) {
                line |= next;
                next >>>= step;
            }
            all |= (next & mine) != 0 ? line : 0;
        }
        return all;
    }

    /** 置いて、番を替えた盤。 */
    public Board play(int at) {
        long turned = flips(at);
        if (turned == 0) {
            throw new IllegalArgumentException(name(at) + " には置けません");
        }
        return new Board(yours ^ turned, mine | turned | 1L << at);
    }

    public Board pass() {
        return new Board(yours, mine);
    }

    public long empty() {
        return ~(mine | yours);
    }

    public boolean over() {
        return moves() == 0 && pass().moves() == 0;
    }

    /** 自分の石の数から、相手の石の数を引いたもの。 */
    public int lead() {
        return Long.bitCount(mine) - Long.bitCount(yours);
    }

    public static String name(int at) {
        return "" + (char) ('a' + at % 8) + (at / 8 + 1);
    }

    public static int parse(String name) {
        String text = name.strip().toLowerCase();
        if (!text.matches("[a-h][1-8]")) {
            throw new IllegalArgumentException("「" + name + "」は読めません。d3 のように書いてください");
        }
        return text.charAt(0) - 'a' + (text.charAt(1) - '1') * 8;
    }

    /** 黒が先手。black が true なら、今の番は黒。 */
    public String draw(boolean black) {
        StringBuilder out = new StringBuilder("  a b c d e f g h\n");
        long moves = moves();
        for (int y = 0; y < 8; y++) {
            out.append(y + 1);
            for (int x = 0; x < 8; x++) {
                long bit = 1L << (y * 8 + x);
                char c = (mine & bit) != 0 ? (black ? '●' : '○') : (yours & bit) != 0 ? (black ? '○' : '●') : (moves & bit) != 0 ? '*' : '.';
                out.append(' ').append(c);
            }
            out.append('\n');
        }
        return out.toString();
    }
}
