(* 木を NFA にして、DFA にして、状態を減らす。DFA なので、どんな入力でも、長さに比例した時間で終わる。 *)
open Syntax
module Ints = Set.Make (Int)

(* ---- NFA ---- *)

type edge = On of set * int | Free of int | If_start of int | If_end of int | Mark of int * int (* ( ) の端。何番目の端かと、行き先 *)
type nfa = { edges : edge list array; first : int; last : int }

exception Too_big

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
      List.iter (function Free j -> go j | If_start j -> if start then go j | If_end j -> if finish then go j | Mark (_, j) -> go j | On _ -> ()) nfa.edges.(i)
    end
  in
  Ints.iter go seeds;
  !seen

let limit = 5000

let dfa_of nfa =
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

(* 行き先ごとに、そこへ行く文字をまとめる *)
let by_target d row =
  let by = Hashtbl.create 8 in
  Array.iteri (fun k j -> if j >= 0 then Hashtbl.replace by j ((d.starts.(k), if k + 1 < Array.length d.starts then d.starts.(k + 1) - 1 else top) :: Option.value (Hashtbl.find_opt by j) ~default:[])) row;
  List.map (fun (j, ranges) -> (j, tidy ranges)) (List.sort compare (List.of_seq (Hashtbl.to_seq by)))

(* どう進んでも合わない状態へは、行かせない *)
let trim d =
  let count = Array.length d.next in
  let back = Array.make count [] in
  Array.iteri (fun i -> Array.iter (fun j -> if j >= 0 then back.(j) <- i :: back.(j))) d.next;
  let walk seeds near =
    let seen = Array.make count false and todo = Stack.create () in
    let see i = if not seen.(i) then begin seen.(i) <- true; Stack.push i todo end in
    List.iter see seeds;
    while not (Stack.is_empty todo) do near (Stack.pop todo) see done;
    seen
  in
  let live = walk (List.filter (fun i -> d.accept_end.(i)) (List.init count Fun.id)) (fun i see -> List.iter see back.(i)) in
  let next = Array.map (Array.map (fun j -> if j >= 0 && live.(j) then j else -1)) d.next in
  let used = walk [ d.at_start; d.inside ] (fun i see -> Array.iter (fun j -> if j >= 0 then see j) next.(i)) in
  let names = Array.make count (-1) and size = ref 0 in
  Array.iteri (fun i ok -> if ok then begin names.(i) <- !size; incr size end) used;
  let keep all = Array.of_list (List.filteri (fun i _ -> used.(i)) (Array.to_list all)) in
  { d with next = Array.map (Array.map (fun j -> if j < 0 then -1 else names.(j))) (keep next); accept = keep d.accept; accept_end = keep d.accept_end; at_start = names.(d.at_start); inside = names.(d.inside) }

(* ---- 木から NFA へ。Thompson の作り方 ---- *)

let rec nfa_of tree =
  let all = ref [||] and count = ref 0 in
  let fresh () =
    if !count >= Array.length !all then all := Array.append !all (Array.make (max 64 (Array.length !all)) []);
    incr count;
    if !count > 200_000 then raise Too_big;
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
        let back = build a inside in
        (* もう 1 回まわるほうを、先に試す *)
        link inside (Free out);
        link back (Free inside);
        out
    | Group (n, a) ->
        let inside = step from (fun to_ -> Mark (2 * n, to_)) in
        step (build a inside) (fun to_ -> Mark ((2 * n) + 1, to_))
    | Absent a ->
        (* 「どこかに a がある」の DFA を作り、ある、にたどり着かない道だけを写す *)
        let d = minimize (dfa_of (nfa_of (Cat (Star (Set (invert [])), a)))) in
        let copy = Array.map (fun _ -> fresh ()) d.next and out = fresh () in
        let good i = not (d.accept.(i) || d.accept_end.(i)) in
        if good d.at_start then link from (Free copy.(d.at_start));
        Array.iteri
          (fun i row ->
            if good i then begin
              List.iter (fun (j, ranges) -> if good j then link copy.(i) (On (ranges, copy.(j)))) (by_target d row);
              link copy.(i) (Free out)
            end)
          d.next;
        out
  and step from edge = let to_ = fresh () in link from (edge to_); to_ in
  let first = fresh () in
  let last = build tree first in
  { edges = Array.sub !all 0 !count; first; last }

(* ---- 探す ---- *)

type t = { nfa : nfa; groups : int; dfa : dfa; (* どこから始まってもよい版。あるかないかを 1 回で決める *) anywhere : dfa; ascii : int array; ascii_any : int array }

let compile ?ignore_case source =
  let tree, groups = Syntax.parse ?ignore_case source in
  let nfa = nfa_of tree in
  let dfa = trim (minimize (dfa_of nfa)) in
  let anywhere = trim (minimize (dfa_of (nfa_of (Cat (Star (Set (invert [])), tree))))) in
  let table d = Array.init 128 (class_of d.starts) in
  { nfa; groups; dfa; anywhere; ascii = table dfa; ascii_any = table anywhere }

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

