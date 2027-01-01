(* 木を NFA にして、DFA にして、状態を減らす。DFA なので、どんな入力でも、長さに比例した時間で終わる。 *)
open Syntax
module Ints = Set.Make (Int)

(* ---- NFA。Thompson の作り方 ---- *)

type edge = On of set * int | Free of int | If_start of int | If_end of int
type nfa = { edges : edge list array; first : int; last : int }

exception Too_big

let nfa_of tree =
  let all = ref [||] and count = ref 0 in
  let fresh () =
    if !count >= Array.length !all then all := Array.append !all (Array.make (max 64 (Array.length !all)) []);
    incr count;
    !count - 1
  in
  let link from edge = !all.(from) <- edge :: !all.(from) in
  (* from から始まって、終わりの状態を返す *)
  let rec build tree from =
    match tree with
    | Empty -> from
    | Cat (a, b) -> build b (build a from)
    | Set ranges -> step from (fun to_ -> On (ranges, to_))
    | Start -> step from (fun to_ -> If_start to_)
    | End -> step from (fun to_ -> If_end to_)
    | Alt (a, b) ->
        let left = fresh () and right = fresh () and out = fresh () in
        link from (Free left);
        link from (Free right);
        link (build a left) (Free out);
        link (build b right) (Free out);
        out
    | Star a ->
        let inside = fresh () and out = fresh () in
        link from (Free inside);
        link inside (Free out);
        link (build a inside) (Free inside);
        out
  and step from edge = let to_ = fresh () in link from (edge to_); to_ in
  let first = fresh () in
  let last = build tree first in
  { edges = Array.sub !all 0 !count; first; last }

(* ---- 文字の組分け。区別しなくてよい文字を、同じ組にする ---- *)

let classes nfa =
  let cuts = ref (Ints.singleton 0) in
  Array.iter (List.iter (function On (ranges, _) -> List.iter (fun (a, b) -> cuts := Ints.add a (Ints.add (b + 1) !cuts)) ranges | _ -> ())) nfa.edges;
  Array.of_list (List.filter (fun c -> c <= top) (Ints.elements !cuts))

(* 組の番号。二分探索 *)
let class_of starts c =
  let low = ref 0 and high = ref (Array.length starts - 1) in
  while !low < !high do
    let middle = (!low + !high + 1) / 2 in
    if starts.(middle) <= c then low := middle else high := middle - 1
  done;
  !low

(* ---- DFA ---- *)

type dfa = {
  starts : int array; (* 組の始まりの文字 *)
  next : int array array; (* 状態 → 組 → 次の状態。-1 なら行き止まり *)
  accept : bool array; (* ここで終わってよい *)
  accept_end : bool array; (* 行の終わりなら、ここで終わってよい *)
  at_start : int; (* 行の頭から始めるとき *)
  inside : int; (* 途中から始めるとき *)
}

let closure nfa ~start ~finish seeds =
  let seen = ref Ints.empty in
  let rec go i =
    if not (Ints.mem i !seen) then begin
      seen := Ints.add i !seen;
      List.iter (function Free j -> go j | If_start j -> if start then go j | If_end j -> if finish then go j | On _ -> ()) nfa.edges.(i)
    end
  in
  Ints.iter go seeds;
  !seen

let dfa_of ?(limit = 5000) nfa =
  let starts = classes nfa in
  let ids = Hashtbl.create 64 and order = Queue.create () and rows = ref [] in
  let id set =
    match Hashtbl.find_opt ids set with
    | Some i -> i
    | None ->
        let i = Hashtbl.length ids in
        if i >= limit then raise Too_big;
        Hashtbl.add ids set i;
        Queue.add set order;
        i
  in
  let close ?(start = false) seeds = closure nfa ~start ~finish:false seeds in
  let seed = Ints.singleton nfa.first in
  let at_start = id (Ints.elements (close ~start:true seed)) in
  let inside = id (Ints.elements (close seed)) in
  while not (Queue.is_empty order) do
    let members = Queue.pop order in
    let set = Ints.of_list members in
    let row =
      Array.map
        (fun c ->
          let to_ = List.fold_left (fun found i -> List.fold_left (fun found edge -> match edge with On (ranges, j) when List.exists (fun (a, b) -> a <= c && c <= b) ranges -> Ints.add j found | _ -> found) found nfa.edges.(i)) Ints.empty members in
          if Ints.is_empty to_ then -1 else id (Ints.elements (close to_)))
        starts
    in
    rows := (row, Ints.mem nfa.last set, Ints.mem nfa.last (closure nfa ~start:false ~finish:true set)) :: !rows
  done;
  let rows = Array.of_list (List.rev !rows) in
  { starts; at_start; inside; next = Array.map (fun (row, _, _) -> row) rows; accept = Array.map (fun (_, a, _) -> a) rows; accept_end = Array.map (fun (_, _, e) -> e) rows }

