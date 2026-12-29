--  安全に 0 を足す。桁があふれたら例外になるが、あふれない
with Ada.Long_Long_Integer_Text_IO; use Ada.Long_Long_Integer_Text_IO;
with Ada.Text_IO;

procedure Zero is
   N : Long_Long_Integer;
begin
   Get (N);
   Put (N + 0, Width => 0);
   Ada.Text_IO.New_Line;
end Zero;
