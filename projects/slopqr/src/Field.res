// 0 から 255 までだけで、足し算もかけ算もできる世界。足し算は、ビットごとのちがいを取る
let exp = Array.make(~length=512, 0)
let log = Array.make(~length=256, 0)

let _ = {
  let x = ref(1)
  for i in 0 to 254 {
    exp->Array.setUnsafe(i, x.contents)
    exp->Array.setUnsafe(i + 255, x.contents)
    log->Array.setUnsafe(x.contents, i)
    x := x.contents << 1
    if x.contents > 255 {
      x := x.contents ^^^ 0x11d
    }
  }
}

let at = (list, i) => list->Array.getUnsafe(i)
let pow = n => exp->at(mod(mod(n, 255) + 255, 255))
let times = (a, b) => a == 0 || b == 0 ? 0 : exp->at(log->at(a) + log->at(b))
let over = (a, b) => a == 0 ? 0 : exp->at(log->at(a) + 255 - log->at(b))

// 式は、係数を、次数の低いほうから並べた列
let valueAt = (poly, x) => poly->Array.reduceRight(0, (sum, c) => times(sum, x) ^^^ c)
