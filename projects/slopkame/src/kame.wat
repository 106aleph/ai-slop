;; 後ろに動詞が来る、お絵かきの言語。WebAssembly を、手で書いた。
;; 文を読んで、番号の列に直し（$compile）、それを 1 つずつ実行する（$run）。
;;
;; メモリーの使い方（番地）
;;       0  もとからある言葉の表（名前、0、番号、の繰り返し）
;;    4096  辞書。1 語は [前の語 4][長さ 4][番号 4][行き先 4][名前…]
;;   65536  打たれた文（64 KB まで）
;;  131072  数の山
;;  135168  戻り先の山
;;  151552  くりかえしの山 [残り 8][何回め 8]
;;  155648  カメの山 [x 8][y 8][向き 8][色 8][太さ 8]
;;  196608  組み立て中の、もし や かい の山 [種類 4][番地 4]
;;  200704  「いう」で言った数
;;  262144  直した番号の列。1 つは [番号 4][文の中の場所 4]、そのあとに数 8 か、行き先 4
;; 1048576  かいた線 [x0 4][y0 4][x1 4][y1 4][色 4][太さ 4]
(module
  (memory (export "memory") 48)
  (global $text i32 (i32.const 65536))
  (global $code i32 (i32.const 262144))
  (global $codeEnd i32 (i32.const 1048000))
  (global $maxLines i32 (i32.const 80000))

  ;; 番号は、$run の中の順番と同じ
  (data (i32.const 0)
    "すすむ\00\01" "みぎ\00\02" "ひだり\00\03" "ペンをあげる\00\04" "ペンをおろす\00\05" "いろ\00\06" "くろ\00\07" "ふとさ\00\08"
    "おぼえる\00\09" "もどる\00\0a" "まんなか\00\0b" "たす\00\0c" "ひく\00\0d" "かける\00\0e" "わる\00\0f" "あまり\00\10"
    "より大きい\00\11" "より小さい\00\12" "と同じ\00\13" "おなじもの\00\14" "すてる\00\15" "いれかえる\00\16" "ひとつ下\00\17"
    "さいころ\00\18" "なんかいめ\00\19" "いう\00\1a" "ルート\00\1b" "サイン\00\1c"
    "かい\00\28" "くりかえす\00\29" "もし\00\2a" "でなければ\00\2b" "ここまで\00\2c" "ことば\00\2d" "おわり\00\2e" "\00")

  (global $words (mut i32) (i32.const 0))    ;; いちばん新しい語
  (global $free (mut i32) (i32.const 4096))  ;; 辞書の空き
  (global $base (mut i32) (i32.const 0))     ;; もとからある語だけのときの $words
  (global $baseFree (mut i32) (i32.const 0))
  (global $here (mut i32) (i32.const 0))     ;; 次に書く番号の場所
  (global $ctl (mut i32) (i32.const 196608))
  (global $tokenAt (mut i32) (i32.const 0))
  (global $tokenLen (mut i32) (i32.const 0))

  ;; まちがいの種類と、文の中の場所。0 なら、まちがいなし
  (global $error (export "error") (mut i32) (i32.const 0))
  (global $errorAt (export "errorAt") (mut i32) (i32.const 0))
  (global $errorLen (export "errorLen") (mut i32) (i32.const 0))
  (global $lines (export "lines") (mut i32) (i32.const 0))
  (global $said (export "said") (mut i32) (i32.const 0))
  (global $left (export "left") (mut i32) (i32.const 0)) ;; 終わったとき、山に残った数

  (global $x (export "x") (mut f64) (f64.const 0))
  (global $y (export "y") (mut f64) (f64.const 0))
  (global $head (export "head") (mut f64) (f64.const 0))
  (global $color (mut f64) (f64.const -1))
  (global $wide (mut f64) (f64.const 2))
  (global $pen (mut i32) (i32.const 1))
  (global $sp (mut i32) (i32.const 131072))
  (global $dice (mut i32) (i32.const 2687))

  (func $fail (param $why i32) (param $at i32) (param $len i32)
    (if (i32.eqz (global.get $error)) (then
      (global.set $error (local.get $why))
      (global.set $errorAt (local.get $at))
      (global.set $errorLen (local.get $len)))))

  ;; サイン。度で受けとり、-90 から 90 に折りたたんで、足し算とかけ算だけで求める
  (func $sin (export "sin") (param $d f64) (result f64) (local $s f64)
    (local.set $d (f64.sub (local.get $d) (f64.mul (f64.const 360) (f64.nearest (f64.div (local.get $d) (f64.const 360))))))
    (if (f64.gt (local.get $d) (f64.const 90)) (then (local.set $d (f64.sub (f64.const 180) (local.get $d)))))
    (if (f64.lt (local.get $d) (f64.const -90)) (then (local.set $d (f64.sub (f64.const -180) (local.get $d)))))
    (local.set $d (f64.mul (local.get $d) (f64.const 0.017453292519943295)))
    (local.set $s (f64.mul (local.get $d) (local.get $d)))
    (f64.mul (local.get $d)
      (f64.add (f64.const 1) (f64.mul (local.get $s)
      (f64.add (f64.const -0.16666666666666666) (f64.mul (local.get $s)
      (f64.add (f64.const 0.008333333333333333) (f64.mul (local.get $s)
      (f64.add (f64.const -0.0001984126984126984) (f64.mul (local.get $s)
      (f64.add (f64.const 0.0000027557319223985893) (f64.mul (local.get $s)
      (f64.add (f64.const -2.505210838544172e-8) (f64.mul (local.get $s)
      (f64.const 1.6059043836821613e-10)))))))))))))))

  (func $same (param $a i32) (param $b i32) (param $n i32) (result i32)
    (block $no
      (loop $next
        (if (i32.eqz (local.get $n)) (then (return (i32.const 1))))
        (local.set $n (i32.sub (local.get $n) (i32.const 1)))
        (br_if $no (i32.ne (i32.load8_u (i32.add (local.get $a) (local.get $n))) (i32.load8_u (i32.add (local.get $b) (local.get $n)))))
        (br $next)))
    (i32.const 0))

  ;; 辞書に足す
  (func $define (param $name i32) (param $len i32) (param $op i32) (param $to i32) (local $e i32)
    (local.set $e (global.get $free))
    (if (i32.gt_u (i32.add (local.get $e) (i32.add (local.get $len) (i32.const 32))) (global.get $text)) (then
      (call $fail (i32.const 9) (global.get $tokenAt) (global.get $tokenLen))
      (return)))
    (i32.store (local.get $e) (global.get $words))
    (i32.store offset=4 (local.get $e) (local.get $len))
    (i32.store offset=8 (local.get $e) (local.get $op))
    (i32.store offset=12 (local.get $e) (local.get $to))
    (memory.copy (i32.add (local.get $e) (i32.const 16)) (local.get $name) (local.get $len))
    (global.set $words (local.get $e))
    ;; 4 の倍数にそろえる
    (global.set $free (i32.and (i32.add (i32.add (local.get $e) (local.get $len)) (i32.const 19)) (i32.const -4))))

  ;; 新しい語から順に探す。なければ 0
  (func $find (param $name i32) (param $len i32) (result i32) (local $e i32)
    (local.set $e (global.get $words))
    (block $end
      (loop $next
        (br_if $end (i32.eqz (local.get $e)))
        (if (i32.eq (i32.load offset=4 (local.get $e)) (local.get $len)) (then
          (br_if $end (call $same (i32.add (local.get $e) (i32.const 16)) (local.get $name) (local.get $len)))))
        (local.set $e (i32.load (local.get $e)))
        (br $next)))
    (local.get $e))

  (func $setup (local $at i32) (local $end i32)
    (loop $next
      (if (i32.load8_u (local.get $at)) (then
        (local.set $end (local.get $at))
        (loop $name
          (local.set $end (i32.add (local.get $end) (i32.const 1)))
          (br_if $name (i32.load8_u (local.get $end))))
        (call $define (local.get $at) (i32.sub (local.get $end) (local.get $at)) (i32.load8_u offset=1 (local.get $end)) (i32.const 0))
        (local.set $at (i32.add (local.get $end) (i32.const 2)))
        (br $next))))
    (global.set $base (global.get $words))
    (global.set $baseFree (global.get $free)))
  (start $setup)

  ;; その場所が空白なら、その長さ。全角の空白は 3 バイト
  (func $blank (param $at i32) (result i32) (local $c i32)
    (local.set $c (i32.load8_u (local.get $at)))
    (if (i32.and (i32.le_u (local.get $c) (i32.const 32)) (i32.ne (local.get $c) (i32.const 0))) (then (return (i32.const 1))))
    (if (i32.eq (i32.and (i32.load (local.get $at)) (i32.const 0xffffff)) (i32.const 0x8080e3)) (then (return (i32.const 3))))
    (i32.const 0))

  ;; 次の言葉を切り出す。文の終わりなら 0
  (func $token (param $at i32) (result i32) (local $n i32)
    (loop $skip
      (if (local.tee $n (call $blank (local.get $at))) (then
        (local.set $at (i32.add (local.get $at) (local.get $n)))
        (br $skip)))
      ;; ※ から行の終わりまでは、読まない
      (if (i32.eq (i32.and (i32.load (local.get $at)) (i32.const 0xffffff)) (i32.const 0xbb80e2)) (then
        (loop $line
          (local.set $at (i32.add (local.get $at) (i32.const 1)))
          (br_if $line (i32.and (i32.ne (i32.load8_u (local.get $at)) (i32.const 10)) (i32.ne (i32.load8_u (local.get $at)) (i32.const 0)))))
        (br $skip))))
    (global.set $tokenAt (local.get $at))
    (block $end
      (loop $more
        (br_if $end (i32.eqz (i32.load8_u (local.get $at))))
        (br_if $end (call $blank (local.get $at)))
        (local.set $at (i32.add (local.get $at) (i32.const 1)))
        (br $more)))
    (global.set $tokenLen (i32.sub (local.get $at) (global.get $tokenAt)))
    (i32.ne (global.get $tokenLen) (i32.const 0)))

  ;; 数として読む。読めなければ NaN
  (func $number (param $at i32) (param $len i32) (result f64)
    (local $end i32) (local $sum f64) (local $sign f64) (local $unit f64) (local $c i32) (local $any i32)
    (local.set $sign (f64.const 1))
    (local.set $end (i32.add (local.get $at) (local.get $len)))
    (if (i32.eq (i32.load8_u (local.get $at)) (i32.const 45)) (then
      (local.set $sign (f64.const -1))
      (local.set $at (i32.add (local.get $at) (i32.const 1)))))
    (loop $next
      (if (i32.lt_u (local.get $at) (local.get $end)) (then
        (local.set $c (i32.load8_u (local.get $at)))
        (local.set $at (i32.add (local.get $at) (i32.const 1)))
        (if (i32.and (i32.eq (local.get $c) (i32.const 46)) (f64.eq (local.get $unit) (f64.const 0)))
          (then (local.set $unit (f64.const 1)))
          (else
            (local.set $c (i32.sub (local.get $c) (i32.const 48)))
            (if (i32.gt_u (local.get $c) (i32.const 9)) (then (return (f64.const nan))))
            (local.set $any (i32.const 1))
            (local.set $sum (f64.add (f64.mul (local.get $sum) (f64.const 10)) (f64.convert_i32_u (local.get $c))))
            (local.set $unit (f64.mul (local.get $unit) (f64.const 10)))))
        (br $next))))
    (if (i32.eqz (local.get $any)) (then (return (f64.const nan))))
    (if (f64.gt (local.get $unit) (f64.const 0)) (then (local.set $sum (f64.div (local.get $sum) (local.get $unit)))))
    (f64.mul (local.get $sum) (local.get $sign)))

  ;; 番号を 1 つ書く
  (func $emit (param $op i32)
    (if (i32.gt_u (global.get $here) (global.get $codeEnd)) (then
      (call $fail (i32.const 9) (global.get $tokenAt) (global.get $tokenLen))
      (return)))
    (i32.store (global.get $here) (local.get $op))
    (i32.store offset=4 (global.get $here) (i32.or (i32.shl (i32.sub (global.get $tokenAt) (global.get $text)) (i32.const 8)) (select (i32.const 255) (global.get $tokenLen) (i32.gt_u (global.get $tokenLen) (i32.const 255)))))
    (global.set $here (i32.add (global.get $here) (i32.const 8))))

  ;; 行き先を 1 つ書く。まだ決まっていなければ 0 にしておいて、あとで埋める
  (func $aim (param $to i32)
    (i32.store (global.get $here) (local.get $to))
    (global.set $here (i32.add (global.get $here) (i32.const 4))))

  (func $open (param $kind i32) (param $at i32)
    (if (i32.ge_u (global.get $ctl) (i32.const 200000)) (then
      (call $fail (i32.const 9) (global.get $tokenAt) (global.get $tokenLen))
      (return)))
    (i32.store (global.get $ctl) (local.get $kind))
    (i32.store offset=4 (global.get $ctl) (local.get $at))
    (i32.store offset=8 (global.get $ctl) (global.get $tokenAt))
    (i32.store offset=12 (global.get $ctl) (global.get $tokenLen))
    (global.set $ctl (i32.add (global.get $ctl) (i32.const 16))))

  ;; いちばん内側の、始まりの言葉を閉じる。種類が合わなければ、まちがい
  (func $close (param $kind i32) (result i32)
    (if (i32.eq (global.get $ctl) (i32.const 196608)) (then
      (call $fail (i32.const 3) (global.get $tokenAt) (global.get $tokenLen))
      (return (i32.const 0))))
    (if (i32.ne (i32.load (i32.sub (global.get $ctl) (i32.const 16))) (local.get $kind)) (then
      (call $fail (i32.const 3) (global.get $tokenAt) (global.get $tokenLen))
      (return (i32.const 0))))
    (global.set $ctl (i32.sub (global.get $ctl) (i32.const 16)))
    (i32.load offset=4 (global.get $ctl)))

  (func $compile (local $at i32) (local $e i32) (local $op i32) (local $n f64) (local $was i32)
    (local.set $at (global.get $text))
    (loop $next
      (br_if 1 (global.get $error))
      (if (call $token (local.get $at)) (then
        (local.set $at (i32.add (global.get $tokenAt) (global.get $tokenLen)))
        (local.set $n (call $number (global.get $tokenAt) (global.get $tokenLen)))
        (if (f64.eq (local.get $n) (local.get $n)) (then
          (call $emit (i32.const 30))
          (f64.store (global.get $here) (local.get $n))
          (global.set $here (i32.add (global.get $here) (i32.const 8)))
          (br $next)))
        (local.set $e (call $find (global.get $tokenAt) (global.get $tokenLen)))
        (if (i32.eqz (local.get $e)) (then
          (call $fail (i32.const 1) (global.get $tokenAt) (global.get $tokenLen))
          (return)))
        (local.set $op (i32.load offset=8 (local.get $e)))
        ;; 自分で作った言葉
        (if (i32.eq (local.get $op) (i32.const 31)) (then
          (call $emit (i32.const 31))
          (call $aim (i32.load offset=12 (local.get $e)))
          (br $next)))
        (if (i32.lt_u (local.get $op) (i32.const 40)) (then
          (call $emit (local.get $op))
          (br $next)))
        (if (i32.eq (local.get $op) (i32.const 40)) (then ;; かい
          (call $emit (i32.const 32))
          (call $open (i32.const 1) (global.get $here))
          (call $aim (i32.const 0))))
        (if (i32.eq (local.get $op) (i32.const 41)) (then ;; くりかえす
          (local.set $was (call $close (i32.const 1)))
          (if (local.get $was) (then
            (call $emit (i32.const 33))
            (call $aim (i32.add (local.get $was) (i32.const 4)))
            (i32.store (local.get $was) (global.get $here))))))
        (if (i32.eq (local.get $op) (i32.const 42)) (then ;; もし
          (call $emit (i32.const 34))
          (call $open (i32.const 2) (global.get $here))
          (call $aim (i32.const 0))))
        (if (i32.eq (local.get $op) (i32.const 43)) (then ;; でなければ
          (local.set $was (call $close (i32.const 2)))
          (if (local.get $was) (then
            (call $emit (i32.const 35))
            (call $open (i32.const 2) (global.get $here))
            (call $aim (i32.const 0))
            (i32.store (local.get $was) (global.get $here))))))
        (if (i32.eq (local.get $op) (i32.const 44)) (then ;; ここまで
          (local.set $was (call $close (i32.const 2)))
          (if (local.get $was) (then (i32.store (local.get $was) (global.get $here))))))
        (if (i32.eq (local.get $op) (i32.const 45)) (then ;; ことば。ふだんは、中身を飛びこす
          (if (i32.ne (global.get $ctl) (i32.const 196608)) (then
            (call $fail (i32.const 3) (global.get $tokenAt) (global.get $tokenLen))
            (return)))
          (call $emit (i32.const 35))
          (call $open (i32.const 3) (global.get $here))
          (call $aim (i32.const 0))
          (if (i32.eqz (call $token (local.get $at))) (then
            (call $fail (i32.const 4) (i32.sub (local.get $at) (i32.const 9)) (i32.const 9))
            (return)))
          (local.set $at (i32.add (global.get $tokenAt) (global.get $tokenLen)))
          (local.set $n (call $number (global.get $tokenAt) (global.get $tokenLen)))
          (if (f64.eq (local.get $n) (local.get $n)) (then
            (call $fail (i32.const 4) (global.get $tokenAt) (global.get $tokenLen))
            (return)))
          ;; もとからある言葉は、作り直せない。もし などをつぶすと、あとの文が読めなくなる
          (local.set $e (call $find (global.get $tokenAt) (global.get $tokenLen)))
          (if (local.get $e) (then (if (i32.ne (i32.load offset=8 (local.get $e)) (i32.const 31)) (then
            (call $fail (i32.const 4) (global.get $tokenAt) (global.get $tokenLen))
            (return)))))
          (call $define (global.get $tokenAt) (global.get $tokenLen) (i32.const 31) (global.get $here))))
        (if (i32.eq (local.get $op) (i32.const 46)) (then ;; おわり
          (local.set $was (call $close (i32.const 3)))
          (if (local.get $was) (then
            (call $emit (i32.const 36))
            (i32.store (local.get $was) (global.get $here))))))
        (br $next))))
    (if (i32.ne (global.get $ctl) (i32.const 196608)) (then
      (call $fail (i32.const 2) (i32.load (i32.sub (global.get $ctl) (i32.const 8))) (i32.load (i32.sub (global.get $ctl) (i32.const 4))))))
    (call $emit (i32.const 0)))

  (func $push (param $v f64)
    (if (i32.ge_u (global.get $sp) (i32.const 135168)) (then
      (call $fail (i32.const 6) (i32.const 0) (i32.const 0))
      (return)))
    (f64.store (global.get $sp) (local.get $v))
    (global.set $sp (i32.add (global.get $sp) (i32.const 8))))

  (func $pop (result f64)
    (if (i32.le_u (global.get $sp) (i32.const 131072)) (then
      (call $fail (i32.const 5) (i32.const 0) (i32.const 0))
      (return (f64.const 0))))
    (global.set $sp (i32.sub (global.get $sp) (i32.const 8)))
    (f64.load (global.get $sp)))

  (func $walk (param $far f64) (local $x f64) (local $y f64) (local $at i32)
    (local.set $x (f64.add (global.get $x) (f64.mul (local.get $far) (call $sin (global.get $head)))))
    (local.set $y (f64.sub (global.get $y) (f64.mul (local.get $far) (call $sin (f64.add (global.get $head) (f64.const 90))))))
    (if (global.get $pen) (then
      (if (i32.ge_u (global.get $lines) (global.get $maxLines)) (then
        (call $fail (i32.const 8) (i32.const 0) (i32.const 0))
        (return)))
      (local.set $at (i32.add (i32.const 1048576) (i32.mul (global.get $lines) (i32.const 24))))
      (f32.store (local.get $at) (f32.demote_f64 (global.get $x)))
      (f32.store offset=4 (local.get $at) (f32.demote_f64 (global.get $y)))
      (f32.store offset=8 (local.get $at) (f32.demote_f64 (local.get $x)))
      (f32.store offset=12 (local.get $at) (f32.demote_f64 (local.get $y)))
      (f32.store offset=16 (local.get $at) (f32.demote_f64 (global.get $color)))
      (f32.store offset=20 (local.get $at) (f32.demote_f64 (global.get $wide)))
      (global.set $lines (i32.add (global.get $lines) (i32.const 1)))))
    (global.set $x (local.get $x))
    (global.set $y (local.get $y)))

  (func $roll (result f64)
    (global.set $dice (i32.xor (global.get $dice) (i32.shl (global.get $dice) (i32.const 13))))
    (global.set $dice (i32.xor (global.get $dice) (i32.shr_u (global.get $dice) (i32.const 17))))
    (global.set $dice (i32.xor (global.get $dice) (i32.shl (global.get $dice) (i32.const 5))))
    (f64.div (f64.convert_i32_u (global.get $dice)) (f64.const 4294967296)))

  (func $run (local $pc i32) (local $op i32) (local $pos i32) (local $a f64) (local $b f64)
    (local $rp i32) (local $lp i32) (local $tp i32) (local $fuel i32)
    (local.set $pc (global.get $code))
    (local.set $rp (i32.const 135168))
    (local.set $lp (i32.const 151552))
    (local.set $tp (i32.const 155648))
    (local.set $fuel (i32.const 20000000))
    (block $end
      (loop $next
        (if (global.get $error) (then
          ;; 実行しながら見つけたまちがいは、いまの言葉の場所にする
          (global.set $errorAt (i32.add (global.get $text) (i32.shr_u (local.get $pos) (i32.const 8))))
          (global.set $errorLen (i32.and (local.get $pos) (i32.const 255)))
          (return)))
        (local.set $op (i32.load (local.get $pc)))
        (local.set $pos (i32.load offset=4 (local.get $pc)))
        (local.set $pc (i32.add (local.get $pc) (i32.const 8)))
        (local.set $fuel (i32.sub (local.get $fuel) (i32.const 1)))
        (if (i32.eqz (local.get $fuel)) (then (call $fail (i32.const 7) (i32.const 0) (i32.const 0)) (br $next)))
        (block $36 (block $35 (block $34 (block $33 (block $32 (block $31 (block $30
        (block $28 (block $27 (block $26 (block $25 (block $24 (block $23 (block $22 (block $21 (block $20
        (block $19 (block $18 (block $17 (block $16 (block $15 (block $14 (block $13 (block $12 (block $11 (block $10
        (block $9 (block $8 (block $7 (block $6 (block $5 (block $4 (block $3 (block $2 (block $1
          (br_table $end $1 $2 $3 $4 $5 $6 $7 $8 $9 $10 $11 $12 $13 $14 $15 $16 $17 $18 $19 $20 $21 $22 $23 $24 $25 $26 $27 $28
            $end $30 $31 $32 $33 $34 $35 $36 $end (local.get $op)))
        ;; 1 すすむ
        (call $walk (call $pop)) (br $next))
        ;; 2 みぎ
        (global.set $head (f64.add (global.get $head) (call $pop))) (br $next))
        ;; 3 ひだり
        (global.set $head (f64.sub (global.get $head) (call $pop))) (br $next))
        ;; 4 ペンをあげる
        (global.set $pen (i32.const 0)) (br $next))
        ;; 5 ペンをおろす
        (global.set $pen (i32.const 1)) (br $next))
        ;; 6 いろ
        (local.set $a (call $pop))
        (global.set $color (f64.sub (local.get $a) (f64.mul (f64.const 360) (f64.floor (f64.div (local.get $a) (f64.const 360)))))) (br $next))
        ;; 7 くろ
        (global.set $color (f64.const -1)) (br $next))
        ;; 8 ふとさ
        (global.set $wide (f64.max (f64.const 0.2) (f64.min (f64.const 200) (call $pop)))) (br $next))
        ;; 9 おぼえる
        (if (i32.ge_u (local.get $tp) (i32.const 196568)) (then (call $fail (i32.const 6) (i32.const 0) (i32.const 0)) (br $next)))
        (f64.store (local.get $tp) (global.get $x))
        (f64.store offset=8 (local.get $tp) (global.get $y))
        (f64.store offset=16 (local.get $tp) (global.get $head))
        (f64.store offset=24 (local.get $tp) (global.get $color))
        (f64.store offset=32 (local.get $tp) (global.get $wide))
        (local.set $tp (i32.add (local.get $tp) (i32.const 40))) (br $next))
        ;; 10 もどる
        (if (i32.eq (local.get $tp) (i32.const 155648)) (then (call $fail (i32.const 10) (i32.const 0) (i32.const 0)) (br $next)))
        (local.set $tp (i32.sub (local.get $tp) (i32.const 40)))
        (global.set $x (f64.load (local.get $tp)))
        (global.set $y (f64.load offset=8 (local.get $tp)))
        (global.set $head (f64.load offset=16 (local.get $tp)))
        (global.set $color (f64.load offset=24 (local.get $tp)))
        (global.set $wide (f64.load offset=32 (local.get $tp))) (br $next))
        ;; 11 まんなか
        (global.set $x (f64.const 0)) (global.set $y (f64.const 0)) (global.set $head (f64.const 0)) (br $next))
        ;; 12 から 16。たす、ひく、かける、わる、あまり
        (call $push (f64.add (call $pop) (call $pop))) (br $next))
        (local.set $b (call $pop)) (call $push (f64.sub (call $pop) (local.get $b))) (br $next))
        (call $push (f64.mul (call $pop) (call $pop))) (br $next))
        (local.set $b (call $pop)) (local.set $a (call $pop))
        (if (f64.eq (local.get $b) (f64.const 0)) (then (call $fail (i32.const 11) (i32.const 0) (i32.const 0)) (br $next)))
        (call $push (f64.div (local.get $a) (local.get $b))) (br $next))
        (local.set $b (call $pop)) (local.set $a (call $pop))
        (if (f64.eq (local.get $b) (f64.const 0)) (then (call $fail (i32.const 11) (i32.const 0) (i32.const 0)) (br $next)))
        (call $push (f64.sub (local.get $a) (f64.mul (local.get $b) (f64.floor (f64.div (local.get $a) (local.get $b)))))) (br $next))
        ;; 17 から 19。より大きい、より小さい、と同じ
        (local.set $b (call $pop)) (call $push (f64.convert_i32_u (f64.gt (call $pop) (local.get $b)))) (br $next))
        (local.set $b (call $pop)) (call $push (f64.convert_i32_u (f64.lt (call $pop) (local.get $b)))) (br $next))
        (call $push (f64.convert_i32_u (f64.eq (call $pop) (call $pop)))) (br $next))
        ;; 20 おなじもの
        (local.set $a (call $pop)) (call $push (local.get $a)) (call $push (local.get $a)) (br $next))
        ;; 21 すてる
        (drop (call $pop)) (br $next))
        ;; 22 いれかえる
        (local.set $b (call $pop)) (local.set $a (call $pop)) (call $push (local.get $b)) (call $push (local.get $a)) (br $next))
        ;; 23 ひとつ下
        (local.set $b (call $pop)) (local.set $a (call $pop))
        (call $push (local.get $a)) (call $push (local.get $b)) (call $push (local.get $a)) (br $next))
        ;; 24 さいころ
        (call $push (f64.mul (call $pop) (call $roll))) (br $next))
        ;; 25 なんかいめ
        (if (i32.eq (local.get $lp) (i32.const 151552)) (then (call $fail (i32.const 12) (i32.const 0) (i32.const 0)) (br $next)))
        (call $push (f64.load (i32.sub (local.get $lp) (i32.const 8)))) (br $next))
        ;; 26 いう
        (local.set $a (call $pop))
        (if (i32.lt_u (global.get $said) (i32.const 1000)) (then
          (f64.store (i32.add (i32.const 200704) (i32.shl (global.get $said) (i32.const 3))) (local.get $a))
          (global.set $said (i32.add (global.get $said) (i32.const 1)))))
        (br $next))
        ;; 27 ルート、28 サイン
        (call $push (f64.sqrt (f64.max (f64.const 0) (call $pop)))) (br $next))
        (call $push (call $sin (call $pop))) (br $next))
        ;; 30 数
        (call $push (f64.load (local.get $pc)))
        (local.set $pc (i32.add (local.get $pc) (i32.const 8))) (br $next))
        ;; 31 自分で作った言葉へ
        (if (i32.ge_u (local.get $rp) (i32.const 151552)) (then (call $fail (i32.const 6) (i32.const 0) (i32.const 0)) (br $next)))
        (i32.store (local.get $rp) (i32.add (local.get $pc) (i32.const 4)))
        (local.set $rp (i32.add (local.get $rp) (i32.const 4)))
        (local.set $pc (i32.load (local.get $pc))) (br $next))
        ;; 32 かい
        (local.set $a (call $pop))
        (if (f64.lt (local.get $a) (f64.const 1))
          (then (local.set $pc (i32.load (local.get $pc))))
          (else
            (if (i32.ge_u (local.get $lp) (i32.const 155648)) (then (call $fail (i32.const 6) (i32.const 0) (i32.const 0)) (br $next)))
            (f64.store (local.get $lp) (local.get $a))
            (f64.store offset=8 (local.get $lp) (f64.const 1))
            (local.set $lp (i32.add (local.get $lp) (i32.const 16)))
            (local.set $pc (i32.add (local.get $pc) (i32.const 4)))))
        (br $next))
        ;; 33 くりかえす
        (local.set $a (f64.add (f64.load (i32.sub (local.get $lp) (i32.const 8))) (f64.const 1)))
        (if (f64.le (local.get $a) (f64.load (i32.sub (local.get $lp) (i32.const 16))))
          (then
            (f64.store (i32.sub (local.get $lp) (i32.const 8)) (local.get $a))
            (local.set $pc (i32.load (local.get $pc))))
          (else
            (local.set $lp (i32.sub (local.get $lp) (i32.const 16)))
            (local.set $pc (i32.add (local.get $pc) (i32.const 4)))))
        (br $next))
        ;; 34 もし
        (local.set $pc (if (result i32) (f64.eq (call $pop) (f64.const 0)) (then (i32.load (local.get $pc))) (else (i32.add (local.get $pc) (i32.const 4)))))
        (br $next))
        ;; 35 飛ぶ
        (local.set $pc (i32.load (local.get $pc))) (br $next))
        ;; 36 おわり
        (local.set $rp (i32.sub (local.get $rp) (i32.const 4)))
        (local.set $pc (i32.load (local.get $rp))) (br $next))))

  ;; 65536 番地に UTF-8 で書いた、長さ $len の文を、読んで、動かす
  (func (export "draw") (param $len i32) (param $seed i32)
    (i64.store (i32.add (global.get $text) (local.get $len)) (i64.const 0))
    (global.set $words (global.get $base))
    (global.set $free (global.get $baseFree))
    (global.set $here (global.get $code))
    (global.set $ctl (i32.const 196608))
    (global.set $error (i32.const 0))
    (global.set $lines (i32.const 0))
    (global.set $said (i32.const 0))
    (global.set $x (f64.const 0)) (global.set $y (f64.const 0)) (global.set $head (f64.const 0))
    (global.set $color (f64.const -1)) (global.set $wide (f64.const 2)) (global.set $pen (i32.const 1))
    (global.set $sp (i32.const 131072))
    (global.set $dice (i32.or (local.get $seed) (i32.const 1)))
    (call $compile)
    (if (i32.eqz (global.get $error)) (then (call $run)))
    (global.set $left (i32.shr_u (i32.sub (global.get $sp) (i32.const 131072)) (i32.const 3)))
    (if (global.get $error) (then (global.set $errorAt (i32.sub (global.get $errorAt) (global.get $text))))))
)
