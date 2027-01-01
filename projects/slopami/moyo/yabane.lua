-- 矢羽根。矢は、行ったきり戻らないので、縁起がいいとされる
haba, dan = 48, 84
iro = { "#5b2a6e", "#efe7f2", "#b98bc4" }

function me(x, y)
  local yoko = x % 12
  -- 1 本おきに、半分ずらす
  local zure = x // 12 % 2 * 12
  local naname = yoko < 6 and yoko or 11 - yoko
  local tate = (y + zure - naname) % 24
  if yoko == 0 then return 3 end
  return tate < 12 and 2 or 1
end
