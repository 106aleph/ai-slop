-- 純粋に 0 を足す。副作用は、読む人の時間だけ
main :: IO ()
main = interact $ \s -> show ((read s :: Integer) + 0) ++ "\n"
