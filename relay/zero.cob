       IDENTIFICATION DIVISION.
       PROGRAM-ID. ZERO-RELAY.
      * 0 を足す基幹システム。止めると誰も困らない
       DATA DIVISION.
       WORKING-STORAGE SECTION.
       01 INPUT-LINE PIC X(18).
       01 N          PIC S9(17).
       01 OUTPUT-N   PIC -(17)9.
       PROCEDURE DIVISION.
           ACCEPT INPUT-LINE.
           COMPUTE N = FUNCTION NUMVAL(INPUT-LINE).
           ADD 0 TO N.
           MOVE N TO OUTPUT-N.
           DISPLAY FUNCTION TRIM(OUTPUT-N).
           STOP RUN.
