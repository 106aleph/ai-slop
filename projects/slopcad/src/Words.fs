/// 日本語の書き方を読んで、立体にする
module Slopcad.Words

open System
open Slopcad.Solid

exception Mistake of line: int * why: string

type Token =
    | Number of float
    | Name of string
    | Mark of string

/// 読んだ言葉と、あった行
type private Word = { Token: Token; Line: int }

let private marks = [ "|>"; "("; ")"; "="; "+"; "-"; "*"; "/" ]

let private split (text: string) =
    let words = ResizeArray<Word>()
    let isDigit c = c >= '0' && c <= '9'
    for number, line in text.Split '\n' |> Seq.indexed do
        // 「//」から後ろは、覚え書き
        let line = match line.IndexOf "//" with -1 -> line | i -> line.Substring(0, i)
        let mutable i = 0
        let take ok = (let from = i in (while i < line.Length && ok line.[i] do i <- i + 1); line.Substring(from, i - from))
        while i < line.Length do
            let c = line.[i]
            if Char.IsWhiteSpace c then i <- i + 1
            elif isDigit c then
                let word = take (fun c -> isDigit c || c = '.')
                match Double.TryParse word with
                | true, value -> words.Add { Token = Number value; Line = number + 1 }
                | _ -> raise (Mistake(number + 1, $"「{word}」は、数として読めません"))
            else
                match marks |> List.tryFind (fun mark -> String.Compare(line.Substring i, 0, mark, 0, mark.Length, StringComparison.Ordinal) = 0) with
                | Some mark -> words.Add { Token = Mark mark; Line = number + 1 }; i <- i + mark.Length
                | None -> words.Add { Token = Name(take (fun c -> not (Char.IsWhiteSpace c) && not ("|()=+*/".Contains(string c)))); Line = number + 1 }
        words.Add { Token = Mark "\n"; Line = number + 1 }
    List.ofSeq words

type Value =
    | Amount of float
    | Shape of Solid

type private Kind =
    | N
    | S

/// 使える言葉。数と立体を、いくつ、どの順で受け取るか。「|>」で渡ってくるものは、いちばん後ろ
let private tools: Map<string, Kind list * (float list -> Solid list -> Solid)> =
    let n count make = List.replicate count N, make
    Map [
        "球", n 1 (fun n _ -> ball n.[0])
        "箱", n 3 (fun n _ -> block n.[0] n.[1] n.[2])
        "円柱", n 2 (fun n _ -> pillar n.[0] n.[1])
        "円すい", n 3 (fun n _ -> cone n.[0] n.[1] n.[2])
        "輪", n 2 (fun n _ -> ring n.[0] n.[1])
        "動かす", ([ N; N; N; S ], fun n s -> move n.[0] n.[1] n.[2] s.[0])
        "上へ", ([ N; S ], fun n s -> move 0.0 0.0 n.[0] s.[0])
        "回す", ([ N; N; N; S ], fun n s -> turn n.[0] n.[1] n.[2] s.[0])
        "大きく", ([ N; S ], fun n s -> grow n.[0] s.[0])
        "足す", ([ S; S ], fun _ s -> join s.[1] s.[0])
        "引く", ([ S; S ], fun _ s -> cut s.[1] s.[0])
        "重なり", ([ S; S ], fun _ s -> common s.[1] s.[0])
        "とかす", ([ N; S; S ], fun n s -> melt n.[0] s.[1] s.[0])
        "ふくらます", ([ N; S ], fun n s -> swell n.[0] s.[0])
        "くり抜く", ([ N; S ], fun n s -> hollow n.[0] s.[0])
        "ねじる", ([ N; S ], fun n s -> twist n.[0] s.[0])
        "並べる", ([ N; N; N; N; S ], fun n s -> row (int n.[0]) n.[1] n.[2] n.[3] s.[0])
        "ぐるり", ([ N; N; S ], fun n s -> circle (int n.[0]) n.[1] s.[0])
    ]

/// 0 以下では困る数
let private positive = Map [ "球", [ 0 ]; "箱", [ 0; 1; 2 ]; "円柱", [ 0; 1 ]; "円すい", [ 2 ]; "輪", [ 0; 1 ]; "大きく", [ 0 ]; "とかす", [ 0 ]; "くり抜く", [ 0 ]; "並べる", [ 0 ]; "ぐるり", [ 0 ] ]

