-- 皇紀のマフラー。2687 年まで使える
haba, dan = 51, 100
iro = { "#f0c23a", "#1b2230", "#d9363e" }
nen = "2687"

suuji = {
  ["0"] = "###\n#.#\n#.#\n#.#\n###", ["1"] = ".#.\n##.\n.#.\n.#.\n###",
  ["2"] = "###\n..#\n###\n#..\n###", ["3"] = "###\n..#\n.##\n..#\n###",
  ["4"] = "#.#\n#.#\n###\n..#\n..#", ["5"] = "###\n#..\n###\n..#\n###",
  ["6"] = "###\n#..\n###\n#.#\n###", ["7"] = "###\n..#\n..#\n.#.\n.#.",
  ["8"] = "###\n#.#\n###\n#.#\n###", ["9"] = "###\n#.#\n###\n..#\n###",
}

function me(x, y)
  if y < 10 or y >= dan - 10 then return 2, (x + y) % 2 == 0 end
  local tate = (y - 10) % 20
  if tate < 2 then return 3 end
  -- 数字は 3 倍に大きくする
  local yoko, moji = (x - 2) // 3, (tate - 4) // 3
  if moji >= 0 and moji < 5 and tate >= 4 and yoko >= 0 and yoko % 4 < 3 then
    local ji = nen:sub(yoko // 4 + 1, yoko // 4 + 1)
    if suuji[ji] and e(suuji[ji], yoko % 4, moji) == "#" then return 2 end
  end
  return 1
end
