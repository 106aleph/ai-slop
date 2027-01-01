package Slopdns::Name;
# 名前を扱う。日本語の名前は、Punycode（xn--…）にして運ぶ。
use v5.36;
use utf8;
use Exporter 'import';
our @EXPORT_OK = qw(to_ascii to_unicode);

# RFC 3492 の決まった数
use constant { BASE => 36, TMIN => 1, TMAX => 26, SKEW => 38, DAMP => 700, BIAS => 72, FIRST => 128 };
my @digits = ('a' .. 'z', 0 .. 9);

sub _adapt ($delta, $count, $first) {
    $delta = int($delta / ($first ? DAMP : 2));
    $delta += int($delta / $count);
    my $k = 0;
    while ($delta > ((BASE - TMIN) * TMAX) / 2) {
        $delta = int($delta / (BASE - TMIN));
        $k += BASE;
    }
    return $k + int((BASE - TMIN + 1) * $delta / ($delta + SKEW));
}

sub _threshold ($k, $bias) { return $k <= $bias ? TMIN : $k >= $bias + TMAX ? TMAX : $k - $bias }

sub _encode ($text) {
    my @codes = map { ord } split //, $text;
    my $out   = join '', grep { ord() < FIRST } split //, $text;
    my $basic = my $done = length $out;
    $out .= '-' if $basic;
    my ($n, $delta, $bias) = (FIRST, 0, BIAS);
    while ($done < @codes) {
        my ($next) = sort { $a <=> $b } grep { $_ >= $n } @codes;
        $delta += ($next - $n) * ($done + 1);
        $n = $next;
        for my $code (@codes) {
            $delta++ if $code < $n;
            next if $code != $n;
            my $q = $delta;
            for (my $k = BASE;; $k += BASE) {
                my $t = _threshold($k, $bias);
                last if $q < $t;
                $out .= $digits[$t + ($q - $t) % (BASE - $t)];
                $q = int(($q - $t) / (BASE - $t));
            }
            $out .= $digits[$q];
            $bias  = _adapt($delta, $done + 1, $done == $basic);
            $delta = 0;
            $done++;
        }
        $delta++;
        $n++;
    }
    return $out;
}

sub _decode ($text) {
    my ($basic, $rest) = $text =~ /\A(?:(.*)-)?([^-]*)\z/s;
    my @out = split //, $basic // '';
    my ($n, $i, $bias) = (FIRST, 0, BIAS);
    my @in = split //, $rest;
    while (@in) {
        my ($old, $w) = ($i, 1);
        for (my $k = BASE;; $k += BASE) {
            my $c = shift @in // return;
            my $digit = $c =~ /[a-z]/ ? ord($c) - 97 : $c =~ /[0-9]/ ? $c + 26 : return;
            $i += $digit * $w;
            my $t = _threshold($k, $bias);
            last if $digit < $t;
            $w *= BASE - $t;
            return if $w > 1e12;
        }
        $bias = _adapt($i - $old, @out + 1, $old == 0);
        $n += int($i / (@out + 1));
        $i %= @out + 1;
        return if $n > 0x10FFFF || ($n >= 0xD800 && $n < 0xE000);
        splice @out, $i++, 0, chr $n;
    }
    return join '', @out;
}

# 点で終わる、小文字の名前にそろえる
sub to_ascii ($name) {
    $name =~ tr/。．/../;
    return join('.', map { /[^\x00-\x7f]/ ? 'xn--' . _encode(lc) : lc } split /\./, $name) . '.';
}

sub to_unicode ($name) {
    return join '.', map { /\Axn--(.+)/ ? _decode($1) // $_ : $_ } split /\./, $name, -1;
}

1;
