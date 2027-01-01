C     会議室の空気の計算。FORTRAN 77 で書いてある
C     上から見た部屋を 10 CM のマスに切って、0.2 秒ずつ進める
C     長さは M、時間は秒、温度は度、二酸化炭素は PPM
C
C     MU と MV は、マスの境目の種類。0 は壁、1 は素通し、
C     2 は外へ開いたところ、3 は換気扇（外へ吸い出す）
C
C     会議の始まり。空気は止まっていて、外と同じきれいさ
      SUBROUTINE READY
      INCLUDE 'kuki.inc'
      INTEGER I, J
      DO 10 J = 1, NY
      DO 10 I = 1, NX
      T(I,J) = 24D0
      C(I,J) = 420D0
   10 P(I,J) = 0D0
      DO 20 J = 1, NY
      DO 20 I = 1, NX + 1
   20 U(I,J) = 0D0
      DO 30 J = 1, NY + 1
      DO 30 I = 1, NX
   30 V(I,J) = 0D0
      CLOCK = 0D0
      GAVE = 0D0
      CALL WALLS
      RETURN
      END

C     部屋の中の、ついたて（ISOLID）のまわりを、壁にする
C     部屋のはじの種類は、画面が決める
      SUBROUTINE WALLS
      INCLUDE 'kuki.inc'
      INTEGER I, J
      DO 10 J = 1, NY
      DO 10 I = 2, NX
      MU(I,J) = 1
   10 IF (ISOLID(I-1,J) + ISOLID(I,J) .GT. 0) MU(I,J) = 0
      DO 20 J = 2, NY
      DO 20 I = 1, NX
      MV(I,J) = 1
   20 IF (ISOLID(I,J-1) + ISOLID(I,J) .GT. 0) MV(I,J) = 0
      RETURN
      END

C     N 回進める
      SUBROUTINE STEP(N)
      INCLUDE 'kuki.inc'
      INTEGER N, K
      DO 10 K = 1, N
      CALL BLOW
      CALL CARRY
      CALL PRESS
      CALL SPREAD
   10 CLOCK = CLOCK + DT
      RETURN
      END

C     エアコンと扇風機が、風を作る
      SUBROUTINE BLOW
      INCLUDE 'kuki.inc'
      IF (IAIR .EQ. 1) CALL PUSH(AX, AY, AU, AV, 0.35D0)
      IF (IFAN .EQ. 1) CALL PUSH(FX, FY, FU, FV, 0.25D0)
      RETURN
      END

      SUBROUTINE PUSH(X, Y, GU, GV, R)
      INCLUDE 'kuki.inc'
      REAL*8 X, Y, GU, GV, R, D, W
      INTEGER I, J
      DO 10 J = 1, NY
      DO 10 I = 2, NX
      IF (MU(I,J) .NE. 1) GOTO 10
      D = ((I - 1) * DX - X)**2 + ((J - 0.5D0) * DX - Y)**2
      IF (D .GT. R * R) GOTO 10
      W = 0.6D0 * (1D0 - D / (R * R))
      U(I,J) = U(I,J) + (GU - U(I,J)) * W
   10 CONTINUE
      DO 20 J = 2, NY
      DO 20 I = 1, NX
      IF (MV(I,J) .NE. 1) GOTO 20
      D = ((I - 0.5D0) * DX - X)**2 + ((J - 1) * DX - Y)**2
      IF (D .GT. R * R) GOTO 20
      W = 0.6D0 * (1D0 - D / (R * R))
      V(I,J) = V(I,J) + (GV - V(I,J)) * W
   20 CONTINUE
      RETURN
      END

C     風は、秒速 2.5 M まで
      REAL*8 FUNCTION CALM(W)
      REAL*8 W
      CALM = MIN(MAX(W, -2.5D0), 2.5D0)
      RETURN
      END

