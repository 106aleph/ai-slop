(* 正規表現を読んで、木にする。文字は Unicode の番号で扱う。 *)

type set = (int * int) list (* 小さい順に並んだ、重ならない範囲 *)

type t =
  | Empty
  | Set of set
  | Cat of t * t
  | Alt of t * t
  | Star of t
  | Group of int * t (* ( )。左から 1、2、3… *)
  | Absent of t (* (?~x)。x をどこにも含まない、いちばん自由な文字の並び *)
  | Start (* ^ *)
  | End (* $ *)

exception Bad of int * string

let top = 0x10FFFF

(* 範囲を並べて、くっつくものをまとめる *)
let tidy (ranges : set) : set =
  let rec join = function
    | (a, b) :: (c, d) :: rest when c <= b + 1 -> join ((a, max b d) :: rest)
    | one :: rest -> one :: join rest
    | [] -> []
  in
  join (List.sort compare (List.filter (fun (a, b) -> a <= b) ranges))

let invert (ranges : set) : set =
  let rec go from = function
    | [] -> if from <= top then [ (from, top) ] else []
    | (a, b) :: rest -> if from < a then (from, a - 1) :: go (b + 1) rest else go (b + 1) rest
  in
  go 0 (tidy ranges)

let code = Char.code
let digits = [ (code '0', code '9') ]
let word = tidy ((code 'a', code 'z') :: (code 'A', code 'Z') :: (code '_', code '_') :: digits)
let space = tidy [ (9, 13); (32, 32); (0x3000, 0x3000) ]
let any = invert [ (10, 10) ]
let hiragana = [ (0x3041, 0x309F) ]
let katakana = [ (0x30A0, 0x30FF) ]
let kanji = [ (0x3005, 0x3005); (0x3400, 0x4DBF); (0x4E00, 0x9FFF) ]

(* 壊れた UTF-8 は、1 バイトずつ U+FFFD として読む *)
let decode text at =
  let d = String.get_utf_8_uchar text at in
  (Uchar.to_int (Uchar.utf_decode_uchar d), Uchar.utf_decode_length d)

let rec repeat node low high =
  match (low, high) with
  | 0, None -> Star node
  | 0, Some 0 -> Empty
  (* x{0,3} は (x(x(x)?)?)?。こうすると、枝が増えすぎない *)
  | 0, Some n -> Alt (Cat (node, repeat node 0 (Some (n - 1))), Empty)
  | n, _ -> Cat (node, repeat node (n - 1) (Option.map pred high))

(* 木の大きさ *)
let rec weight = function Cat (a, b) | Alt (a, b) -> weight a + weight b + 1 | Star a | Group (_, a) -> weight a + 1 | Absent a -> weight a + 2 | _ -> 1

(* 大文字と小文字を区別しないときは、両方を入れておく *)
let fold_case ranges =
  let shift (a, b) (c, d) by = (max a c + by, min b d + by) in
  tidy (ranges @ List.concat_map (fun r -> [ shift r (code 'a', code 'z') (-32); shift r (code 'A', code 'Z') 32 ]) ranges)

