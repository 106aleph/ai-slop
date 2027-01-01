package Slopdns::Server;
# 聞かれるのを待って、答える。自分の名前でなければ、上の DNS に聞いて、覚えておく。
# 待っている間もほかの人に答えられるように、1 つの select で全部を見る。
use v5.36;
use utf8;
use IO::Select;
use IO::Socket::INET;
use List::Util qw(min max);
use Slopdns::Message qw(encode decode %RCODE);
use Time::HiRes qw(time);

sub new ($class, %options) {
    my $self = bless {
        zones => [], block => {}, upstream => undef, timeout => 2, cache_size => 10_000, log => sub { }, reload => undef, looked => 0, often => {},
        cache => {}, asking => {}, tcp => {}, count => { asked => 0, zone => 0, cache => 0, upstream => 0, blocked => 0 }, %options,
    }, $class;
    my %where = (LocalAddr => $self->{host}, LocalPort => $self->{port});
    $self->{udp} = IO::Socket::INET->new(%where, Proto => 'udp') or die "UDP で待てません: $@\n";
    $self->{listen} = IO::Socket::INET->new(%where, Proto => 'tcp', Listen => 64, ReuseAddr => 1) or die "TCP で待てません: $@\n";
    $self->{select} = IO::Select->new($self->{udp}, $self->{listen});
    return $self;
}

sub run ($self) {
    local $SIG{PIPE} = 'IGNORE';
    while (!$self->{stop}) {
        for my $socket ($self->{select}->can_read(0.2)) {
            if    ($socket == $self->{udp})             { $self->_udp }
            elsif ($socket == $self->{listen})          { $self->_accept }
            elsif (my $ask = $self->{asking}{$socket})  { $self->_heard($socket, $ask) }
            elsif ($self->{tcp}{$socket})               { $self->_tcp($socket) }
        }
        $self->_late;
    }
    return;
}

