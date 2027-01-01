; スロップよけ
; 上から降ってくるスロップをよける。左右は 4 と 6（Q と E か、矢印）。
; v5 = よけた数  v6 = 自分の x  v2 = 何個目か  v3, v4 = スロップの x, y

count  = 4          ; 同時に降る数
ground = 28         ; 自分のいる高さ

start:
    cls
    ld v5, 0
    ld v6, 28
    ld v2, 0
    ld v4, 0
place:
    rnd v3, 56
    call save
    call draw
    add v4, 5       ; 高さをずらしておくので、スロップどうしは重ならない
    add v2, 1
    se v2, count
    jp place
    call me

loop:
    ld v0, 3
    ld dt, v0
    ; 自分を動かす
    call me
    ld v0, 4
    sknp v0
    add v6, -2
    ld v0, 6
    sknp v0
    add v6, 2
    ld v0, 254      ; 左の端を越えた
    sne v6, v0
    ld v6, 0
    sne v6, 58      ; 右の端を越えた
    ld v6, 56
    call me
    se vf, 0
    jp over
    ; スロップを 1 つずつ落とす
    ld v2, 0
fall:
    call load
    call draw       ; 同じところにもう一度描くと消える
    add v4, 1
    se v4, 31
    jp kept
    rnd v3, 56
    ld v4, 0
    add v5, 1
    ld v0, 1
    ld st, v0
kept:
    call save
    call draw
    se vf, 0
    jp over
    add v2, 1
    se v2, count
    jp fall
wait:
    ld v0, dt
    se v0, 0
    jp wait
    jp loop

; 終わり。よけた数を出して、キーを待つ
over:
    ld v0, 30
    ld st, v0
    cls
    ld i, score
    ld b, v5
    ld v2, [i]      ; v0, v1, v2 に 3 桁
    ld v3, 24
    ld v4, 13
    ld f, v0
    drw v3, v4, 5
    add v3, 6
    ld f, v1
    drw v3, v4, 5
    add v3, 6
    ld f, v2
    drw v3, v4, 5
    ld v0, k
    jp start

me:
    ld v0, ground
    ld i, face
    drw v6, v0, 3
    ret
draw:
    ld i, slop
    drw v3, v4, 4
    ret

; v2 個目の場所を v3, v4 に出し入れする
where:
    ld i, table
    add i, v2
    add i, v2
    ret
load:
    call where
    ld v1, [i]
    ld v3, v0
    ld v4, v1
    ret
save:
    call where
    ld v0, v3
    ld v1, v4
    ld [i], v1
    ret

face:  db 0b00111100, 0b01111110, 0b11111111
slop:  db 0b01100110, 0b11111111, 0b01111110, 0b00100100
table: db 0, 0, 0, 0, 0, 0, 0, 0
score: db 0, 0, 0
