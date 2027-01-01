/// 立体の表面に、三角形を張る
module Slopcad.Mesh

open System.Collections.Generic
open Slopcad.Solid

type Mesh = { Points: float[]; Faces: int[] }

/// 表面が通るマスに点を 1 つずつ置いて、となりどうしをつなぐ（Surface Nets）
let build (fine: int) (solid: Solid) : Mesh =
    let sides = [ solid.High.X - solid.Low.X; solid.High.Y - solid.Low.Y; solid.High.Z - solid.Low.Z ]
    let size = List.max sides
    // 重なるところがなければ、何も残らない
    if not (List.min sides > 0.0) then { Points = [||]; Faces = [||] }
    else
        let step = size / float fine
        // マスの角がちょうど表面に乗ると、向きが決まらない。わずかにずらす
        let ox, oy, oz = solid.Low.X - step * 1.503, solid.Low.Y - step * 1.507, solid.Low.Z - step * 1.501
        let count low high = int (ceil ((high - low) / step)) + 4
        let nx, ny, nz = count solid.Low.X solid.High.X, count solid.Low.Y solid.High.Y, count solid.Low.Z solid.High.Z
        let far: float[] = Array.create (nx * ny * nz) 1.0
        let spot x y z = (z * ny + y) * nx + x
        // 表面から遠いところは、大きなかたまりごと飛ばす
        let chunk = 8
        for z0 in 0..chunk .. nz - 1 do
            for y0 in 0..chunk .. ny - 1 do
                for x0 in 0..chunk .. nx - 1 do
                    let half = float chunk / 2.0
                    let middle = solid.Far(at (ox + (float x0 + half) * step) (oy + (float y0 + half) * step) (oz + (float z0 + half) * step))
                    let skip = abs middle > half * 1.7321 * step * solid.Stretch * 1.05 + step
                    for z in z0 .. min (nz - 1) (z0 + chunk - 1) do
                        for y in y0 .. min (ny - 1) (y0 + chunk - 1) do
                            for x in x0 .. min (nx - 1) (x0 + chunk - 1) do
                                far.[spot x y z] <- if skip then middle else solid.Far(at (ox + float x * step) (oy + float y * step) (oz + float z * step))
        let points = ResizeArray<float>()
        let faces = ResizeArray<int>()
        let owner: int[] = Array.create (nx * ny * nz) -1
        for z in 0 .. nz - 2 do
            for y in 0 .. ny - 2 do
                for x in 0 .. nx - 2 do
                    let mutable sx, sy, sz, crossed = 0.0, 0.0, 0.0, 0
                    let edge x1 y1 z1 x2 y2 z2 =
                        let a, b = far.[spot (x + x1) (y + y1) (z + z1)], far.[spot (x + x2) (y + y2) (z + z2)]
                        if (a < 0.0) <> (b < 0.0) then
                            let t = a / (a - b)
                            sx <- sx + float x1 + t * float (x2 - x1)
                            sy <- sy + float y1 + t * float (y2 - y1)
                            sz <- sz + float z1 + t * float (z2 - z1)
                            crossed <- crossed + 1
                    for i in 0..1 do
                        for j in 0..1 do
                            edge 0 i j 1 i j
                            edge i 0 j i 1 j
                            edge i j 0 i j 1
                    if crossed > 0 then
                        owner.[spot x y z] <- points.Count / 3
                        let n = float crossed
                        points.Add(ox + (float x + sx / n) * step)
                        points.Add(oy + (float y + sy / n) * step)
                        points.Add(oz + (float z + sz / n) * step)
        let quad inward a b c d =
            if inward then faces.AddRange [| a; b; c; a; c; d |] else faces.AddRange [| a; c; b; a; d; c |]
        for z in 1 .. nz - 2 do
            for y in 1 .. ny - 2 do
                for x in 1 .. nx - 2 do
                    let here = far.[spot x y z] < 0.0
                    if here <> (far.[spot (x + 1) y z] < 0.0) then quad here owner.[spot x (y - 1) (z - 1)] owner.[spot x y (z - 1)] owner.[spot x y z] owner.[spot x (y - 1) z]
                    if here <> (far.[spot x (y + 1) z] < 0.0) then quad here owner.[spot (x - 1) y (z - 1)] owner.[spot (x - 1) y z] owner.[spot x y z] owner.[spot x y (z - 1)]
                    if here <> (far.[spot x y (z + 1)] < 0.0) then quad here owner.[spot (x - 1) (y - 1) z] owner.[spot x (y - 1) z] owner.[spot x y z] owner.[spot (x - 1) y z]
        { Points = points.ToArray(); Faces = faces.ToArray() }

/// 点を、本当の表面まで引き寄せる。角がくっきりする
let sharpen (solid: Solid) (mesh: Mesh) =
    let h = 1e-3
    let points = Array.copy mesh.Points
    for i in 0..3 .. points.Length - 1 do
        for _ in 1..3 do
            let p = at points.[i] points.[i + 1] points.[i + 2]
            let d = solid.Far p
            let gx, gy, gz = solid.Far { p with X = p.X + h } - solid.Far { p with X = p.X - h }, solid.Far { p with Y = p.Y + h } - solid.Far { p with Y = p.Y - h }, solid.Far { p with Z = p.Z + h } - solid.Far { p with Z = p.Z - h }
            let square = (gx * gx + gy * gy + gz * gz) / (4.0 * h * h)
            if square > 1e-3 then
                let k = d / square / (2.0 * h) * 0.9
                points.[i] <- p.X - gx * k
                points.[i + 1] <- p.Y - gy * k
                points.[i + 2] <- p.Z - gz * k
    { mesh with Points = points }

/// 中の大きさ。三角形と原点で作る三角すいを、向きつきで足す
let volume mesh =
    let p, f = mesh.Points, mesh.Faces
    let mutable sum = 0.0
    for i in 0..3 .. f.Length - 1 do
        let a, b, c = f.[i] * 3, f.[i + 1] * 3, f.[i + 2] * 3
        sum <- sum + p.[a] * (p.[b + 1] * p.[c + 2] - p.[b + 2] * p.[c + 1]) - p.[a + 1] * (p.[b] * p.[c + 2] - p.[b + 2] * p.[c]) + p.[a + 2] * (p.[b] * p.[c + 1] - p.[b + 1] * p.[c])
    sum / 6.0

/// どの辺も、ちょうど裏と表から 1 回ずつ使われているか。使われていなければ、穴があいている
let closed mesh =
    let edges = Dictionary<string, int>()
    for i in 0..3 .. mesh.Faces.Length - 1 do
        for j in 0..2 do
            let a, b = mesh.Faces.[i + j], mesh.Faces.[i + (j + 1) % 3]
            let key, way = if a < b then $"{a} {b}", 1 else $"{b} {a}", -1
            edges.[key] <- way + (match edges.TryGetValue key with | true, n -> n | _ -> 0)
    edges.Values |> Seq.forall ((=) 0)
