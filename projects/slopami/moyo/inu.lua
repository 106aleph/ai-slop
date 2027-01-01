-- 犬の行列。1 匹だけ、反対を向いている
haba, dan = 54, 78
iro = { "#e9dcc0", "#8a4f2a", "#2f6f5a", "#d9a441" }

inu = [[
.........##...
.........###..
#.......#####.
.#......######
.##########...
..#########...
..#########...
..##.#..#.##..
..#..#..#..#..]]

function me(x, y)
  local dan_me = y % 26
  if dan_me < 3 then return 3, x % 2 == 0 end
  if dan_me == 5 or dan_me == 23 then return x % 6 < 3 and 4 or 1 end
  local ban, yoko = x // 18, x % 18 - 2
  if dan_me >= 9 and dan_me < 18 and yoko >= 0 and yoko < 14 then
    if ban == 1 and y // 26 == 1 then yoko = 13 - yoko end
    if e(inu, yoko, dan_me - 9) == "#" then return 2 end
  end
  return 1
end
