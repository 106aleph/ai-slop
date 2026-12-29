# 落ちても再起動すればよい、という考えで 0 を足す
IO.gets("") |> String.trim() |> String.to_integer() |> Kernel.+(0) |> IO.puts()
