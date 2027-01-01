use v5.36;
use utf8;
use open qw(:std :encoding(UTF-8));
use FindBin;
use lib "$FindBin::Bin/../lib";
use IO::Socket::INET;
use Slopdns::Message qw(encode decode);
use Slopdns::Name qw(to_ascii);
use Slopdns::Server;
use Slopdns::Zone;
use Test::More;
use Time::HiRes qw(time sleep);

$SIG{ALRM} = sub { die '終わらない' };
alarm 60;
my @children;
END { my $code = $?; kill KILL => @children; $? = $code }
sub background ($work) {
    my $pid = fork // die;
    if (!$pid) { @children = (); alarm 60; $work->(); require POSIX; POSIX::_exit(0) }
    push @children, $pid;
    return;
}

# 上の DNS の役。聞かれた回数を答えに入れて返す。先に、にせの答えも送る
my $up = IO::Socket::INET->new(LocalAddr => '127.0.0.1', Proto => 'udp') or die;
background(sub {
    my ($count, $once) = (0, 0);
    while (my $from = $up->recv(my $data, 4096)) {
        my $m = decode($data);
        my $q = $m->{question}[0];
        $count++;
        next if $q->{name} eq 'silent.example.';
        next if $q->{name} eq 'second.example.' && !$once++;
        sleep 0.3 if $q->{name} eq 'slow.example.';
        my @answer = $q->{name} eq 'none.example.' ? () : ({ name => $q->{name}, type => 'A', ttl => $q->{name} eq 'short.example.' ? 1 : 100, value => "10.0.0.$count" });
        my %reply = (id => $m->{id}, response => 1, available => 1, recurse => 1, rcode => @answer ? 0 : 3, question => [$q], answer => \@answer,
            authority => @answer ? [] : [{ name => 'example.', type => 'SOA', ttl => 50, value => ['a.', 'b.', 1, 2, 3, 4, 60] }]);
        my @fake = ({ name => $q->{name}, type => 'A', ttl => 100, value => '6.6.6.6' });
        $up->send(encode({ %reply, id => $m->{id} ^ 1, rcode => 0, answer => \@fake }), 0, $from);
        $up->send(encode({ %reply, rcode => 0, question => [{ %$q, name => 'evil.example.' }], answer => \@fake }), 0, $from);
        $up->send(encode(\%reply), 0, $from);
    }
});
my $many = join '', map { "many A 10.1.0.$_\n" } 1 .. 200;
my $zone = Slopdns::Zone->parse("\$ORIGIN slop.\n@ SOA a b 1 2 3 4 5\nhere A 192.0.2.1\n$many");
my $port = 20000 + int rand 20000;
my $ready = Slopdns::Server->new(host => '127.0.0.1', port => $port, upstream => '127.0.0.1:' . $up->sockport, timeout => 1, zones => [$zone], block => { 'ads.example.' => 1 });
background(sub { $ready->run });

sub socket_to ($proto = 'udp') { return IO::Socket::INET->new(PeerAddr => '127.0.0.1', PeerPort => $port, Proto => $proto) // die $@ }
sub ask ($name, $type = 'A', %more) {
    my $s = socket_to();
    $s->send(encode({ id => 7, recurse => 1, question => [{ name => to_ascii($name), type => $type }], %more }));
    $s->recv(my $data, 4096);
    return decode($data);
}
sub first ($m) { return $m->{answer}[0]{value} // "なし($m->{rcode})" }

my $m = ask('here.slop');
is_deeply [first($m), $m->{authoritative}, $m->{id}], ['192.0.2.1', 1, 7], '自分の名前';
is first(ask('ads.example')), 'なし(3)', '止める名前';
is first(ask('x.y.ads.example')), 'なし(3)', '止める名前の下';
is first(ask('one.example')), '10.0.0.1', '上に聞く。にせの答えは取らない';
is first(ask('ONE.example')), '10.0.0.1', '2 回目は、覚えている';
is first(ask('two.example')), '10.0.0.2', '別の名前は、また聞く';
is first(ask('none.example')), 'なし(3)', 'ない名前';
is first(ask('none.example')), 'なし(3)', 'ないことも覚える';
is first(ask('short.example')), '10.0.0.4', 'すぐ忘れるもの';
ok ask('one.example')->{answer}[0]{ttl} <= 100, '残り時間';
sleep 1.2;
is first(ask('short.example')), '10.0.0.5', '時間がたてば、聞き直す';
ok ask('one.example')->{answer}[0]{ttl} < 100, '残り時間は減る';
is first(ask('one.example', 'A', recurse => 0)), 'なし(5)', '頼まれなければ、上には聞かない';

my @clients = map { socket_to() } 1 .. 20;
$_->send(encode({ id => 1, recurse => 1, question => [{ name => 'slow.example.', type => 'A' }] })) for @clients;
my $start = time;
is first(ask('here.slop')), '192.0.2.1', '待っている間も、ほかに答える';
ok time - $start < .25, '待たされない';
my %got;
for (@clients) { $_->recv(my $data, 4096); $got{ first(decode($data)) }++ }
is_deeply \%got, { '10.0.0.6' => 20 }, '同じことは、1 回だけ聞く';
is first(ask('second.example')), '10.0.0.8', '返事がなければ、もう 1 回聞く';
is first(ask('silent.example')), 'なし(2)', 'ずっと返事がなければ、あきらめる';

$m = ask('many.slop');
ok $m->{truncated} && @{ $m->{answer} } < 200, '多すぎれば、続きがあると言う';
ok @{ ask('many.slop', 'A', additional => [{ name => '.', type => 'OPT', class => 4096, value => '' }])->{answer} } > @{ $m->{answer} }, '大きく受け取れる人には、多めに';
my $tcp = socket_to('tcp');
my $wire = encode({ id => 9, question => [{ name => 'many.slop.', type => 'A' }] });
# 2 つの質問を、細切れにして送る
for my $byte (split //, (pack('n', length $wire) . $wire) x 2) { syswrite $tcp, $byte }
for (1, 2) {
    read $tcp, my $size, 2;
    read $tcp, my $data, unpack 'n', $size;
    is @{ decode($data)->{answer} }, 200, 'TCP なら全部';
}

is ask('slop', 'AXFR')->{rcode}, 5, '全部は、UDP では渡さない';
$wire = encode({ id => 9, question => [{ name => 'slop.', type => 'AXFR' }] });
syswrite $tcp, pack('n', length $wire) . $wire;
my @all;
while ((grep { $_->{type} eq 'SOA' } @all) < 2) {
    read $tcp, my $size, 2;
    read $tcp, my $data, unpack 'n', $size;
    push @all, @{ decode($data)->{answer} };
}
is @all, 203, '全部渡す。最初と最後に SOA';

my $s = socket_to();
$s->send($_) for '', 'x', "\0" x 11;
$s->send("\0\5\0\0\0\1\0\0\0\0\0\0\xC0\x0C\0\1\0\1");
$s->recv(my $data, 4096);
is decode($data)->{rcode}, 1, '読めないものには、読めないと言う';
$s->send(encode({ id => 1, response => 1, question => [{ name => 'here.slop.', type => 'A' }] }));
is first(ask('here.slop')), '192.0.2.1', '何を送られても、動いている';
done_testing;
