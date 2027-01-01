/// 立体。「その点から表面まで、どれだけ離れているか」を答える関数で表す。中はマイナス
module Slopcad.Solid

[<Struct>]
type Point = { X: float; Y: float; Z: float }

let at x y z = { X = x; Y = y; Z = z }

type Solid =
    { Far: Point -> float
      Low: Point
      High: Point
      /// 答えが、本当の距離の何倍まで大きくなりうるか。ねじると大きくなる
      Stretch: float }

let private long x y z = sqrt (x * x + y * y + z * z)
let private rad degree = degree * System.Math.PI / 180.0
let private box3 x y z = at -x -y -z, at x y z
let private solid (low, high) far = { Far = far; Low = low; High = high; Stretch = 1.0 }

// ---- もとになる形。どれも、まん中が原点。円柱と箱は、床に置く ----
let ball r = solid (box3 r r r) (fun p -> long p.X p.Y p.Z - r)

let private inside (dx: float) (dy: float) (dz: float) =
    long (max dx 0.0) (max dy 0.0) (max dz 0.0) + min (max dx (max dy dz)) 0.0

let block x y z =
    let hx, hy, hz = x / 2.0, y / 2.0, z / 2.0
    solid (at -hx -hy 0.0, at hx hy z) (fun p -> inside (abs p.X - hx) (abs p.Y - hy) (abs (p.Z - hz) - hz))

let cone r1 r2 h =
    // 断面の台形までの距離
    let wide = max r1 r2
    let slope = sqrt ((r1 - r2) * (r1 - r2) + h * h)
    let nx, nz = h / slope, (r1 - r2) / slope
    let far p =
        let q = sqrt (p.X * p.X + p.Y * p.Y)
        let side = (q - r1) * nx + p.Z * nz
        let along = (p.Z * h - (q - r1) * (r1 - r2)) / (slope * slope)
        if side > 0.0 && along >= 0.0 && along <= 1.0 then side
        elif p.Z <= 0.0 then inside (q - r1) -p.Z 0.0 |> fun d -> if q > r1 then sqrt ((q - r1) * (q - r1) + p.Z * p.Z) else max d -p.Z
        elif p.Z >= h then (if q > r2 then sqrt ((q - r2) * (q - r2) + (p.Z - h) * (p.Z - h)) else p.Z - h)
        elif side > 0.0 then
            let dx1, dz1, dx2, dz2 = q - r1, p.Z, q - r2, p.Z - h
            sqrt (min (dx1 * dx1 + dz1 * dz1) (dx2 * dx2 + dz2 * dz2))
        else max side (max -p.Z (p.Z - h))
    solid (at -wide -wide 0.0, at wide wide h) far

let pillar r h =
    solid (at -r -r 0.0, at r r h) (fun p ->
        let dx, dz = sqrt (p.X * p.X + p.Y * p.Y) - r, abs (p.Z - h / 2.0) - h / 2.0
        let ox, oz = max dx 0.0, max dz 0.0
        sqrt (ox * ox + oz * oz) + min (max dx dz) 0.0)

let ring big small =
    let wide = big + small
    solid (box3 wide wide small) (fun p ->
        let q = sqrt (p.X * p.X + p.Y * p.Y) - big
        sqrt (q * q + p.Z * p.Z) - small)

// ---- 動かす ----
let move x y z s =
    { s with
        Far = fun p -> s.Far(at (p.X - x) (p.Y - y) (p.Z - z))
        Low = at (s.Low.X + x) (s.Low.Y + y) (s.Low.Z + z)
        High = at (s.High.X + x) (s.High.Y + y) (s.High.Z + z) }

let private corners s =
    [ for x in [ s.Low.X; s.High.X ] do
          for y in [ s.Low.Y; s.High.Y ] do
              for z in [ s.Low.Z; s.High.Z ] -> at x y z ]

let private around points =
    let pick f g = points |> List.map g |> List.reduce f
    at (pick min (fun p -> p.X)) (pick min (fun p -> p.Y)) (pick min (fun p -> p.Z)), at (pick max (fun p -> p.X)) (pick max (fun p -> p.Y)) (pick max (fun p -> p.Z))

