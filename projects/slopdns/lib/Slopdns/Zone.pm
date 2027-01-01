package Slopdns::Zone;
# 自分が答える名前の一覧（ゾーンファイル）を読み、聞かれたことに答える。
use v5.36;
use utf8;
use Encode qw(encode_utf8);
use Slopdns::Name qw(to_ascii to_unicode);
use Socket qw(inet_pton AF_INET AF_INET6);

sub load ($class, $path) {
    open my $file, '<:encoding(UTF-8)', $path or die "$path を開けません: $!\n";
    my $text = do { local $/; <$file> };
    return $class->parse($text, $path);
}

my %unit = (s => 1, m => 60, h => 3600, d => 86400, w => 604800);

sub _seconds ($text) {
    return $text if $text =~ /\A\d+\z/;
    return unless $text =~ /\A(?:\d+[smhdw])+\z/i;
    my $sum = 0;
    $sum += $1 * $unit{ lc $2 } while $text =~ /(\d+)([smhdw])/gi;
    return $sum;
}

sub parse ($class, $text, $path = 'ゾーン') {
    my $self = bless { names => {}, exists => {}, origin => undef }, $class;
    my ($origin, $ttl, $last, $line) = (undef, 3600, undef, 0);
    my $bad = sub ($why) { die "$path:$line: $why\n" };
    my ($words, $depth, $blank) = ([], 0, 0);
    my $full = sub ($name) {
        return $name eq '@' ? $origin // $bad->('先に $ORIGIN がいります') : $name =~ /[.。]\z/ ? to_ascii($name) : to_ascii($name) =~ s/\.\z//r . '.' . ($origin // $bad->('先に $ORIGIN がいります')) =~ s/\A\.\z//r;
    };
    for my $raw (split /\n/, $text, -1) {
        $line++;
        $blank = $raw =~ /\A[ \t]/ if !$depth;
        # 言葉に分ける。「"」の中の空白と ; は、そのまま。( ) の中は、次の行に続く
        while ($raw =~ /\G\s*(?:(;.*)|"((?:[^"\\]|\\.)*)"|([()])|([^\s;()"]+))/gc) {
            if    (defined $2) { my $quoted = $2; push @$words, \($quoted =~ s/\\(.)/$1/gr) }
            elsif (defined $3) { $depth += $3 eq '(' ? 1 : -1; $bad->('「)」が多すぎます') if $depth < 0 }
            elsif (defined $4) { push @$words, $4 }
        }
        $bad->('「"」が閉じていません') if $raw =~ /\G\s*\S/gc;
        next if $depth || !@$words;
        my @w = @$words;
        $words = [];
        if (!ref $w[0] && $w[0] eq '$ORIGIN') { $origin = to_ascii($w[1] // $bad->('名前がありません')); next }
        if (!ref $w[0] && $w[0] eq '$TTL')    { $ttl = _seconds($w[1] // '') // $bad->('時間がわかりません'); next }
        my $name = $blank ? $last // $bad->('名前がありません') : $full->(shift @w);
        $last = $name;
        my $time = $ttl;
        while (@w && !ref $w[0]) {
            if    (uc $w[0] eq 'IN') { shift @w }
            elsif (defined(my $s = _seconds($w[0]))) { $time = $s; shift @w }
            else                     { last }
        }
        my $type = uc(shift @w // $bad->('種類がありません'));
        my $count = { A => 1, AAAA => 1, NS => 1, CNAME => 1, PTR => 1, MX => 2, SRV => 4, SOA => 7 }->{$type};
        $bad->("「$type」は使えません") if !$count && $type ne 'TXT';
        $bad->("$type に書くものの数が合いません") if $count ? @w != $count : !@w;
        my $number = sub ($text, $max) { my $n = _seconds($text); $bad->("「$text」は、数のはずです") if !defined $n || $n > $max; return $n };
        my $value;
        if    ($type eq 'A')    { inet_pton(AF_INET,  $value = $w[0]) // $bad->("「$w[0]」は、IPv4 の番地ではありません") }
        elsif ($type eq 'AAAA') { inet_pton(AF_INET6, $value = $w[0]) // $bad->("「$w[0]」は、IPv6 の番地ではありません") }
        elsif ($type eq 'TXT')  {
            $value = [map { ref ? $$_ : $_ } @w];
            length encode_utf8($_) > 255 and $bad->('TXT の 1 つは、255 バイトまでです') for @$value;
        }
        elsif ($count == 1)    { $value = $full->($w[0]) }
        elsif ($type eq 'MX')  { $value = [$number->($w[0], 65535), $full->($w[1])] }
        elsif ($type eq 'SRV') { $value = [(map { $number->($_, 65535) } @w[0 .. 2]), $full->($w[3])] }
        else {
            $bad->('SOA が 2 つあります') if $self->{origin};
            $value = [$full->($w[0]), $full->($w[1]), map { $number->($_, 2**32 - 1) } @w[2 .. 6]];
            $self->{origin} = $name;
            $self->{soa} = { name => $name, type => 'SOA', ttl => $time, value => $value };
        }
        for my $label (split /\./, $name) { $bad->("名札「$label」が長すぎます（63 文字まで）") if length $label > 63 }
        my $here = $self->{names}{$name} //= {};
        $bad->('CNAME は、ほかのものと一緒に置けません') if $type eq 'CNAME' ? %$here : $here->{CNAME};
        push @{ $here->{$type} }, { name => $name, type => $type, ttl => $time, value => $value };
    }
    $line = '終わり';
    $bad->('「(」が閉じていません') if $depth;
    $bad->('SOA がありません') if !$self->{origin};
    for my $name (keys %{ $self->{names} }) {
        $bad->("「$name」は、「$self->{origin}」の外です") if !$self->covers($name);
        # a.b.slop. があれば、b.slop. も「ある」。中身がないだけ
        for (my $n = $name; $n ne $self->{origin}; $n =~ s/\A[^.]+\.//) { $self->{exists}{$n} = 1 }
    }
    $self->{exists}{ $self->{origin} } = 1;
    return $self;
}

sub covers ($self, $name) {
    return $name eq $self->{origin} || $self->{origin} eq '.' || substr($name, -length($self->{origin}) - 1) eq ".$self->{origin}";
}

# 読めはするが、たぶん間違いのところ。人が読む文で返す
sub doubts ($self) {
    my @found;
    my $names = $self->{names};
    my $say = sub ($name, $why) { push @found, to_unicode($name) . ": $why" };
    $say->($self->{origin}, 'NS がありません') if !$names->{ $self->{origin} }{NS};
    for my $name (sort keys %$names) {
        for my $record (map { @{ $names->{$name}{$_} // [] } } qw(CNAME NS MX SRV)) {
            my ($type, $to) = ($record->{type}, ref $record->{value} ? $record->{value}[-1] : $record->{value});
            next if !$self->covers($to);
            my $there = $to eq $name && $type eq 'CNAME' ? undef : $self->answer($to, 'A');
            my $shown = to_unicode($to);
            if    (!$there)                         { $say->($name, '自分を指す CNAME です') }
            elsif ($there->{rcode} eq 'NXDOMAIN')   { $say->($name, "$type の行き先「$shown」がありません") }
            elsif (my @alias = grep { $_->{type} eq 'CNAME' } @{ $there->{answer} }) {
                my $last = $alias[-1]{value};
                if    ($type ne 'CNAME') { $say->($name, "$type の行き先「$shown」が、別名です。本当の名前を書いてください") }
                elsif (grep { $_->{name} eq $last } @alias) { $say->($name, 'CNAME が、ぐるぐる回っています') }
            }
            elsif ($type ne 'CNAME' && !@{ $there->{answer} } && !@{ $self->answer($to, 'AAAA')->{answer} }) { $say->($name, "$type の行き先「$shown」に、番地がありません") }
        }
    }
    return @found;
}

# 名札に書いた式を計算する。( ) は使えない。文字として読むだけで、Perl には渡さない
sub _calculate ($text) {
    my @words = $text =~ /\G(\d{1,15}|[-+*x\/])/gc;
    return '読めない式です' if !@words || (pos($text) // 0) != length $text;
    my $number = sub { my $minus = @words && $words[0] eq '-' ? shift @words : ''; return @words && $words[0] =~ /\d/ ? ($minus ? -1 : 1) * shift @words : undef };
    my $product = sub {
        my $left = $number->() // return;
        while (@words && $words[0] =~ /[*x\/]/) {
            my $divide = shift(@words) eq '/';
            my $right = $number->() // return;
            return '割れません' if $divide && !$right;
            $left = $divide ? $left / $right : $left * $right;
        }
        return $left;
    };
    my $sum = $product->();
    while (defined $sum && $sum ne '割れません' && @words) {
        my $minus = shift(@words) eq '-';
        my $right = $product->();
        $sum = !defined $right || $right eq '割れません' ? $right : $minus ? $sum - $right : $sum + $right;
    }
    return $sum // '読めない式です';
}

my @luck = ('大吉。たぶん', '中吉。念のため、もう一度', '小吉。仕様です', '末吉。あとで直します', '凶。手元では大吉でした');

# TXT の中の {皇紀} などを、いまの値にする。$label は、* に当たったところ
sub _fill ($record, $now, $label) {
    return $record if $record->{type} ne 'TXT';
    my @t = gmtime($now + 9 * 3600);
    my %word = (
        '皇紀' => sub { $t[5] + 1900 + 660 }, '時刻' => sub { sprintf '%02d:%02d:%02d', @t[2, 1, 0] }, '日付' => sub { sprintf '%d/%02d/%02d', $t[5] + 2560, $t[4] + 1, $t[3] },
        '名前' => sub { to_unicode($label) }, '計算' => sub { _calculate($label) }, 'さいころ' => sub { 1 + int rand 6 }, 'おみくじ' => sub { $luck[rand @luck] },
    );
    my $names = join '|', keys %word;
    # 1 つは 255 バイトまで。入れたもので長くなったら、分ける
    return { %$record, value => [map { my $text = encode_utf8(s/\{($names)\}/$word{$1}->()/ger); length $text ? $text =~ /.{1,255}/gs : '' } @{ $record->{value} }] };
}

# 中身を全部、書いてあるまま。最初と最後に SOA を置く
sub everything ($self) {
    my @all = grep { $_->{type} ne 'SOA' } map { my $here = $self->{names}{$_}; map { @{ $here->{$_} } } sort keys %$here } sort keys %{ $self->{names} };
    return map { $_->{type} eq 'TXT' ? { %$_, value => [map { encode_utf8($_) } @{ $_->{value} }] } : $_ } $self->{soa}, @all, $self->{soa};
}

# 答え。[番号の名前, 答え, 権威, おまけ]
sub answer ($self, $name, $type, $now = time) {
    my @answer;
    my $nothing = sub ($code) {
        my $soa = $self->{soa};
        # ないことを覚えてもらう時間は、SOA の最後の数まで
        my $ttl = $soa->{ttl} < $soa->{value}[6] ? $soa->{ttl} : $soa->{value}[6];
        return { rcode => $code, answer => \@answer, authority => [{ %$soa, ttl => $ttl }], additional => [] };
    };
    my %seen;
    while (1) {
        my $here = $self->{names}{$name};
        my $label = '';
        if (!$self->{exists}{$name}) {
            # いちばん近い「ある」名前の、すぐ下の * を見る
            my $near = $name;
            $near =~ s/\A[^.]+\.// until $self->{exists}{$near};
            $here = $self->{names}{"*.$near"} // return $nothing->('NXDOMAIN');
            $label = substr $name, 0, -length($near) - 1;
        }
        $here //= {};
        my $own = sub ($r) { return { %{ _fill($r, $now, $label) }, name => $name } };
        if (my $alias = $type ne 'CNAME' && $type ne 'ANY' && $here->{CNAME}) {
            push @answer, $own->($alias->[0]);
            $seen{$name} = 1;
            $name = $alias->[0]{value};
            # 外の名前と、ぐるぐる回る名前は、ここまで
            return { rcode => 'NOERROR', answer => \@answer, authority => [], additional => [] } if $seen{$name} || !$self->covers($name);
            next;
        }
        my @found = map { $own->($_) } $type eq 'ANY' ? map { @{ $here->{$_} } } sort keys %$here : @{ $here->{$type} // [] };
        return $nothing->('NOERROR') if !@found;
        push @answer, @found;
        my %target = map { $_ => 1 } map { $_->{type} eq 'NS' ? $_->{value} : $_->{type} =~ /\A(?:MX|SRV)\z/ ? $_->{value}[-1] : () } @found;
        my @more = map { my $n = $_; map { @{ $self->{names}{$n}{$_} // [] } } qw(A AAAA) } sort keys %target;
        return { rcode => 'NOERROR', answer => \@answer, authority => [], additional => \@more };
    }
}

1;
