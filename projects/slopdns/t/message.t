use v5.36;
use utf8;
use open qw(:std :encoding(UTF-8));
use FindBin;
use lib "$FindBin::Bin/../lib";
use Slopdns::Message qw(encode decode);
use Slopdns::Name qw(to_ascii to_unicode);
use Test::More;

is to_ascii('日本語.jp'), 'xn--wgv71a119e.jp.', '日本語の名前';
is to_ascii('Bücher.example'), 'xn--bcher-kva.example.', '英字まじり';
is to_unicode(to_ascii($_)), "$_.", $_ for 'たぶん.slop', '皇紀2687.slop', '🎉🎊.slop', '念のため、確認.a-b.slop';
is to_unicode('xn--a-.xn--99999999.slop.'), 'a.xn--99999999.slop.', '読めないものは、そのまま';

my $m = {
    id => 2687, response => 1, opcode => 0, authoritative => 1, truncated => 0, recurse => 1, available => 0, rcode => 0,
    question => [{ name => 'a.slop.', type => 'MX', class => 1 }],
    answer => [
        { name => 'a.slop.', type => 'MX',    class => 1, ttl => 5,  value => [10, 'mail.a.slop.'] },
        { name => 'a.slop.', type => 'TXT',   class => 1, ttl => 0,  value => ['x y', '', "\xff"] },
        { name => 'b.slop.', type => 'CNAME', class => 1, ttl => 1,  value => 'a.slop.' },
        { name => '_x.slop.', type => 'SRV',  class => 1, ttl => 1,  value => [1, 2, 3, 'a.slop.'] },
        { name => '\\046\\032.slop.', type => 'TYPE999', class => 1, ttl => 1, value => 'raw' },
    ],
    authority  => [{ name => 'slop.', type => 'SOA', class => 1, ttl => 9, value => ['ns.slop.', 'aleph.slop.', 1 .. 5] }],
    additional => [{ name => 'mail.a.slop.', type => 'A', class => 1, ttl => 5, value => '192.0.2.1' }, { name => 'mail.a.slop.', type => 'AAAA', class => 1, ttl => 5, value => '2001:db8::1' }],
};
my $data = encode($m);
is_deeply decode($data), $m, '書いて読むと、元に戻る';
ok length $data < 230, '同じ名前は縮める: ' . length $data;

my $small = decode(encode($m, 80));
ok $small->{truncated} && @{ $small->{answer} } < 5, '入らなければ、減らして印をつける';
ok length encode($m, $_) <= $_, "$_ バイトに収まる" for 30, 60, 100, 200;

# こわれたものを読ませても、止まらない・回り続けない
srand 2687;
local $SIG{ALRM} = sub { die '終わらない' };
alarm 60;
my $read = 0;
for (1 .. 20000) {
    my $broken = $data;
    substr $broken, int rand length $broken, 1, chr int rand 256 for 0 .. rand 6;
    $broken = substr $broken, 0, rand length $broken if rand() < .3;
    local $@;
    my $back = eval { decode($broken) };
    die $@ if !$back && $@ !~ /\n\z/ || $@ =~ / at .* line /;
    $read++ if $back && eval { encode($back); 1 };
}
alarm 0;
ok $read > 0, "こわした 20000 通のうち、$read 通は読めた";
ok !eval { decode("\0\1\0\0\0\1\0\0\0\0\0\0\xC0\x0C\0\1\0\1") }, '自分を指す名前';
ok !eval { encode({ id => 1, question => [{ name => ('a' x 64) . '.', type => 'A' }] }) }, '長すぎる名札';
done_testing;
