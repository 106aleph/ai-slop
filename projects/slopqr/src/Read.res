// 汚れた QR コードを、直して読む
open Plan

type block = {broken: int, limit: int, ok: bool}
type found = {text: option<string>, why: string, blocks: array<block>, marks: array<bool>}

@new external decoder: (string, {"fatal": bool}) => 'a = "TextDecoder"
@send external decode: ('a, 'b) => string = "decode"
@new external pack: array<int> => 'b = "Uint8Array"

let ones = x => {
  let (left, count) = (ref(x), ref(0))
  while left.contents > 0 {
    count := count.contents + (left.contents &&& 1)
    left := left.contents >> 1
  }
  count.contents
}

// 角の目印 3 つが、見えているか
let marks = (cells, n) =>
  [(0, 0), (n - 7, 0), (0, n - 7)]->Array.map(((x0, y0)) => {
    let wrong = ref(0)
    for y in 0 to 6 {
      for x in 0 to 6 {
        let far = Math.Int.max(Math.Int.abs(x - 3), Math.Int.abs(y - 3))
        if cells->Field.at((y0 + y) * n + x0 + x) != (far != 2) {
          wrong := wrong.contents + 1
        }
      }
    }
    wrong.contents <= 9
  })

let read = (cells: array<bool>, n): found => {
  let version = (n - 17) / 4
  let plan = map(version)
  let seen = marks(cells, n)
  let fail = (why, blocks) => {text: None, why, blocks, marks: seen}
  // 強さともようを、2 か所から読む。いちばん近いものを選ぶ
  let votes = levels->Array.flatMap(level =>
    Array.fromInitializer(~length=8, pattern => {
      let code = format(level, pattern)
      let sums = [0, 0]
      plan->Array.forEachWithIndex((cell, i) =>
        switch cell {
        | Format(k) =>
          if cells->Field.at(i) != ((code >> k &&& 1) == 1) {
            let (x, y) = (mod(i, n), i / n)
            let side = x < 9 && y < 9 ? 0 : 1
            sums->Array.setUnsafe(side, sums->Field.at(side) + 1)
          }
        | _ => ()
        }
      )
      (Math.Int.min(sums->Field.at(0), sums->Field.at(1)), level, pattern)
    })
  )
  let (off, level, pattern) = votes->Array.reduce((99, L, 0), (a, b) => {
    let ((x, _, _), (y, _, _)) = (a, b)
    y < x ? b : a
  })
  if off > 3 {
    fail("どのもようで書いたかが、読めない", [])
  } else {
    let way = road(version, plan)
    let bytes = Array.fromInitializer(~length=Array.length(way) / 8, k => {
      let sum = ref(0)
      for b in 0 to 7 {
        let i = way->Field.at(k * 8 + b)
        sum := sum.contents * 2 + (cells->Field.at(i) != flips(pattern, mod(i, n), i / n) ? 1 : 0)
      }
      sum.contents
    })
    let (count, spare) = (piecesOf(version, level), spareOf(version, level))
    let data = Array.length(bytes) - count * spare
    let (short, longer) = (data / count, mod(data, count))
    // 互いちがいに並んだものを、かたまりに戻す
    let blocks = Array.fromInitializer(~length=count, i => {
      let size = short + (i >= count - longer ? 1 : 0)
      let head = Array.fromInitializer(~length=size, k => bytes->Field.at(k < short ? k * count + i : short * count + i - (count - longer)))
      Array.concat(head, Array.fromInitializer(~length=spare, k => bytes->Field.at(data + k * count + i)))
    })
    let fixed = blocks->Array.map(Repair.fix(_, spare))
    let report = fixed->Array.map(one =>
      switch one {
      | Some((_, broken)) => {broken, limit: spare / 2, ok: true}
      | None => {broken: spare / 2 + 1, limit: spare / 2, ok: false}
      }
    )
    if fixed->Array.some(Option.isNone) {
      fail("壊れすぎて、直せない", report)
    } else {
      let all = fixed->Array.flatMap(one => one->Option.mapOr([], ((b, _)) => b->Array.slice(~start=0, ~end=Array.length(b) - spare)))
      let at = ref(0)
      let take = size => {
        let sum = ref(0)
        for _ in 1 to size {
          let byte = all->Array.get(at.contents / 8)->Option.getOr(0)
          sum := sum.contents * 2 + (byte >> (7 - mod(at.contents, 8)) &&& 1)
          at := at.contents + 1
        }
        sum.contents
      }
      if take(4) != 4 {
        fail("知らない書き方", report)
      } else {
        let length = take(version < 10 ? 8 : 16)
        let bytes = Array.fromInitializer(~length=Math.Int.min(length, Array.length(all)), _ => take(8))
        switch decoder("utf-8", {"fatal": true})->decode(pack(bytes)) {
        | text => {text: Some(text), why: "", blocks: report, marks: seen}
        | exception _ => fail("文字にならない", report)
        }
      }
    }
  }
}