(* 木と、( ) の数を返す *)
let parse ?(ignore_case = false) source =
  let length = String.length source in
  let at = ref 0 and groups = ref 0 in
  let bad why = raise (Bad (!at, why)) in
  let peek () = if !at < length then fst (decode source !at) else -1 in
  let next () =
    if !at >= length then bad "途中で終わっています";
    let c, n = decode source !at in
    at := !at + n;
    c
  in
  let eat c = if peek () = code c then (incr at; true) else false in
  let literal ranges = Set (if ignore_case then fold_case ranges else tidy ranges) in
  let number () =
    let start = !at in
    while peek () >= code '0' && peek () <= code '9' do incr at done;
    if !at = start then None else Some (if !at - start > 4 then 9999 else int_of_string (String.sub source start (!at - start)))
  in
  let hex count =
    let value = ref 0 in
    for _ = 1 to count do
      let c = next () in
      let digit = if c >= 48 && c <= 57 then c - 48 else if c lor 32 >= 97 && c lor 32 <= 102 then (c lor 32) - 87 else bad "16 進数ではありません" in
      value := (!value * 16) + digit
    done;
    !value
  in
  (* \ の後ろ。文字の集まりを返す *)
  let escape () =
    if !at >= length then bad "\\ の後ろがありません";
    let c = next () in
    match if c < 128 then Char.chr c else '\000' with
    | 'd' -> digits | 'D' -> invert digits | 'w' -> word | 'W' -> invert word | 's' -> space | 'S' -> invert space
    | 'n' -> [ (10, 10) ] | 't' -> [ (9, 9) ] | 'r' -> [ (13, 13) ]
    | 'x' -> let v = hex 2 in [ (v, v) ]
    | 'u' -> let v = hex 4 in [ (v, v) ]
    | 'h' -> hiragana | 'k' -> katakana | 'j' -> kanji
    | '1' .. '9' -> bad "前に出たものをもう一度（\\1 など）は、使えません"
    | 'a' .. 'z' | 'A' .. 'Z' -> bad (Printf.sprintf "\\%c は知りません" (Char.chr c))
    | _ -> [ (c, c) ]
  in
  let bracket () =
    let start = !at - 1 in
    let negative = eat '^' in
    let item () = if eat '\\' then escape () else let c = next () in [ (c, c) ] in
    let rec go found first =
      if !at >= length then (at := start; bad "[ が閉じていません")
      else if (not first) && eat ']' then found
      else
        match item () with
        | [ (a, b) ] when a = b && peek () = code '-' && !at + 1 < length && source.[!at + 1] <> ']' -> (
            incr at;
            match item () with
            | [ (c, d) ] when c = d -> if c < a then bad "範囲が逆です" else go ((a, c) :: found) false
            | _ -> bad "範囲の終わりが文字ではありません")
        | ranges -> go (ranges @ found) false
    in
    let ranges = go [] true in
    let ranges = if ignore_case then fold_case ranges else tidy ranges in
    Set (if negative then invert ranges else ranges)
  in
  let rec alternatives depth =
    if depth > 200 then bad "かっこが深すぎます";
    let left = sequence depth in
    if eat '|' then Alt (left, alternatives depth) else left
  and sequence depth =
    if peek () < 0 || peek () = code '|' || peek () = code ')' then Empty
    else
      let one = suffix depth (atom depth) in
      match sequence depth with Empty -> one | rest -> Cat (one, rest)
  and suffix depth node =
    let many low high =
      (* くり返しの中のくり返しで、爆発しないように *)
      if weight node * (match high with Some n -> n | None -> low + 1) > 20000 then bad "くり返しが多すぎます";
      (match node with Start | End -> bad "^ と $ は、くり返せません" | _ -> ());
      ignore (eat '?' && bad "短いほうを選ぶ書き方（*? など）は、使えません");
      suffix depth (repeat node low high)
    in
    if eat '*' then many 0 None
    else if eat '+' then many 1 None
    else if eat '?' then many 0 (Some 1)
    else if peek () = code '{' then begin
      let start = !at in
      incr at;
      let low = number () in
      let high = if eat ',' then number () else low in
      if eat '}' && (low <> None || high <> None) then begin
        let low = Option.value low ~default:0 in
        (match high with Some h when h < low -> bad "{ } の中が逆です" | _ -> ());
        if low > 1000 || Option.value high ~default:0 > 1000 then bad "くり返しは 1000 回までです";
        many low high
      end
      else begin
        (* {} の形でなければ、ただの文字 *)
        at := start;
        node
      end
    end
    else node
  and atom depth =
    let c = next () in
    match if c < 128 then Char.chr c else 'x' with
    | '(' ->
        let start = !at - 1 in
        let wrap =
          if not (eat '?') then begin incr groups; let n = !groups in fun tree -> Group (n, tree) end
          else if eat ':' then Fun.id
          else if eat '~' then fun tree -> Absent tree
          else bad "(? の後ろは : と ~ だけ使えます"
        in
        let inside = alternatives (depth + 1) in
        if eat ')' then wrap inside else (at := start; bad "( が閉じていません")
    | '[' -> bracket ()
    | '.' -> Set any
    | '^' -> Start
    | '$' -> End
    | '\\' -> literal (escape ())
    | '*' | '+' | '?' -> decr at; bad "くり返すものがありません"
    | _ -> literal [ (c, c) ]
  in
  let tree = alternatives 0 in
  if !at < length then bad "( がないのに ) があります";
  (tree, !groups)
