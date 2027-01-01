// リード・ソロモン符号。余分な n バイトを付けておくと、どこかが n / 2 バイトまで壊れても、元に戻せる
open Field

// 余分なバイトを作る
let extra = (data, n) => {
  // (x - a^0)(x - a^1)… を、次数の高いほうから並べる
  let divisor = ref([1])
  for i in 0 to n - 1 {
    let old = divisor.contents
    divisor := Array.fromInitializer(~length=i + 2, k =>
        (k <= i ? old->at(k) : 0) ^^^ (k > 0 ? times(old->at(k - 1), pow(i)) : 0)
      )
  }
  let rest = Array.make(~length=n, 0)
  data->Array.forEach(byte => {
    let lead = byte ^^^ rest->at(0)
    for k in 0 to n - 1 {
      let next = k + 1 < n ? rest->at(k + 1) : 0
      rest->Array.setUnsafe(k, next ^^^ times(divisor.contents->at(k + 1), lead))
    }
  })
  rest
}

// 壊れたところを直す。直した列と、直した数を返す。壊れすぎていたら None
let fix = (block: array<int>, n) => {
  let size = Array.length(block)
  let signs = Array.fromInitializer(~length=n, i => block->Array.reduce(0, (sum, c) => times(sum, pow(i)) ^^^ c))
  if signs->Array.every(s => s == 0) {
    Some((block, 0))
  } else {
    // バーレカンプ・マッシー法。壊れた場所を答えに持つ式を、1 つずつ合わせて育てる
    let places = ref([1])
    let before = ref([1])
    let (count, gap, last) = (ref(0), ref(1), ref(1))
    for i in 0 to n - 1 {
      let off = ref(signs->at(i))
      for k in 1 to count.contents {
        off := off.contents ^^^ times(places.contents->Array.get(k)->Option.getOr(0), signs->at(i - k))
      }
      if off.contents == 0 {
        gap := gap.contents + 1
      } else {
        let scale = over(off.contents, last.contents)
        let now = places.contents
        let length = Math.Int.max(Array.length(now), Array.length(before.contents) + gap.contents)
        places := Array.fromInitializer(~length, k =>
            now->Array.get(k)->Option.getOr(0) ^^^
              times(scale, k < gap.contents ? 0 : before.contents->Array.get(k - gap.contents)->Option.getOr(0))
          )
        if 2 * count.contents <= i {
          count := i + 1 - count.contents
          before := now
          last := off.contents
          gap := 1
        } else {
          gap := gap.contents + 1
        }
      }
    }
    let holes = Array.fromInitializer(~length=size, i => i)->Array.filter(i => valueAt(places.contents, pow(-(size - 1 - i))) == 0)
    if count.contents * 2 > n || Array.length(holes) != count.contents {
      None
    } else {
      // フォーニー法。その場所に、いくつ足せば直るか
      let amount = Array.fromInitializer(~length=n, i => {
        let sum = ref(0)
        for k in 0 to i {
          sum := sum.contents ^^^ times(places.contents->Array.get(k)->Option.getOr(0), signs->at(i - k))
        }
        sum.contents
      })
      let slope = places.contents->Array.mapWithIndex((c, k) => mod(k, 2) == 1 ? c : 0)
      let fixed = Array.copy(block)
      holes->Array.forEach(i => {
        let back = pow(-(size - 1 - i))
        // slope は x をかけたままなので、ちょうど 1 つ打ち消し合う
        let add = over(valueAt(amount, back), valueAt(slope, back))
        fixed->Array.setUnsafe(i, fixed->at(i) ^^^ add)
      })
      let clean = Array.fromInitializer(~length=n, i => i)->Array.every(i => fixed->Array.reduce(0, (sum, c) => times(sum, pow(i)) ^^^ c) == 0)
      clean ? Some((fixed, count.contents)) : None
    }
  }
}