(* 行き先が同じ組になるものどうしを、まとめられなくなるまでまとめる（Moore の方法） *)
let minimize dfa =
  let count = Array.length dfa.next in
  let group = Array.init count (fun i -> (Bool.to_int dfa.accept.(i) * 2) + Bool.to_int dfa.accept_end.(i)) in
  let rec refine before =
    let names = Hashtbl.create count in
    let fresh =
      Array.init count (fun i ->
          let key = (group.(i), Array.map (fun j -> if j < 0 then -1 else group.(j)) dfa.next.(i)) in
          (* Hashtbl.hash は長い配列の頭しか見ないので、文字列にしてから使う *)
          let key = Marshal.to_string key [ Marshal.No_sharing ] in
          match Hashtbl.find_opt names key with
          | Some n -> n
          | None -> let n = Hashtbl.length names in Hashtbl.add names key n; n)
    in
    Array.blit fresh 0 group 0 count;
    if Hashtbl.length names > before then refine (Hashtbl.length names)
  in
  refine 0;
  let size = Array.fold_left max 0 group + 1 in
  let sample = Array.make size 0 in
  Array.iteri (fun i g -> sample.(g) <- i) group;
  {
    starts = dfa.starts;
    next = Array.map (fun i -> Array.map (fun j -> if j < 0 then -1 else group.(j)) dfa.next.(i)) sample;
    accept = Array.map (fun i -> dfa.accept.(i)) sample;
    accept_end = Array.map (fun i -> dfa.accept_end.(i)) sample;
    at_start = group.(dfa.at_start);
    inside = group.(dfa.inside);
  }

(* ---- 探す ---- *)

type t = { dfa : dfa; (* どこから始まってもよい版。あるかないかを 1 回で決める *) anywhere : dfa; ascii : int array; ascii_any : int array }

let compile ?ignore_case source =
  let tree = Syntax.parse ?ignore_case source in
  let dfa = minimize (dfa_of (nfa_of tree)) in
  let anywhere = minimize (dfa_of (nfa_of (Cat (Star (Set (invert [])), tree)))) in
  let table d = Array.init 128 (class_of d.starts) in
  { dfa; anywhere; ascii = table dfa; ascii_any = table anywhere }

let step dfa ascii state text at =
  let byte = Char.code (String.unsafe_get text at) in
  if byte < 128 then (dfa.next.(state).(ascii.(byte)), at + 1)
  else
    let c, n = decode text at in
    (dfa.next.(state).(class_of dfa.starts c), at + n)

let matches re text =
  let d = re.anywhere and length = String.length text in
  let rec go state at = d.accept.(state) || if at >= length then d.accept_end.(state) else let next, at = step d re.ascii_any state text at in next >= 0 && go next at in
  go d.at_start 0

(* from から始まる、いちばん長いところの終わり *)
let longest re text from =
  let d = re.dfa and length = String.length text in
  let rec go state at best =
    let best = if d.accept.(state) || (at = length && d.accept_end.(state)) then Some at else best in
    if at >= length then best else let next, at = step d re.ascii state text at in if next < 0 then best else go next at best
  in
  go (if from = 0 then d.at_start else d.inside) from None

let find_all re text =
  let length = String.length text in
  let rec go at last found =
    if at > length then List.rev found
    else
      let skip () = if at >= length then length + 1 else at + snd (decode text at) in
      match longest re text at with
      | Some stop when stop > at -> go stop stop ((at, stop) :: found)
      (* 空の一致は、前の一致のすぐ後ろには置かない *)
      | Some _ when at <> last -> go (skip ()) last ((at, at) :: found)
      | _ -> go (skip ()) last found
  in
  if matches re text then go 0 (-1) [] else []

let replace re text by =
  let out = Buffer.create (String.length text) in
  let last = List.fold_left (fun last (from, stop) -> Buffer.add_string out (String.sub text last (from - last)); Buffer.add_string out by; stop) 0 (find_all re text) in
  Buffer.add_string out (String.sub text last (String.length text - last));
  Buffer.contents out

(* ---- 絵。Graphviz の形 ---- *)

let letter c =
  if c = 34 || c = 92 then Printf.sprintf "\\%c" (Char.chr c)
  else if c < 33 || c = 127 || (c >= 0xD800 && c < 0xE000) || c > 0xFFFF then Printf.sprintf "U+%04X" c
  else (let b = Buffer.create 4 in Buffer.add_utf_8_uchar b (Uchar.of_int c); Buffer.contents b)

let dot re =
  let d = re.dfa and out = Buffer.create 1024 in
  let line format = Printf.ksprintf (fun s -> Buffer.add_string out (s ^ "\n")) format in
  line "digraph {";
  line "  rankdir=LR; node [shape=circle]; start [shape=point];";
  line "  start -> %d;" d.at_start;
  Array.iteri (fun i ok -> if ok || d.accept_end.(i) then line "  %d [shape=doublecircle%s];" i (if ok then "" else ", style=dashed")) d.accept;
  Array.iteri
    (fun i row ->
      let by = Hashtbl.create 8 in
      Array.iteri (fun k j -> if j >= 0 then Hashtbl.replace by j ((d.starts.(k), if k + 1 < Array.length d.starts then d.starts.(k + 1) - 1 else top) :: Option.value (Hashtbl.find_opt by j) ~default:[])) row;
      List.iter
        (fun (j, ranges) ->
          let words = List.map (fun (a, b) -> if a = b then letter a else letter a ^ "-" ^ letter b) (tidy ranges) in
          let words = if List.length words > 6 then List.filteri (fun n _ -> n < 6) words @ [ "ほか" ] else words in
          line "  %d -> %d [label=\"%s\"];" i j (String.concat " " words))
        (List.sort compare (List.of_seq (Hashtbl.to_seq by))))
    d.next;
  line "}";
  Buffer.contents out
