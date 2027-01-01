use v5.36;
use utf8;
use open qw(:std :encoding(UTF-8));
use Encode qw(decode_utf8);
use FindBin;
use lib "$FindBin::Bin/../lib";
use Slopdns::Name qw(to_ascii);
use Slopdns::Zone;
use Test::More;

my $zone = Slopdns::Zone->load("$FindBin::Bin/../zones/slop.zone");
my $new_year = 1_798_729_200; # 2027-01-01 00:00 日本時間
sub look ($name, $type) {
    my $a = $zone->answer(to_ascii($name), $type, $new_year);
    return join ' ', $a->{rcode}, map { my $v = $_->{value}; "$_->{type}=" . decode_utf8(ref $v ? "@$v" : $v) } @{ $a->{answer} };
}
is look('ns1.slop', 'A'), 'NOERROR A=127.0.0.1', 'ふつうの答え';
is look('www.slop', 'AAAA'), 'NOERROR CNAME=ns1.slop. AAAA=::1', '別名をたどる';
is look('www.slop', 'CNAME'), 'NOERROR CNAME=ns1.slop.', '別名そのもの';
is look('皇紀.slop', 'TXT'), 'NOERROR TXT=いまは皇紀 2687 年です', '年が変わった瞬間';
is look('時刻.slop', 'TXT'), 'NOERROR TXT=2687/01/01 00:00:00', '時刻';
is look('ないよ.slop', 'A'), 'NXDOMAIN', 'ない名前';
is look('mail.slop', 'AAAA'), 'NOERROR', '名前はあるが、種類がない';
is look('_tcp.slop', 'A'), 'NOERROR', '途中の名前も、ある';
is look('a.b.たぶん.slop', 'A'), 'NOERROR A=192.0.2.87', '何でも受ける名前';
is look('たぶん.slop', 'A'), 'NOERROR', '* は、そのものには当たらない';
for (['12*3+4', 40], ['2-3*4', -10], ['-2*-3', 6], ['7/2', 3.5], ['1/0', '割れません'], ['0/1-1/0', '割れません'], ['1+', '読めない式です'], ['ls', '読めない式です'], ['1.5', '読めない式です'], ['3x4', 12]) {
    is look("$_->[0].計算.slop", 'TXT'), "NOERROR TXT=$_->[1]", "計算 $_->[0]";
}
is look('念のため.もう一度.おうむ.slop', 'TXT'), 'NOERROR TXT=念のため.もう一度、と言いましたか', '聞かれた名前';
like look('さいころ.slop', 'TXT'), qr/TXT=[1-6]\z/, 'さいころ';
like look('おみくじ.slop', 'TXT'), qr/吉|凶/, 'おみくじ';
my $long = Slopdns::Zone->parse("\$ORIGIN x.\n@ SOA a b 1 2 3 4 5\n* TXT \"{名前}{名前}{名前}\"\n@ TXT \"\"\n");
my $parts = $long->answer(('a' x 60 . '.') x 3 . 'x.', 'TXT')->{answer}[0]{value};
ok @$parts == 3 && !(grep { length > 255 } @$parts) && length(join '', @$parts) == 3 * 182, '長くなったら、分ける';
is_deeply $long->answer('x.', 'TXT')->{answer}[0]{value}, [''], '空の TXT';
my $a = $zone->answer('slop.', 'MX');
is $a->{additional}[0]{value}, '192.0.2.25', 'おまけに番地をつける';
is $zone->answer(to_ascii('x.たぶん.slop'), 'A')->{answer}[0]{name}, to_ascii('x.たぶん.slop'), '聞かれた名前で答える';
is $zone->answer('no.slop.', 'A')->{authority}[0]{ttl}, 300, 'ないことを覚える時間';
ok !$zone->covers('notslop.') && $zone->covers('a.slop.') && $zone->covers('slop.'), '自分の名前か';

my $head = "\$ORIGIN x.\n@ SOA a b 1 2 3 4 5\n";
my $loop = Slopdns::Zone->parse($head . "p CNAME q\nq CNAME p\n");
is @{ $loop->answer('p.x.', 'A')->{answer} }, 2, '回る別名でも、止まる';
is_deeply [$zone->doubts], [], '見本に、おかしなところはない';
my $odd = Slopdns::Zone->parse($head . "\@ NS gone\n\@ MX 10 also\nalso CNAME real\nreal A 1.2.3.4\np CNAME q\nq CNAME p\nself CNAME self\n_a._tcp SRV 0 0 1 text\ntext TXT x\nout CNAME example.com.\n");
is_deeply [$odd->doubts], [
    '_a._tcp.x.: SRV の行き先「text.x.」に、番地がありません', 'p.x.: CNAME が、ぐるぐる回っています', 'q.x.: CNAME が、ぐるぐる回っています', 'self.x.: 自分を指す CNAME です',
    'x.: NS の行き先「gone.x.」がありません', 'x.: MX の行き先「also.x.」が、別名です。本当の名前を書いてください',
], '読めるけれど、間違いのところ';
for (
    ["a A 1.2.3\n", qr/:3: 「1.2.3」は、IPv4/], ["a BAD x\n", qr/「BAD」は使えません/], ["a MX 10\n", qr/数が合いません/], ["a CNAME b\na A 1.2.3.4\n", qr/:4: CNAME は/],
    ["y. A 1.2.3.4\n", qr/の外です/], ["a TXT \"x\n", qr/閉じていません/], ["a TXT (x\n", qr/「\(」が閉じていません/], ["a TXT " . ('あ' x 86) . "\n", qr/255 バイト/], [('a' x 64) . " A 1.2.3.4\n", qr/長すぎます/],
) {
    my ($text, $want) = @$_;
    eval { Slopdns::Zone->parse($head . $text) };
    like $@, $want, 'まちがい: ' . substr($text, 0, 20) =~ s/\n/ /gr;
}
done_testing;