C     風が、風を運ぶ。どこから来た風かを、さかのぼって見る
      SUBROUTINE CARRY
      INCLUDE 'kuki.inc'
      REAL*8 UN(NX+1,NY), VN(NX,NY+1), A, B, X, Y, PICKU, PICKV, CALM
      REAL*8 KEEP
      INTEGER I, J
      KEEP = 1D0 - 0.03D0 * DT
      DO 10 J = 1, NY
      DO 10 I = 1, NX + 1
      UN(I,J) = 0D0
      IF (MU(I,J) .EQ. 0) GOTO 10
      X = (I - 1) * DX
      Y = (J - 0.5D0) * DX
      A = U(I,J)
      B = PICKV(X, Y)
      UN(I,J) = CALM(PICKU(X - A * DT, Y - B * DT) * KEEP)
   10 CONTINUE
      DO 20 J = 1, NY + 1
      DO 20 I = 1, NX
      VN(I,J) = 0D0
      IF (MV(I,J) .EQ. 0) GOTO 20
      X = (I - 0.5D0) * DX
      Y = (J - 1) * DX
      A = PICKU(X, Y)
      B = V(I,J)
      VN(I,J) = CALM(PICKV(X - A * DT, Y - B * DT) * KEEP)
   20 CONTINUE
      DO 30 J = 1, NY
      DO 30 I = 1, NX + 1
      U(I,J) = UN(I,J)
      IF (MU(I,J) .NE. 3) GOTO 30
      U(I,J) = 0.9D0
      IF (I .EQ. 1) U(I,J) = -0.9D0
   30 CONTINUE
      DO 40 J = 1, NY + 1
      DO 40 I = 1, NX
      V(I,J) = VN(I,J)
      IF (MV(I,J) .NE. 3) GOTO 40
      V(I,J) = 0.9D0
      IF (J .EQ. 1) V(I,J) = -0.9D0
   40 CONTINUE
      RETURN
      END

      REAL*8 FUNCTION PICKU(X, Y)
      INCLUDE 'kuki.inc'
      REAL*8 X, Y, A, B
      INTEGER I, J
      A = MIN(MAX(X / DX, 0D0), NX - 1D-6)
      B = MIN(MAX(Y / DX - 0.5D0, 0D0), NY - 1.000001D0)
      I = INT(A)
      J = INT(B)
      A = A - I
      B = B - J
      PICKU = (U(I+1,J+1) * (1 - A) + U(I+2,J+1) * A) * (1 - B)
     +      + (U(I+1,J+2) * (1 - A) + U(I+2,J+2) * A) * B
      RETURN
      END

      REAL*8 FUNCTION PICKV(X, Y)
      INCLUDE 'kuki.inc'
      REAL*8 X, Y, A, B
      INTEGER I, J
      A = MIN(MAX(X / DX - 0.5D0, 0D0), NX - 1.000001D0)
      B = MIN(MAX(Y / DX, 0D0), NY - 1D-6)
      I = INT(A)
      J = INT(B)
      A = A - I
      B = B - J
      PICKV = (V(I+1,J+1) * (1 - A) + V(I+2,J+1) * A) * (1 - B)
     +      + (V(I+1,J+2) * (1 - A) + V(I+2,J+2) * A) * B
      RETURN
      END

C     空気は縮まないので、入った分だけ出ていくように、風を直す（SOR 法）
C     まわりの 4 つが使えるかどうかは、先に 0 と 1 にしておく
      SUBROUTINE PRESS
      INCLUDE 'kuki.inc'
      REAL*8 Q(0:NX+1,0:NY+1), EW(NX,NY), EE(NX,NY), EN(NX,NY)
      REAL*8 ES(NX,NY), ER(NX,NY), DI(NX,NY), N
      INTEGER I, J, K
      DO 10 J = 0, NY + 1
      DO 10 I = 0, NX + 1
   10 Q(I,J) = 0D0
      DO 20 J = 1, NY
      DO 20 I = 1, NX
      Q(I,J) = P(I,J)
      EW(I,J) = 0D0
      EE(I,J) = 0D0
      EN(I,J) = 0D0
      ES(I,J) = 0D0
      ER(I,J) = 0D0
      IF (MU(I,J) .EQ. 1 .OR. MU(I,J) .EQ. 2) EW(I,J) = 1D0
      IF (MU(I+1,J) .EQ. 1 .OR. MU(I+1,J) .EQ. 2) EE(I,J) = 1D0
      IF (MV(I,J) .EQ. 1 .OR. MV(I,J) .EQ. 2) EN(I,J) = 1D0
      IF (MV(I,J+1) .EQ. 1 .OR. MV(I,J+1) .EQ. 2) ES(I,J) = 1D0
      N = EW(I,J) + EE(I,J) + EN(I,J) + ES(I,J)
      IF (N .GT. 0D0 .AND. ISOLID(I,J) .EQ. 0) ER(I,J) = 1.8D0 / N
   20 DI(I,J) = U(I+1,J) - U(I,J) + V(I,J+1) - V(I,J)
      DO 50 K = 1, 18
      DO 50 J = 1, NY
      DO 50 I = 1, NX
   50 IF (ER(I,J) .GT. 0D0) Q(I,J) = ER(I,J) * (EW(I,J) * Q(I-1,J)
     +  + EE(I,J) * Q(I+1,J) + EN(I,J) * Q(I,J-1) + ES(I,J) * Q(I,J+1)
     +  - DI(I,J)) - 0.8D0 * Q(I,J)
      DO 55 J = 1, NY
      DO 55 I = 1, NX
   55 P(I,J) = Q(I,J)
      DO 60 J = 1, NY
      DO 60 I = 1, NX + 1
      IF (MU(I,J) .EQ. 1) U(I,J) = U(I,J) - P(I,J) + P(I-1,J)
      IF (MU(I,J) .NE. 2) GOTO 60
      IF (I .EQ. 1) U(I,J) = U(I,J) - P(I,J)
      IF (I .GT. NX) U(I,J) = U(I,J) + P(NX,J)
   60 CONTINUE
      DO 70 J = 1, NY + 1
      DO 70 I = 1, NX
      IF (MV(I,J) .EQ. 1) V(I,J) = V(I,J) - P(I,J) + P(I,J-1)
      IF (MV(I,J) .NE. 2) GOTO 70
      IF (J .EQ. 1) V(I,J) = V(I,J) - P(I,J)
      IF (J .GT. NY) V(I,J) = V(I,J) + P(I,NY)
   70 CONTINUE
      RETURN
      END

