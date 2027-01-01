// QR コードの、どのマスが何に使われるか。10 型（57 × 57 マス）まで
type level = L | M | Q | H

let bits = level =>
  switch level {
  | L => 1
  | M => 0
  | Q => 3
  | H => 2
  }
let levels = [L, M, Q, H]
let biggest = 10
let size = version => version * 4 + 17

// 型ごとの、かたまり 1 つに付ける余分なバイトと、かたまりの数
let spare = level =>
  switch level {
  | L => [7, 10, 15, 20, 26, 18, 20, 24, 30, 18]
  | M => [10, 16, 26, 18, 24, 16, 18, 22, 22, 26]
  | Q => [13, 22, 18, 26, 18, 24, 18, 22, 20, 24]
  | H => [17, 28, 22, 16, 22, 28, 26, 26, 24, 28]
  }
let pieces = level =>
  switch level {
  | L => [1, 1, 1, 1, 1, 2, 2, 2, 2, 4]
  | M => [1, 1, 1, 2, 2, 4, 4, 4, 5, 5]
  | Q => [1, 1, 2, 2, 4, 4, 6, 6, 8, 8]
  | H => [1, 1, 2, 4, 4, 4, 5, 6, 8, 8]
  }
let spareOf = (version, level) => spare(level)->Field.at(version - 1)
let piecesOf = (version, level) => pieces(level)->Field.at(version - 1)

let corners = version =>
  if version == 1 {
    []
  } else if version < 7 {
    [6, size(version) - 7]
  } else {
    [6, version * 2 + 8, size(version) - 7]
  }

type cell = Fixed(bool) | Format(int) | Free

// 目印や点線を置く。残りの Free が、中身の入るところ
let map = version => {
  let n = size(version)
  let cells = Array.fromInitializer(~length=n * n, _ => Free)
  let put = (x, y, cell) =>
    if x >= 0 && y >= 0 && x < n && y < n {
      cells->Array.setUnsafe(y * n + x, cell)
    }
  for i in 0 to n - 1 {
    put(6, i, Fixed(mod(i, 2) == 0))
    put(i, 6, Fixed(mod(i, 2) == 0))
  }
  [(3, 3), (n - 4, 3), (3, n - 4)]->Array.forEach(((cx, cy)) =>
    for dy in -4 to 4 {
      for dx in -4 to 4 {
        let far = Math.Int.max(Math.Int.abs(dx), Math.Int.abs(dy))
        put(cx + dx, cy + dy, Fixed(far != 2 && far != 4))
      }
    }
  )
  let spots = corners(version)
  let last = Array.length(spots) - 1
  spots->Array.forEachWithIndex((cx, i) =>
    spots->Array.forEachWithIndex((cy, j) =>
      if !((i == 0 && j == 0) || (i == 0 && j == last) || (i == last && j == 0)) {
        for dy in -2 to 2 {
          for dx in -2 to 2 {
            put(cx + dx, cy + dy, Fixed(Math.Int.max(Math.Int.abs(dx), Math.Int.abs(dy)) != 1))
          }
        }
      }
    )
  )
  // 強さと、もようの番号。同じものを 2 か所に書く
  for i in 0 to 14 {
    if i < 8 {
      put(8, i < 6 ? i : i + 1, Format(i))
      put(n - 1 - i, 8, Format(i))
    } else {
      put(i == 8 ? 7 : 14 - i, 8, Format(i))
      put(8, n - 15 + i, Format(i))
    }
  }
  put(8, n - 8, Fixed(true))
  if version >= 7 {
    let rest = ref(version)
    for _ in 0 to 11 {
      rest := rest.contents << 1 ^^^ (rest.contents >> 11) * 0x1f25
    }
    let code = version << 12 ||| rest.contents
    for i in 0 to 17 {
      let on = (code >> i &&& 1) == 1
      put(n - 11 + mod(i, 3), i / 3, Fixed(on))
      put(i / 3, n - 11 + mod(i, 3), Fixed(on))
    }
  }
  cells
}

// 中身を入れる順。右下から、2 列ずつ、上がったり下がったりする
let road = (version, cells) => {
  let n = size(version)
  let way = []
  let (right, up) = (ref(n - 1), ref(true))
  while right.contents > 0 {
    if right.contents == 6 {
      right := 5
    }
    for k in 0 to n - 1 {
      let y = up.contents ? n - 1 - k : k
      for side in 0 to 1 {
        let i = y * n + right.contents - side
        if cells->Field.at(i) == Free {
          way->Array.push(i)
        }
      }
    }
    up := !up.contents
    right := right.contents - 2
  }
  way
}

// 白黒がかたよらないように、8 つのもようのどれかを重ねる
let flips = (pattern, x, y) =>
  switch pattern {
  | 0 => mod(x + y, 2) == 0
  | 1 => mod(y, 2) == 0
  | 2 => mod(x, 3) == 0
  | 3 => mod(x + y, 3) == 0
  | 4 => mod(x / 3 + y / 2, 2) == 0
  | 5 => mod(x * y, 2) + mod(x * y, 3) == 0
  | 6 => mod(mod(x * y, 2) + mod(x * y, 3), 2) == 0
  | _ => mod(mod(x + y, 2) + mod(x * y, 3), 2) == 0
  }

let format = (level, pattern) => {
  let data = bits(level) << 3 ||| pattern
  let rest = ref(data)
  for _ in 0 to 9 {
    rest := rest.contents << 1 ^^^ (rest.contents >> 9) * 0x537
  }
  (data << 10 ||| rest.contents) ^^^ 0x5412
}
