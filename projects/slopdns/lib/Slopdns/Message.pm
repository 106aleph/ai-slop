package Slopdns::Message;
# DNS の 1 通を、バイトの並びと Perl のデータの間で変える。RFC 1035。
#
# 名前は、点で終わる小文字の ASCII。点そのものを含む名札など、変わったものは \ddd と書く。
use v5.36;
use utf8;
use Exporter 'import';
use Socket qw(inet_aton inet_ntoa inet_pton inet_ntop AF_INET6);
our @EXPORT_OK = qw(encode decode %TYPE %NAME %RCODE);

our %TYPE = (A => 1, NS => 2, CNAME => 5, SOA => 6, PTR => 12, MX => 15, TXT => 16, AAAA => 28, SRV => 33, OPT => 41, AXFR => 252, ANY => 255);
our %NAME = reverse %TYPE;
our %RCODE = (NOERROR => 0, FORMERR => 1, SERVFAIL => 2, NXDOMAIN => 3, NOTIMP => 4, REFUSED => 5);

# ---- 読む。壊れていたら die する ----

sub _name ($data, $at) {
    my ($name, $after, $limit, $total) = ('', undef, $at, 0);
    while (1) {
        die "名前が途中で終わっています\n" if $at >= length $data;
        my $size = ord substr $data, $at, 1;
        if (($size & 0xC0) == 0xC0) {
            die "名前が途中で終わっています\n" if $at + 2 > length $data;
            my $to = unpack('n', substr $data, $at, 2) & 0x3FFF;
            $after //= $at + 2;
            # 必ず前へ戻るものだけを許す。ぐるぐる回らないように
            die "名前が前を指していません\n" if $to >= $limit;
            $at = $limit = $to;
            next;
        }
        die "知らない名札です\n" if $size & 0xC0;
        $at++;
        last if !$size;
        die "名前が途中で終わっています\n" if $at + $size > length $data;
        die "名前が長すぎます\n" if ($total += $size + 1) > 254;
        $name .= lc(substr $data, $at, $size) =~ s/([^!-~]|[.\\])/sprintf '\\%03d', ord $1/ger . '.';
        $at += $size;
    }
    return ($name || '.', $after // $at);
}

sub _record ($data, $at) {
    (my $name, $at) = _name($data, $at);
    die "途中で終わっています\n" if $at + 10 > length $data;
    my ($type, $class, $ttl, $size) = unpack 'nnNn', substr $data, $at, 10;
    $at += 10;
    my $end = $at + $size;
    die "途中で終わっています\n" if $end > length $data;
    my $raw  = substr $data, $at, $size;
    my $kind = $NAME{$type} // "TYPE$type";
    my $one  = sub ($from) {
        my ($n, $to) = _name($data, $from);
        die "中身の長さが合いません\n" if $to > $end;
        return ($n, $to);
    };
    my $fixed = sub ($want) { die "中身の長さが合いません\n" if $size < $want };
    my $value;
    if ($kind eq 'A')       { die "中身の長さが合いません\n" if $size != 4; $value = inet_ntoa($raw) }
    elsif ($kind eq 'AAAA') { die "中身の長さが合いません\n" if $size != 16; $value = inet_ntop(AF_INET6, $raw) }
    elsif ($kind =~ /\A(?:NS|CNAME|PTR)\z/) { ($value) = $one->($at) }
    elsif ($kind eq 'MX')  { $fixed->(3); $value = [unpack('n', $raw), ($one->($at + 2))[0]] }
    elsif ($kind eq 'SRV') { $fixed->(7); $value = [unpack('nnn', $raw), ($one->($at + 6))[0]] }
    elsif ($kind eq 'SOA') {
        my ($server, $a) = $one->($at);
        my ($mail, $b) = $one->($a);
        die "中身の長さが合いません\n" if $b + 20 != $end;
        $value = [$server, $mail, unpack 'N5', substr $data, $b, 20];
    }
    elsif ($kind eq 'TXT') {
        my @parts;
        for (my $i = 0; $i < $size;) {
            my $n = ord substr $raw, $i, 1;
            die "中身の長さが合いません\n" if $i + 1 + $n > $size;
            push @parts, substr $raw, $i + 1, $n;
            $i += 1 + $n;
        }
        $value = \@parts;
    }
    else { $value = $raw }
    return ({ name => $name, type => $kind, class => $class, ttl => $ttl, value => $value }, $end);
}

sub decode ($data) {
    die "短すぎます\n" if length $data < 12;
    my ($id, $flags, @counts) = unpack 'n6', $data;
    my %m = (
        id => $id, response => $flags >> 15, opcode => $flags >> 11 & 15, authoritative => $flags >> 10 & 1, truncated => $flags >> 9 & 1,
        recurse => $flags >> 8 & 1, available => $flags >> 7 & 1, rcode => $flags & 15, question => [], answer => [], authority => [], additional => [],
    );
    my $at = 12;
    for (1 .. $counts[0]) {
        (my $name, $at) = _name($data, $at);
        die "途中で終わっています\n" if $at + 4 > length $data;
        my ($type, $class) = unpack 'nn', substr $data, $at, 4;
        push @{ $m{question} }, { name => $name, type => $NAME{$type} // "TYPE$type", class => $class };
        $at += 4;
    }
    for my $part (['answer', 1], ['authority', 2], ['additional', 3]) {
        for (1 .. $counts[$part->[1]]) {
            (my $record, $at) = _record($data, $at);
            push @{ $m{ $part->[0] } }, $record;
        }
    }
    return \%m;
}

# ---- 書く ----

sub _put_name ($out, $seen, $name, $compress = 1) {
    my @labels = grep { length } split /\./, $name;
    while (@labels) {
        my $rest = join '.', @labels;
        if ($compress && defined $seen->{$rest}) {
            $$out .= pack 'n', 0xC000 | $seen->{$rest};
            return;
        }
        $seen->{$rest} = length $$out if length $$out < 0x4000;
        my $label = shift(@labels) =~ s/\\(\d{3})/chr $1/ger;
        die "名札は 1 文字から 63 文字です: $rest\n" if length $label > 63;
        $$out .= chr(length $label) . $label;
    }
    $$out .= "\0";
    return;
}

sub _put_record ($out, $seen, $r) {
    my $type = $r->{type};
    _put_name($out, $seen, $r->{name});
    $$out .= pack 'nnN', $TYPE{$type} // $type =~ s/TYPE//r, $r->{class} // 1, $r->{ttl} // 0;
    my $start = length $$out;
    $$out .= "\0\0";
    my $v = $r->{value};
    if    ($type eq 'A')    { $$out .= inet_aton($v) }
    elsif ($type eq 'AAAA') { $$out .= inet_pton(AF_INET6, $v) }
    elsif ($type =~ /\A(?:NS|CNAME|PTR)\z/) { _put_name($out, $seen, $v) }
    elsif ($type eq 'MX')  { $$out .= pack 'n', $v->[0]; _put_name($out, $seen, $v->[1]) }
    elsif ($type eq 'SRV') { $$out .= pack 'nnn', @$v[0 .. 2]; _put_name($out, $seen, $v->[3], 0) }
    elsif ($type eq 'SOA') { _put_name($out, $seen, $_) for @$v[0, 1]; $$out .= pack 'N5', @$v[2 .. 6] }
    elsif ($type eq 'TXT') { $$out .= chr(length) . $_ for @$v }
    else                   { $$out .= $v }
    substr $$out, $start, 2, pack 'n', length($$out) - $start - 2;
    return;
}

# $limit に入らなければ、答えを減らして「続きがある」の印をつける。受け取った人は TCP で聞き直す
sub encode ($m, $limit = 65535) {
    my @opt = grep { $_->{type} eq 'OPT' } @{ $m->{additional} // [] };
    my $out = pack 'n6', $m->{id}, 0, scalar @{ $m->{question} // [] }, 0, 0, 0;
    my %seen;
    for my $q (@{ $m->{question} // [] }) {
        _put_name(\$out, \%seen, $q->{name});
        $out .= pack 'nn', $TYPE{ $q->{type} } // $q->{type} =~ s/TYPE//r, $q->{class} // 1;
    }
    my ($cut, @counts) = (0, 0, 0, 0);
    my $room = $limit - 11 * @opt;
    PART: for my $i (0 .. 2) {
        for my $r (@{ $m->{ (qw(answer authority additional))[$i] } // [] }) {
            next if $r->{type} eq 'OPT';
            my $before = length $out;
            my %copy   = %seen;
            _put_record(\$out, \%copy, $r);
            if (length $out > $room) {
                substr $out, $before, length($out) - $before, '';
                # おまけが入らないだけなら、印はいらない
                $cut = 1 if $i < 2;
                last PART;
            }
            %seen = %copy;
            $counts[$i]++;
        }
    }
    for (@opt) { _put_record(\$out, \%seen, $_); $counts[2]++ }
    my $flags = ($m->{response} // 0) << 15 | ($m->{opcode} // 0) << 11 | ($m->{authoritative} // 0) << 10 | ($cut || ($m->{truncated} // 0)) << 9
        | ($m->{recurse} // 0) << 8 | ($m->{available} // 0) << 7 | ($m->{rcode} // 0);
    substr $out, 2, 2, pack 'n', $flags;
    substr $out, 6, 6, pack 'n3', @counts;
    return $out;
}

1;