sub _udp ($self) {
    my $from = $self->{udp}->recv(my $data, 4096) // return;
    my $limit = 512;
    $self->_question($data, 0, sub ($m) {
        my ($opt) = grep { $_->{type} eq 'OPT' } @{ $m->{asked}{additional} // [] };
        # 大きく受け取れると言われても、途中で割れない大きさまでにする
        $limit = max(512, min(1232, $opt->{class})) if $opt;
        $self->{udp}->send(encode($m, $limit), 0, $from);
    });
    return;
}

sub _accept ($self) {
    my $client = $self->{listen}->accept or return;
    return close $client if keys %{ $self->{tcp} } >= 100;
    $client->blocking(0);
    $self->{tcp}{$client} = { socket => $client, in => '', until => time + 10 };
    $self->{select}->add($client);
    return;
}

sub _tcp ($self, $client) {
    my $c = $self->{tcp}{$client};
    my $got = sysread $client, $c->{in}, 65536, length $c->{in};
    return $self->_hang_up($client) if !$got;
    $c->{until} = time + 10;
    while (length $c->{in} >= 2 && length $c->{in} >= 2 + (my $size = unpack 'n', $c->{in})) {
        my $data = substr $c->{in}, 2, $size;
        substr $c->{in}, 0, 2 + $size, '';
        # 中身を全部渡すのは、自分のマシンの中だけ
        $self->_question($data, ($client->peerhost // '') =~ /\A127\./, sub ($m) {
            return if !$self->{tcp}{$client};
            my $out = encode($m);
            # 小さいので、1 回で書けるはず。書けない相手は切る
            $self->_hang_up($client) if (syswrite($client, pack('n', length $out) . $out) // 0) != 2 + length $out;
        });
        last if !$self->{tcp}{$client};
    }
    return;
}

sub _hang_up ($self, $client) {
    $self->{select}->remove($client);
    delete $self->{tcp}{$client};
    close $client;
    return;
}

sub _question ($self, $data, $whole, $reply) {
    my $m = eval { decode($data) };
    if (!$m) {
        # 読めなくても、番号がわかれば「読めない」と返す。答えには返事をしない
        $reply->({ id => unpack('n', $data), response => 1, rcode => $RCODE{FORMERR} }) if length $data >= 12 && !(ord(substr $data, 2, 1) & 0x80);
        return;
    }
    return if $m->{response};
    my $say = sub (%more) {
        my @opt = (grep { $_->{type} eq 'OPT' } @{ $m->{additional} }) ? ({ name => '.', type => 'OPT', class => 1232, ttl => 0, value => '' }) : ();
        $reply->({ asked => $m, id => $m->{id}, response => 1, opcode => $m->{opcode}, recurse => $m->{recurse}, available => $self->{upstream} ? 1 : 0, question => $m->{question},
            %more, rcode => $RCODE{ $more{rcode} // 'NOERROR' } // $more{rcode}, additional => [(grep { $_->{type} ne 'OPT' } @{ $more{additional} // [] }), @opt] });
    };
    return $say->(rcode => 'NOTIMP') if $m->{opcode};
    return $say->(rcode => 'FORMERR') if @{ $m->{question} } != 1;
    my $q = $m->{question}[0];
    return $say->(rcode => 'REFUSED') if $q->{class} != 1;
    $self->{count}{asked}++;
    $self->{often}{ $q->{name} }++ if $self->{often}{ $q->{name} } || keys %{ $self->{often} } < 10_000;
    my ($zone) = sort { length $b->{origin} <=> length $a->{origin} } grep { $_->covers($q->{name}) } @{ $self->{zones} };
    if ($q->{type} eq 'AXFR') {
        return $say->(rcode => 'REFUSED') if !$whole || !$zone || $zone->{origin} ne $q->{name};
        $self->{count}{zone}++;
        $self->{log}->($q, '全部渡した');
        my @all = $zone->everything;
        $say->(answer => [splice @all, 0, 50], authoritative => 1) while @all;
        return;
    }
    if ($zone) {
        $self->{count}{zone}++;
        $self->{log}->($q, '自分');
        return $say->(%{ $zone->answer($q->{name}, $q->{type}) }, authoritative => 1);
    }
    # 止める名前は、その下の名前も全部止める
    for (my $n = $q->{name}; $n =~ /\./ && $n ne '.'; $n =~ s/\A[^.]+\.//) {
        next if !$self->{block}{$n};
        $self->{count}{blocked}++;
        $self->{log}->($q, '止めた');
        return $say->(rcode => 'NXDOMAIN');
    }
    return $say->(rcode => 'REFUSED') if !$self->{upstream} || !$m->{recurse};
    my $key = "$q->{name} $q->{type}";
    if (my $old = $self->{cache}{$key}) {
        my $age = time - $old->{at};
        if ($age < $old->{ttl}) {
            $self->{count}{cache}++;
            $self->{log}->($q, '覚えていた');
            # 覚えている間に、残りの時間は減っていく
            return $say->(rcode => $old->{m}{rcode}, map { my $part = $_; $part => [map { { %$_, ttl => int max(0, $_->{ttl} - $age) } } grep { $_->{type} ne 'OPT' } @{ $old->{m}{$part} }] } qw(answer authority additional));
        }
        delete $self->{cache}{$key};
    }
    # 同じことをもう聞いている最中なら、その答えを一緒に待つ
    for my $ask (values %{ $self->{asking} }) {
        return push @{ $ask->{waiting} }, $say if $ask->{key} eq $key;
    }
    return $say->(rcode => 'SERVFAIL') if keys %{ $self->{asking} } >= 500;
    $self->_ask({ key => $key, q => $q, waiting => [$say], tries => 0 });
    return;
}

# 上に聞く。にせの答えを当てられにくいように、毎回ちがう番号と、ちがう出口を使う
sub _ask ($self, $ask) {
    $ask->{tries}++;
    $ask->{until} = time + $self->{timeout};
    open my $random, '<:raw', '/dev/urandom' or die "/dev/urandom を開けません: $!\n";
    read $random, my $bytes, 2;
    $ask->{id} = unpack 'n', $bytes;
    my $socket = IO::Socket::INET->new(PeerAddr => $self->{upstream}, PeerPort => 53, Proto => 'udp');
    if (!$socket) { $_->(rcode => 'SERVFAIL') for @{ $ask->{waiting} }; return }
    $self->{asking}{$socket} = $ask;
    $ask->{socket} = $socket;
    $self->{select}->add($socket);
    $socket->send(encode({ id => $ask->{id}, recurse => 1, question => [$ask->{q}], additional => [{ name => '.', type => 'OPT', class => 1232, ttl => 0, value => '' }] }));
    return;
}

sub _forget ($self, $socket) {
    $self->{select}->remove($socket);
    delete $self->{asking}{$socket};
    close $socket;
    return;
}

sub _heard ($self, $socket, $ask) {
    my $ok = defined $socket->recv(my $data, 65535);
    my $m = $ok ? eval { decode($data) } : undef;
    # 番号と、聞いたことが同じでなければ、知らない人の答え。待ち続ける
    return if !$m || !$m->{response} || $m->{id} != $ask->{id} || @{ $m->{question} } != 1 || "$m->{question}[0]{name} $m->{question}[0]{type}" ne $ask->{key};
    $self->_forget($socket);
    $self->{count}{upstream}++;
    $self->{log}->($ask->{q}, '上に聞いた');
    if (!$m->{truncated} && ($m->{rcode} == 0 || $m->{rcode} == 3)) {
        my @soa = grep { $_->{type} eq 'SOA' } @{ $m->{authority} };
        # 答えがないときは、SOA の言う時間だけ、ないことを覚える
        my $ttl = @{ $m->{answer} } ? min(map { $_->{ttl} } @{ $m->{answer} }) : @soa ? min($soa[0]{ttl}, $soa[0]{value}[6]) : 0;
        if ($ttl > 0) {
            $self->{cache} = {} if keys %{ $self->{cache} } >= $self->{cache_size};
            $self->{cache}{ $ask->{key} } = { at => time, ttl => min($ttl, 86400), m => $m };
        }
    }
    $_->(rcode => $m->{rcode}, truncated => $m->{truncated}, map { $_ => $m->{$_} } qw(answer authority additional)) for @{ $ask->{waiting} };
    return;
}

sub _late ($self) {
    if ($self->{reload} && time - $self->{looked} >= 1) {
        $self->{looked} = time;
        my $fresh = $self->{reload}->();
        $self->{zones} = $fresh if $fresh;
    }
    for my $ask (values %{ $self->{asking} }) {
        next if time < $ask->{until};
        $self->_forget($ask->{socket});
        if ($ask->{tries} < 2) { $self->_ask($ask) }
        else                   { $_->(rcode => 'SERVFAIL') for @{ $ask->{waiting} } }
    }
    $_->{until} < time and $self->_hang_up($_->{socket}) for values %{ $self->{tcp} };
    return;
}

1;
