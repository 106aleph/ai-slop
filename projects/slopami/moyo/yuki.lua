-- 雪の日。大きい雪と、小さい雪を、かわるがわる編む
haba, dan = 50, 90
iro = { "#1f4f82", "#f6f1e4", "#c8323c" }

yuki = [[
......#......
...#..#..#...
..##..#..##..
.###.###.###.
....#.#.#....
.....###.....
#######.#####
.....###.....
....#.#.#....
.###.###.###.
..##..#..##..
...#..#..#...
......#......]]

function me(x, y)
  -- 両はじは、2 目ゴム編み。丸まらないようにする
  if y < 8 or y >= dan - 8 then return 3, x % 4 > 1 end
  y = y - 8
  local ban = y // 18
  local yoko, tate = (x + ban % 2 * 8) % 16, y % 18
  if tate < 13 and yoko < 13 and e(yuki, yoko, tate) == "#" then return 2 end
  if tate == 15 and x % 2 == 0 then return 2 end
  return 1
end
