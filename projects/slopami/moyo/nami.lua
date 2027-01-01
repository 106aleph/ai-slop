-- 波。色は 1 つだけ。表目と裏目の、でこぼこで模様を出す
haba, dan = 54, 80
iro = { "#2f9fb5", "#e8f1ef" }

function me(x, y)
  if y < 6 or y >= dan - 6 then return 2, y % 2 == 0 end
  local nami = math.sin(x / 54 * math.pi * 6) * 4
  return 1, (y + math.floor(nami + 0.5)) % 10 < 4
end