(* from から始まる、いちばん長いところの終わり。
   行き過ぎて無駄足になった道は wasted に書いておき、二度と通らない。だから、全部を探しても、行の長さの 2 乗にはならない *)
let longest ?(wasted = Hashtbl.create 1) re text from =
  let d = re.dfa and length = String.length text in
  let rec go state at best place =
    let good = d.accept.(state) || (at = length && d.accept_end.(state)) in
    let best = if good then Some at else best and place = if good then (state, at) else place in
    if at >= length || (Hashtbl.length wasted > 0 && Hashtbl.mem wasted (state, at)) then (best, place, at)
    else let next, after = step d re.ascii state text at in if next < 0 then (best, place, at) else go next after best place
  in
  let first = if from = 0 then d.at_start else d.inside in
  let best, place, reached = go first from None (first, from) in
  let rec note (state, at) =
    if at <= reached then begin
      Hashtbl.replace wasted (state, at) ();
      if at < reached then let next, after = step d re.ascii state text at in if next >= 0 then note (next, after)
    end
  in
  if reached - snd place > 32 then note place;
  best

let find_all re text =
  let length = String.length text and wasted = Hashtbl.create 16 in
  let rec go at last found =
    if at > length then List.rev found
    else
      let skip () = if at >= length then length + 1 else at + snd (decode text at) in
      match longest ~wasted re text at with
      | Some stop when stop > at -> go stop stop ((at, stop) :: found)
      (* 空の一致は、前の一致のすぐ後ろには置かない *)
      | Some _ when at <> last -> go (skip ()) last ((at, at) :: found)
      | _ -> go (skip ()) last found
  in
  if matches re text then go 0 (-1) [] else []

(* 合ったところの中で、( ) がどこに合ったか。2n 番目と 2n+1 番目が、n 番の始まりと終わり。-1 は、使われなかった印。
   NFA の状態ごとに 1 つずつしか道を残さないので、これも長さに比例した時間で終わる *)
let groups re text (from, stop) =
  let count = Array.length re.nfa.edges in
  let seen = Array.make count (-1) in
  let rec enter at found i marks =
    if seen.(i) = at then found
    else begin
      seen.(i) <- at;
      List.fold_right
        (fun edge found ->
          match edge with
          | Free j -> enter at found j marks
          | If_start j -> if at = 0 then enter at found j marks else found
          | If_end j -> if at = String.length text then enter at found j marks else found
          | Mark (n, j) -> let marks = Array.copy marks in marks.(n) <- at; enter at found j marks
          | On _ -> found)
        re.nfa.edges.(i) ((i, marks) :: found)
    end
  in
  let rec go at paths =
    if at >= stop then snd (List.find (fun (i, _) -> i = re.nfa.last) paths)
    else
      let c, n = decode text at in
      let move found (i, marks) = List.fold_left (fun found edge -> match edge with On (ranges, j) when List.exists (fun (a, b) -> a <= c && c <= b) ranges -> enter (at + n) found j marks | _ -> found) found re.nfa.edges.(i) in
      go (at + n) (List.rev (List.fold_left move [] paths))
  in
  let marks = go from (List.rev (enter from [] re.nfa.first (Array.make ((2 * re.groups) + 2) (-1)))) in
  marks.(0) <- from;
  marks.(1) <- stop;
  marks

exception No_group of int

