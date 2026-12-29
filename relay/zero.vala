// C に変換してから 0 を足す
void main () {
    int64 n = int64.parse (stdin.read_line ());
    stdout.printf ("%s\n", (n + 0).to_string ());
}