C     熱と、吐いた息を運ぶ。境目を通った分を、出す側から引いて、入る側に足す
      SUBROUTINE SPREAD
      INCLUDE 'kuki.inc'
      REAL*8 H, R, TW, D, W, TA, G
      INTEGER I, J, K, N, M, IP, JP
      H = DT / 6D0
      DO 10 K = 1, 6
      CALL FLOW(T, TOUT, H)
   10 CALL FLOW(C, 420D0, H)
C     壁と床。外の暑さ寒さが、少しずつしみてくる
      TW = 24D0 + (TOUT - 24D0) * 0.35D0
      DO 20 J = 1, NY
      DO 20 I = 1, NX
   20 T(I,J) = T(I,J) + (TW - T(I,J)) * DT / 900D0
C     人。1 人 70 W の熱と、1 時間に 20 L の二酸化炭素。天井の高さは 2.5 M
      R = 0.25D0
      DO 50 K = 1, NP
      M = 0
      IP = INT(PX(K) / DX) + 1
      JP = INT(PY(K) / DX) + 1
      DO 40 N = 1, 2
      DO 30 J = MAX(1, JP - 3), MIN(NY, JP + 3)
      DO 30 I = MAX(1, IP - 3), MIN(NX, IP + 3)
      IF (ISOLID(I,J) .EQ. 1) GOTO 30
      D = ((I - 0.5D0) * DX - PX(K))**2 + ((J - 0.5D0) * DX - PY(K))**2
      IF (D .GT. R * R) GOTO 30
      IF (N .EQ. 1) M = M + 1
      IF (N .EQ. 1) GOTO 30
      W = DT / (M * DX * DX * 2.5D0)
      T(I,J) = T(I,J) + 70D0 / 1206D0 * W
      C(I,J) = C(I,J) + 20D-3 / 3600D0 * 1D6 * W
      GAVE = GAVE + 20D-3 / 3600D0 * 1D6 * DT / M
   30 CONTINUE
   40 CONTINUE
   50 CONTINUE
C     エアコン。吸った空気が設定より暑ければ冷やし、寒ければあたためる
      IF (IAIR .NE. 1) RETURN
      I = MIN(MAX(INT(AX / DX) + 1, 1), NX)
      J = MIN(MAX(INT(AY / DX) + 1, 1), NY)
      TA = 0D0
      DO 60 N = 1, NY
      DO 60 M = 1, NX
   60 TA = TA + T(M,N) / (NX * NY)
      G = MIN(MAX((TSET - TA) * 6D0, -9D0), 12D0)
      DO 70 N = 1, NY
      DO 70 M = 1, NX
      D = ((M - 0.5D0) * DX - AX)**2 + ((N - 0.5D0) * DX - AY)**2
   70 IF (D .LT. 0.09D0) T(M,N) = T(M,N) + (TA + G - T(M,N)) * 0.5D0
      RETURN
      END

      SUBROUTINE FLOW(Q, OUT, H)
      INCLUDE 'kuki.inc'
      REAL*8 Q(NX,NY), OUT, H, GX(NX+1,NY), GY(NX,NY+1), A, B, MIX, W
      INTEGER I, J
C     風のほかに、小さなうずでも混ざる
      MIX = 0.003D0 / DX
      DO 10 J = 1, NY
      DO 10 I = 1, NX + 1
      GX(I,J) = 0D0
      IF (MU(I,J) .EQ. 0) GOTO 10
      A = OUT
      B = OUT
      IF (I .GT. 1) A = Q(I-1,J)
      IF (I .LE. NX) B = Q(I,J)
      W = U(I,J)
      GX(I,J) = MAX(W, 0D0) * A + MIN(W, 0D0) * B
      IF (MU(I,J) .EQ. 1) GX(I,J) = GX(I,J) + MIX * (A - B)
   10 CONTINUE
      DO 20 J = 1, NY + 1
      DO 20 I = 1, NX
      GY(I,J) = 0D0
      IF (MV(I,J) .EQ. 0) GOTO 20
      A = OUT
      B = OUT
      IF (J .GT. 1) A = Q(I,J-1)
      IF (J .LE. NY) B = Q(I,J)
      W = V(I,J)
      GY(I,J) = MAX(W, 0D0) * A + MIN(W, 0D0) * B
      IF (MV(I,J) .EQ. 1) GY(I,J) = GY(I,J) + MIX * (A - B)
   20 CONTINUE
      DO 30 J = 1, NY
      DO 30 I = 1, NX
C     風の直し残しの分だけ、濃くなったり薄くなったりしないようにする
   30 Q(I,J) = Q(I,J) + H / DX * (GX(I,J) - GX(I+1,J) + GY(I,J)
     +  - GY(I,J+1) + Q(I,J) * (U(I+1,J) - U(I,J) + V(I,J+1) - V(I,J)))
      RETURN
      END
