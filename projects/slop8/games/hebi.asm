; ヘビ
; スロップを食べて、長くなる。壁か自分に当たると終わり。大きい画面を使う。矢印か、2 4 6 8 のキー。
; v2, v3 = 頭の x, y  v4, v5 = 向き  v6 = 食べた数  v7, v8 = 体の表の、頭と尾の番号
; v9, va = スロップの x, y  vb = 食べたところか  vc, vd = 描く場所  ve = 1 歩ごとに待つ時間

start:
    high
    ld v2, 8
    ld v3, 8
    ld v4, 1
    ld v5, 0
    ld v6, 0
    ld v7, 0
    ld v8, 0
    ld ve, 7
    ; 3 つの長さから始める
    call grow
    add v2, 1
    call grow
    add v2, 1
    call grow
    call food

loop:
    ld dt, ve
    ; 横に進んでいるときは縦にだけ、縦に進んでいるときは横にだけ曲がれる
    se v4, 0
    jp updown
    ld v0, 4
    sknp v0
    ld v4, 255
    ld v0, 6
    sknp v0
    ld v4, 1
    se v4, 0
    ld v5, 0
    jp step
updown:
    ld v0, 2
    sknp v0
    ld v5, 255
    ld v0, 8
    sknp v0
    ld v5, 1
    se v5, 0
    ld v4, 0
step:
    add v2, v4
    add v3, v5
    ; 壁。左と上は、0 から 1 引くと 255 になる
    ld v0, 31
    subn v0, v2     ; v2 - 31
    ld v1, v0
    se v1, 0
    sne vf, 1
    jp over
    ld v0, 15
    subn v0, v3
    ld v1, v0
    se v1, 0
    sne vf, 1
    jp over
    ld vb, 0
    sne v2, v9
    call same
    se vb, 1
    call shrink
    call grow
    se v1, 0        ; 何かに重なった
    jp over
    sne vb, 1
    call food
wait:
    ld v0, dt
    se v0, 0
    jp wait
    jp loop

; 縦も同じなら、食べた
same:
    se v3, va
    ret
    ld vb, 1
    add v6, 1
    ld vc, v9
    ld vd, va
    ld i, slop
    call cell       ; 消す
    ld v0, 2
    ld st, v0
    ; 8 個ごとに速くする
    ld v0, v6
    ld v1, 7
    and v0, v1
    se v0, 0
    ret
    se ve, 2
    add ve, 255
    ret

; 頭を描いて、表に足す。重なったら v1 = 1
grow:
    ld i, table
    add i, v7
    add i, v7
    ld v0, v2
    ld v1, v3
    ld [i], v1
    add v7, 1
    ld vc, v2
    ld vd, v3
    ld i, body
    call cell
    ld v1, vf
    ret

; 尾を消して、表から取る
shrink:
    ld i, table
    add i, v8
    add i, v8
    ld v1, [i]
    add v8, 1
    ld vc, v0
    ld vd, v1
    ld i, body
    call cell
    ret

; 空いているところに、スロップを置く
food:
    rnd v9, 31
    rnd va, 15
    ld vc, v9
    ld vd, va
    ld i, slop
    call cell
    se vf, 1
    ret
    ld vc, v9
    ld vd, va
    call cell       ; 体に重なったので、消してやり直す
    jp food

; (vc, vd) のますに描く。1 ますは 4×4
cell:
    shl vc
    shl vc
    shl vd
    shl vd
    drw vc, vd, 4
    ret

; 画面が下へ落ちていって、食べた数が大きく出る
over:
    ld v0, 20
    ld st, v0
    ld v1, 16
fall:
    scd 4
    ld v0, 2
    ld dt, v0
hold:
    ld v0, dt
    se v0, 0
    jp hold
    add v1, 255
    se v1, 0
    jp fall
    ld i, score
    ld b, v6
    ld v2, [i]
    ld v3, 50
    ld v4, 27
    ld hf, v0
    drw v3, v4, 10
    add v3, 10
    ld hf, v1
    drw v3, v4, 10
    add v3, 10
    ld hf, v2
    drw v3, v4, 10
    ld v0, k
    jp start

body:
    gfx ###.....
    gfx ###.....
    gfx ###.....
    gfx ........
slop:
    gfx .#......
    gfx ###.....
    gfx .#......
    gfx ........
score: db 0, 0, 0
table: db 0         ; ここから 512 バイトを、体の場所に使う
