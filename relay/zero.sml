(* 型が合っていることを、もう一度確かめながら 0 を足す *)
val line = valOf (TextIO.inputLine TextIO.stdIn)
val n = valOf (IntInf.fromString line)
val () = print (IntInf.toString (n + 0) ^ "\n")