let read (text: string) : Solid =
    let mutable left = split (text.Normalize System.Text.NormalizationForm.FormKC)
    let mutable names: Map<string, Value> = Map.empty
    let line () = match left with word :: _ -> word.Line | [] -> text.Split('\n').Length
    let fail why = raise (Mistake(line (), why))
    let peek () = match left with word :: _ -> word.Token | [] -> Mark "\n"
    let next () = left <- List.tail left
    let skip () = while (not left.IsEmpty && peek () = Mark "\n") do next ()
    /// 次の行が「|>」で始まるなら、続きとして読む
    let rec piped () =
        let rest = left |> List.skipWhile (fun word -> word.Token = Mark "\n")
        match rest with
        | { Token = Mark "|>" } :: _ -> left <- rest; true
        | _ -> false

    let rec expression () =
        let mutable value = sum ()
        while piped () do
            next ()
            skip ()
            match peek () with
            | Name name when tools.ContainsKey name -> next (); value <- call name (Some value)
            | _ -> fail "「|>」のあとには、「動かす」などの、することを書いてください"
        value
    and sum () =
        let mutable value = product ()
        while (match peek () with Mark("+" | "-") -> true | _ -> false) do
            let plus = peek () = Mark "+"
            next ()
            value <- Amount(let a, b = number value, number (product ()) in if plus then a + b else a - b)
        value
    and product () =
        let mutable value = one ()
        while (match peek () with Mark("*" | "/") -> true | _ -> false) do
            let times = peek () = Mark "*"
            next ()
            let a, b = number value, number (one ())
            if not times && b = 0.0 then fail "0 では割れません"
            value <- Amount(if times then a * b else a / b)
        value
    and one () =
        match peek () with
        | Number value -> next (); Amount value
        | Mark "-" -> next (); Amount -(number (one ()))
        | Mark "(" ->
            next ()
            skip ()
            let value = expression ()
            skip ()
            if peek () <> Mark ")" then fail "「)」がありません"
            next ()
            value
        | Name name when names.ContainsKey name -> next (); names.[name]
        | Name name when tools.ContainsKey name -> next (); call name None
        | Name name -> fail $"「{name}」は、知りません"
        | Mark "\n" -> fail "途中で終わっています"
        | Mark mark -> fail $"「{mark}」が、変なところにあります"
    and number value =
        match value with
        | Amount value -> value
        | Shape _ -> fail "ここには、数を書いてください"
    and call name given =
        let here = line ()
        let wanted, make = tools.[name]
        let wanted = if given.IsSome then List.take (wanted.Length - 1) wanted else wanted
        if given.IsSome && not (List.contains S (fst tools.[name])) then fail $"「{name}」は、形そのものなので、「|>」では渡せません。「足す (…)」としてください"
        let values =
            [ for i, kind in List.indexed wanted do
                  if peek () = Mark "\n" then fail $"「{name}」には、あと {wanted.Length - i} ついります"
                  match kind, one () with
                  | N, Shape _ -> fail $"「{name}」の {i + 1} つ目は、数です"
                  | S, Amount _ -> fail $"「{name}」の {i + 1} つ目は、形です"
                  | _, value -> value ]
            @ Option.toList given
        let numbers = values |> List.choose (function Amount value -> Some value | _ -> None)
        let solids = values |> List.choose (function Shape value -> Some value | _ -> None)
        if solids.Length <> (fst tools.[name] |> List.filter ((=) S) |> List.length) then raise (Mistake(here, $"「{name}」に渡ってきたのは、形ではなく数です"))
        if numbers |> List.exists (fun n -> not (abs n <= 10000.0)) then raise (Mistake(here, "10 メートルより大きいものは、置く場所がありません"))
        for i in positive |> Map.tryFind name |> Option.defaultValue [] do
            if numbers.[i] <= 0.0 then raise (Mistake(here, $"「{name}」の {i + 1} つ目は、0 より大きくしてください"))
        if (name = "並べる" || name = "ぐるり") && (numbers.[0] < 1.0 || numbers.[0] > 60.0) then raise (Mistake(here, "並べるのは、60 個までです"))
        if name = "円すい" && (min numbers.[0] numbers.[1] < 0.0 || max numbers.[0] numbers.[1] <= 0.0) then raise (Mistake(here, "「円すい」の半径は、どちらかを 0 より大きくしてください"))
        Shape(make numbers solids)

    let mutable last = None
    skip ()
    while not left.IsEmpty do
        match left with
        | { Token = Name name } :: { Token = Mark "=" } :: rest ->
            if tools.ContainsKey name then fail $"「{name}」は、もう使われている言葉です"
            left <- rest
            let value = expression ()
            names <- names.Add(name, value)
            (match value with Shape shape -> last <- Some shape | _ -> ())
        | _ -> (match expression () with Shape shape -> last <- Some shape | Amount _ -> fail "数だけでは、形になりません")
        if peek () <> Mark "\n" then fail "行の終わりに、よけいなものがあります"
        skip ()
    match last with
    | Some shape -> shape
    | None -> fail "形が、まだ 1 つもありません"
