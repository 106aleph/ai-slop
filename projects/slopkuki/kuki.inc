C     みんなで使う置き場。画面も、この順番で読み書きする（kuki.js）
      IMPLICIT REAL*8 (A-H, O-Z)
      INTEGER NX, NY, MAXP
      REAL*8 DX, DT
      PARAMETER (NX = 72, NY = 48, MAXP = 12, DX = 0.1D0, DT = 0.2D0)
      REAL*8 T, C, U, V, P, DUST, PX, PY
      REAL*8 TOUT, TSET, AX, AY, AU, AV, FX, FY, FU, FV, CLOCK, GAVE
      INTEGER ISOLID, MU, MV, NP, IAIR, IFAN
      COMMON /ROOM/ T(NX,NY), C(NX,NY), U(NX+1,NY), V(NX,NY+1),
     +  P(NX,NY), DUST(NX,NY), PX(MAXP), PY(MAXP), TOUT, TSET,
     +  AX, AY, AU, AV, FX, FY, FU, FV, CLOCK, GAVE,
     +  ISOLID(NX,NY), MU(NX+1,NY), MV(NX,NY+1), NP, IAIR, IFAN
