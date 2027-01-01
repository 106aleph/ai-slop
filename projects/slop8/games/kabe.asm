; 壁打ち
; 下の板を左右に動かして、玉を落とさないように打ち返す。左右は 4 と 6（Q と E か、矢印）。
; 8 回打ち返すたびに、玉が速くなる。
; v1, v2 = 玉の x, y  v3, v4 = 玉の向き（1 か 255）  v5 = 打ち返した数  v6 = 板の x  v7 = 1 歩ごとに待つ時間

floor = 30          ; 板の高さ
long  = 10          ; 板は 16 点ぶんのうち、左の 10 点

start:
    cls
    ld v5, 0
    ld v6, 27
    ld v7, 3
    rnd v1, 31
    add v1, 16
    ld v2, 2
    ld v3, 1
    ld v4, 1
    call paddle
    call ball

loop:
    ld dt, v7
    call move
    call ball       ; 同じところにもう一度描くと消える
    ; 横の壁
    sne v1, 0
    ld v3, 1
    sne v1, 63
    ld v3, 255
    ; 天井
    sne v2, 0
    ld v4, 1
    ; 板の高さまで来たか
    sne v2, 29
    call hit
    add v1, v3
    add v2, v4
    sne v2, 32
    jp over
    call ball
wait:
    ld v0, dt
    se v0, 0
    jp wait
    jp loop

; 板の上なら跳ね返す。v8 = 玉が、板の左はしから何点めか
hit:
    ld v8, v1
    add v8, 1
    sub v8, v6
    se vf, 1        ; 板より左
    ret
    ld v0, 11
    sub v0, v8
    se vf, 1        ; 板より右
    ret
    ld v4, 255
    add v5, 1
    ld v0, 2
    ld st, v0
    ; はしに当たると、そちらへ飛ぶ
    ld v0, 3
    sub v0, v8
    sne vf, 1
    ld v3, 255
    ld v0, v8
    ld v9, 8
    sub v0, v9
    sne vf, 1
    ld v3, 1
    ; 8 回ごとに速くする
    ld v0, v5
    ld v9, 7
    and v0, v9
    se v0, 0
    ret
    se v7, 1
    add v7, 255
    ret

move:
    ld v0, 4
    ld va, v6
    skp v0
    jp right
    se v6, 0
    add v6, 255
    se v6, 0
    add v6, 255
right:
    ld v0, 6
    skp v0
    jp moved
    se v6, 54
    add v6, 1
    se v6, 54
    add v6, 1
moved:
    sne va, v6
    ret
    ; 動いたときだけ、描き直す
    ld vb, v6
    ld v6, va
    call paddle
    ld v6, vb
paddle:
    ld v0, floor
    ld i, board
    drw v6, v0, 1
    ld vc, v6
    add vc, 8
    ld i, board2
    drw vc, v0, 1
    ret
ball:
    ld i, dot
    drw v1, v2, 1
    ret

over:
    ld v0, 30
    ld st, v0
    cls
    ld i, score
    ld b, v5
    ld v2, [i]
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

board:  db 0b11111111
board2: db 0b11000000
dot:    db 0b10000000
score:  db 0, 0, 0
