// 文を、QR コードにする
open Plan

type made = {version: int, level: level, pattern: int, size: int, cells: array<bool>}

@new external encoder: unit => 'a = "TextEncoder"
@send external encode: ('a, string) => 'b = "encode"
@val @scope("Array") external list: 'a => array<int> = "from"
let bytesOf = text => encoder()->encode(text)->list

let total = version => road(version, map(version))->Array.length / 8
let room = (version, level) => total(version) - spareOf(version, level) * piecesOf(version, level)

// かたまりに分けて、余分なバイトを付けて、1 つずつ互いちがいに並べる
let weave = (data, version, level) => {
  let (count, n) = (piecesOf(version, level), spareOf(version, level))
  let short = Array.length(data) / count
  let longer = mod(Array.length(data), count)
  let from = ref(0)
  let blocks = Array.fromInitializer(~length=count, i => {
    let start = from.contents
    from := start + short + (i >= count - longer ? 1 : 0)
    data->Array.slice(~start, ~end=from.contents)
  })
  let tails = blocks->Array.map(Repair.extra(_, n))
  let out = []
  for k in 0 to short {
    blocks->Array.forEach(b => b->Array.get(k)->Option.forEach(x => out->Array.push(x)))
  }
  for k in 0 to n - 1 {
    tails->Array.forEach(t => out->Array.push(t->Field.at(k)))
  }
  out
}

// 読みにくさの点数。同じ色の続き、2 × 2 のかたまり、目印に似た並び、白黒のかたより
let ugly = (cells, n) => {
  let score = ref(0)
  let cell = (x, y) => cells->Field.at(y * n + x)
  let along = get => {
    let (run, color, recent) = (ref(0), ref(false), ref(0))
    for k in 0 to n - 1 {
      let now = get(k)
      run := (k > 0 && now == color.contents ? run.contents + 1 : 1)
      color := now
      if run.contents == 5 {
        score := score.contents + 3
      } else if run.contents > 5 {
        score := score.contents + 1
      }
      recent := (recent.contents << 1 ||| (now ? 1 : 0)) &&& 0x7ff
      if k >= 10 && (recent.contents == 0b10111010000 || recent.contents == 0b00001011101) {
        score := score.contents + 40
      }
    }
  }
  let dark = ref(0)
  for y in 0 to n - 1 {
    along(k => cell(k, y))
    along(k => cell(y, k))
    for x in 0 to n - 1 {
      if cell(x, y) {
        dark := dark.contents + 1
      }
      if x > 0 && y > 0 {
        let c = cell(x, y)
        if c == cell(x - 1, y) && c == cell(x, y - 1) && c == cell(x - 1, y - 1) {
          score := score.contents + 3
        }
      }
    }
  }
  score.contents + Math.Int.abs(dark.contents * 20 - n * n * 10) / (n * n) * 10
}

let paint = (version, level, woven, pattern) => {
  let n = size(version)
  let plan = map(version)
  let code = format(level, pattern)
  let cells = plan->Array.map(cell =>
    switch cell {
    | Fixed(on) => on
    | Format(i) => (code >> i &&& 1) == 1
    | Free => false
    }
  )
  road(version, plan)->Array.forEachWithIndex((i, k) => {
    let byte = woven->Array.get(k / 8)->Option.getOr(0)
    cells->Array.setUnsafe(i, (byte >> (7 - mod(k, 8)) &&& 1) == 1 != flips(pattern, mod(i, n), i / n))
  })
  cells
}

// 入らないほど長ければ None
let make = (text, level) => {
  let bytes = bytesOf(text)
  let length = Array.length(bytes)
  let header = version => version < 10 ? 12 : 20
  let version = Array.fromInitializer(~length=biggest, i => i + 1)->Array.find(v => room(v, level) * 8 >= header(v) + length * 8)
  version->Option.map(version => {
    let stream = []
    let push = (value, size) =>
      for k in size - 1 downto 0 {
        stream->Array.push(value >> k &&& 1)
      }
    push(4, 4) // 8 ビットの文字、という印
    push(length, version < 10 ? 8 : 16)
    bytes->Array.forEach(push(_, 8))
    let limit = room(version, level) * 8
    push(0, Math.Int.min(4, limit - Array.length(stream)))
    push(0, mod(8 - mod(Array.length(stream), 8), 8))
    let data = Array.fromInitializer(~length=Array.length(stream) / 8, i => stream->Array.slice(~start=i * 8, ~end=i * 8 + 8)->Array.reduce(0, (sum, b) => sum * 2 + b))
    // 余ったところは、決まった 2 つの数で埋める
    let filler = ref(0xec)
    while Array.length(data) < room(version, level) {
      data->Array.push(filler.contents)
      filler := filler.contents ^^^ 0xec ^^^ 0x11
    }
    let woven = weave(data, version, level)
    let n = size(version)
    let tried = Array.fromInitializer(~length=8, pattern => {
      let cells = paint(version, level, woven, pattern)
      (ugly(cells, n), pattern, cells)
    })
    let (_, pattern, cells) = tried->Array.reduce(tried->Field.at(0), (a, b) => {
      let ((x, _, _), (y, _, _)) = (a, b)
      y < x ? b : a
    })
    {version, level, pattern, size: n, cells}
  })
}