(* 置き換える文字。$1 は 1 番目の ( )、$0 は全部、$$ は $ *)
let template re by =
  let length = String.length by in
  let rec go at plain parts =
    let flush () = if at > plain then `Text (String.sub by plain (at - plain)) :: parts else parts in
    if at >= length then List.rev (flush ())
    else if by.[at] = '$' && at + 1 < length then
      match by.[at + 1] with
      | '$' -> go (at + 2) (at + 2) (`Text "$" :: flush ())
      | '0' .. '9' as c ->
          let n = Char.code c - 48 in
          if n > re.groups then raise (No_group n);
          go (at + 2) (at + 2) (`Group n :: flush ())
      | _ -> go (at + 1) plain parts
    else go (at + 1) plain parts
  in
  go 0 0 []

let replace re text by =
  let parts = template re by in
  let simple = List.for_all (function `Text _ -> true | `Group _ -> false) parts in
  let out = Buffer.create (String.length text) in
  let put last (from, stop) =
    Buffer.add_string out (String.sub text last (from - last));
    let marks = if simple then [||] else groups re text (from, stop) in
    List.iter (function `Text s -> Buffer.add_string out s | `Group n -> if marks.((2 * n) + 1) >= 0 then Buffer.add_string out (String.sub text marks.(2 * n) (marks.((2 * n) + 1) - marks.(2 * n)))) parts;
    stop
  in
  let last = List.fold_left put 0 (find_all re text) in
  Buffer.add_string out (String.sub text last (String.length text - last));
  Buffer.contents out

(* ---- 2 つをくらべる。例を作る。どちらも、行の全部に合うかどうかで考える ---- *)

(* 組の中から、読める文字をえらぶ。改行と、文字でない番号は使わない *)
let readable = [ (code 'a', code 'z'); (code '0', code '9'); (0x3042, 0x3093); (0x30A2, 0x30F3); (0x4E00, 0x9FA0); (33, 126); (32, 32); (0xA1, 0xD7FF); (0xE000, top); (0, 9); (11, 0x9F) ]

let pick_letter choose ranges =
  List.find_map
    (fun (a, b) -> match List.filter_map (fun (c, d) -> if max a c <= min b d then Some (max a c, min b d) else None) ranges with [] -> None | some -> let low, high = List.nth some (choose (List.length some)) in Some (low + choose (high - low + 1)))
    readable

let utf8 letters =
  let out = Buffer.create 16 in
  List.iter (fun c -> Buffer.add_utf_8_uchar out (Uchar.of_int c)) letters;
  Buffer.contents out

(* 片方だけに合う、いちばん短い文字。なければ、2 つは同じもの。どちらに合うかも返す *)
let difference one two =
  let a = one.dfa and b = two.dfa in
  let cuts = Array.of_list (Ints.elements (Ints.of_list (Array.to_list a.starts @ Array.to_list b.starts))) in
  let letters = Array.mapi (fun k from -> pick_letter (fun _ -> 0) [ (from, if k + 1 < Array.length cuts then cuts.(k + 1) - 1 else top) ]) cuts in
  let moves = Array.map (fun c -> (class_of a.starts c, class_of b.starts c)) cuts in
  let seen = Hashtbl.create 256 and todo = Queue.create () in
  let see place path = if not (Hashtbl.mem seen place) then begin if Hashtbl.length seen > 1_000_000 then raise Too_big; Hashtbl.add seen place (); Queue.add (place, path) todo end in
  let go d i k = if i < 0 then -1 else d.next.(i).(k) and ok d i = i >= 0 && d.accept_end.(i) in
  see (a.at_start, b.at_start) [];
  let rec search () =
    match Queue.take_opt todo with
    | None -> None
    | Some ((i, j), path) when ok a i <> ok b j -> Some ((if ok a i then `Left else `Right), utf8 (List.rev path))
    | Some ((i, j), path) ->
        Array.iteri (fun k (x, y) -> match letters.(k) with Some c -> see (go a i x, go b j y) (c :: path) | None -> ()) moves;
        search ()
  in
  search ()

(* 合う文字を、でたらめに 1 つ作る。長くなりすぎたら、いちばん近い終わりへ向かう *)
let example re =
  let d = re.dfa in
  let count = Array.length d.next in
  let roads = Array.map (fun row -> List.filter (fun (_, ranges) -> pick_letter (fun _ -> 0) ranges <> None) (by_target d row)) d.next in
  let far = Array.map (fun ok -> if ok then 0 else max_int) d.accept_end in
  let back = Array.make count [] and todo = Queue.create () in
  Array.iteri (fun i -> List.iter (fun (j, _) -> back.(j) <- i :: back.(j))) roads;
  Array.iteri (fun i ok -> if ok then Queue.add i todo) d.accept_end;
  while not (Queue.is_empty todo) do
    let j = Queue.pop todo in
    List.iter (fun i -> if far.(i) = max_int then begin far.(i) <- far.(j) + 1; Queue.add i todo end) back.(j)
  done;
  let rec walk state steps path =
    let open_ = List.filter (fun (j, _) -> far.(j) < max_int) roads.(state) in
    if d.accept_end.(state) && (open_ = [] || steps > 24 || Random.int 3 = 0) then utf8 (List.rev path)
    else
      let open_ = if steps > 24 then List.filter (fun (j, _) -> far.(j) < far.(state)) open_ else open_ in
      let to_, ranges = List.nth open_ (Random.int (List.length open_)) in
      walk to_ (steps + 1) (Option.get (pick_letter Random.int ranges) :: path)
  in
  if far.(d.at_start) = max_int then None else Some (walk d.at_start 0 [])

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
      List.iter
        (fun (j, ranges) ->
          let words = List.map (fun (a, b) -> if a = b then letter a else letter a ^ "-" ^ letter b) ranges in
          let words = if List.length words > 6 then List.filteri (fun n _ -> n < 6) words @ [ "ほか" ] else words in
          line "  %d -> %d [label=\"%s\"];" i j (String.concat " " words))
        (by_target d row))
    d.next;
  line "}";
  Buffer.contents out