/// 横、縦、上の順に、それぞれを軸にして回す
let turn x y z s =
    let (sx, cx), (sy, cy), (sz, cz) = (sin (rad x), cos (rad x)), (sin (rad y), cos (rad y)), (sin (rad z), cos (rad z))
    let there p =
        let p = at p.X (p.Y * cx - p.Z * sx) (p.Y * sx + p.Z * cx)
        let p = at (p.X * cy + p.Z * sy) p.Y (p.Z * cy - p.X * sy)
        at (p.X * cz - p.Y * sz) (p.X * sz + p.Y * cz) p.Z
    let back p =
        let p = at (p.X * cz + p.Y * sz) (p.Y * cz - p.X * sz) p.Z
        let p = at (p.X * cy - p.Z * sy) p.Y (p.Z * cy + p.X * sy)
        at p.X (p.Y * cx + p.Z * sx) (p.Z * cx - p.Y * sx)
    let low, high = corners s |> List.map there |> around
    { s with Far = back >> s.Far; Low = low; High = high }

let grow k s =
    let big p = at (p.X * k) (p.Y * k) (p.Z * k)
    { s with Far = (fun p -> k * s.Far(at (p.X / k) (p.Y / k) (p.Z / k))); Low = big s.Low; High = big s.High }

// ---- 組み合わせる ----
let private outer a b =
    at (min a.Low.X b.Low.X) (min a.Low.Y b.Low.Y) (min a.Low.Z b.Low.Z), at (max a.High.X b.High.X) (max a.High.Y b.High.Y) (max a.High.Z b.High.Z)

let join a b =
    let low, high = outer a b
    { Far = (fun p -> min (a.Far p) (b.Far p)); Low = low; High = high; Stretch = max a.Stretch b.Stretch }

/// つぎ目を、幅 k でなめらかにつなぐ
let melt k a b =
    let low, high = outer a b
    let far p =
        let x, y = a.Far p, b.Far p
        let h = max 0.0 (k - abs (x - y)) / k
        min x y - h * h * k / 4.0
    { Far = far; Low = at (low.X - k / 4.0) (low.Y - k / 4.0) (low.Z - k / 4.0); High = at (high.X + k / 4.0) (high.Y + k / 4.0) (high.Z + k / 4.0); Stretch = max a.Stretch b.Stretch }

let cut a b = { a with Far = (fun p -> max (a.Far p) -(b.Far p)); Stretch = max a.Stretch b.Stretch }

let common a b =
    { Far = (fun p -> max (a.Far p) (b.Far p))
      Low = at (max a.Low.X b.Low.X) (max a.Low.Y b.Low.Y) (max a.Low.Z b.Low.Z)
      High = at (min a.High.X b.High.X) (min a.High.Y b.High.Y) (min a.High.Z b.High.Z)
      Stretch = max a.Stretch b.Stretch }

// ---- 変える ----
/// 外へ r だけふくらませる。角は丸くなる
let swell r s =
    { s with Far = (fun p -> s.Far p - r); Low = at (s.Low.X - r) (s.Low.Y - r) (s.Low.Z - r); High = at (s.High.X + r) (s.High.Y + r) (s.High.Z + r) }

/// 厚さ t の皮だけ残す。大きさは変わらない
let hollow t s = { s with Far = fun p -> let d = s.Far p in max d (-d - t) }

/// 高さ 1 につき、degree 度ずつ回す
let twist degree s =
    let wide = corners s |> List.map (fun p -> sqrt (p.X * p.X + p.Y * p.Y)) |> List.max
    let pull = wide * abs (rad degree)
    { Far = (fun p -> let a = -(rad degree) * p.Z in s.Far(at (p.X * cos a - p.Y * sin a) (p.X * sin a + p.Y * cos a) p.Z))
      Low = at -wide -wide s.Low.Z
      High = at wide wide s.High.Z
      Stretch = s.Stretch * sqrt (1.0 + pull * pull) }

let many parts = parts |> List.reduce join
let row n x y z s = many [ for i in 0 .. n - 1 -> move (x * float i) (y * float i) (z * float i) s ]
let circle n r s = many [ for i in 0 .. n - 1 -> s |> move r 0.0 0.0 |> turn 0.0 0.0 (360.0 * float i / float n) ]
