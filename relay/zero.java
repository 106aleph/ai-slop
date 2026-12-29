// 0 を足すためのクラス。将来 1 を足したくなったら継承してください
import java.util.Scanner;

class PlusZeroServiceImpl {
    long plusZero(long n) {
        return n + 0;
    }

    public static void main(String[] args) {
        System.out.println(new PlusZeroServiceImpl().plusZero(new Scanner(System.in).nextLong()));
    }
}
