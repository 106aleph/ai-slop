/// 外から使うところ
module Slopcad.Main

open Slopcad

/// 読んで、三角形にする。まちがいがあれば、line と why が入る
let make (text: string) (fine: int) =
    try
        let solid = Words.read text
        let mesh = Mesh.build fine solid |> Mesh.sharpen solid
        {| points = mesh.Points; faces = mesh.Faces; volume = Mesh.volume mesh; line = 0; why = "" |}
    with Words.Mistake(line, why) -> {| points = [||]; faces = [||]; volume = 0.0; line = line; why = why |}

let closed points faces = Mesh.closed { Points = points; Faces = faces }
