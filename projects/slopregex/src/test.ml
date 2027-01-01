open Automaton

let failed = ref 0
let check what ok = if not ok then begin incr failed; print_endline ("だめ  " ^ what) end

let found pattern text = List.map (fun (a, b) -> String.sub text a (b - a)) (find_all (compile pattern) text)
let finds pattern text want = check (Printf.sprintf "%s で %s → %s" pattern text (String.concat "|" (found pattern text))) (found pattern text = want)

let refuses pattern why =
  match compile pattern with
  | _ -> check (pattern ^ " を断るはず") false
  | exception Syntax.Bad (_, said) -> check (Printf.sprintf "%s: %s" pattern said) (said = why)

(* 仕組みは遅いが、間違えようのない方法で答え合わせをする: 合う終わりの場所を全部集める *)
let slow tree text =
  let length = String.length text in
  let module I = Set.Make (Int) in
  let rec ends tree at =
    match tree with
    | Syntax.Empty -> I.singleton at
    | Syntax.Set ranges -> if at < length && List.exists (fun (a, b) -> a <= Char.code text.[at] && Char.code text.[at] <= b) ranges then I.singleton (at + 1) else I.empty
    | Syntax.Cat (a, b) -> I.fold (fun m all -> I.union (ends b m) all) (ends a at) I.empty
    | Syntax.Alt (a, b) -> I.union (ends a at) (ends b at)
    | Syntax.Group (_, a) -> ends a at
    | Syntax.Absent a ->
        (* x で始まるところの、いちばん早い終わりより手前まで *)
        let clean stop = List.for_all (fun from -> not (I.exists (fun e -> e <= stop) (ends a from))) (List.init (stop - at + 1) (fun i -> at + i)) in
        I.of_list (List.filter clean (List.init (length - at + 1) (fun i -> at + i)))
    | Syntax.Star a ->
        let rec grow all fresh = if I.is_empty fresh then all else let more = I.fold (fun m all -> I.union (ends a m) all) fresh I.empty in let fresh = I.diff more all in grow (I.union all fresh) fresh in
        grow (I.singleton at) (I.singleton at)
    | Syntax.Start -> if at = 0 then I.singleton at else I.empty
    | Syntax.End -> if at = length then I.singleton at else I.empty
  in
  fun at -> I.elements (ends tree at)

let () =
  finds "たぶん" "たぶん、たぶんです" [ "たぶん"; "たぶん" ];
  finds "a|ab" "ab" [ "ab" ];
  finds "a*" "baac" [ ""; "aa"; "" ];
  finds "[^a-c]+" "abcxyzあ" [ "xyzあ" ];
  finds "[]a-]+" "a]-b" [ "a]-" ];
  finds "a{2,3}" "aaaaaa a" [ "aaa"; "aaa" ];
  finds "a{2}b{0}c{,1}d{1,}" "aacddd" [ "aacddd" ];
  finds "x{a}" "x{a}" [ "x{a}" ];
  finds "^a|b$" "abab" [ "a"; "b" ];
  finds "^$" "" [ "" ];
  finds "(?:の|を)+" "のをのは" [ "のをの" ];
  finds "\\h+|\\k+|\\j+" "念のためスロップ" [ "念"; "のため"; "スロップ" ];
  finds "\\u5375." "卵🎉" [ "卵🎉" ];
  finds "\\d+\\.\\d+" "v1.25 10" [ "1.25" ];
  finds "(a|b)*abb" "ababbabb" [ "ababbabb" ];
  finds "." "\xff\xe5a" [ "\xff"; "\xe5"; "a" ];
  check "大文字と小文字" (matches (compile ~ignore_case:true "sl[o-p]+") "a SLOP" && not (matches (compile ~ignore_case:true "[^a]") "A"));
  check "置き換え" (replace (compile "たぶん、?") "たぶん、雨。たぶん晴れ" "" = "雨。晴れ" && replace (compile "x*") "ab" "-" = "-a-b-");
  finds "/\\*(?~\\*/)\\*/" "a /* b */ c /* d **/" [ "/* b */"; "/* d **/" ];
  finds "^(?~念のため)$" "念のため、確認" [];
  finds "「(?~」)」" "「あ」と「い」" [ "「あ」"; "「い」" ];
  finds "(?~)" "ab" [];
  check "( ) を拾う" (replace (compile "(\\d+)-(\\d+)") "2687-1 と 2686-12" "$1年$2月" = "2687年1月 と 2686年12月");
  check "使わなかった ( ) は空" (replace (compile "(a)|(b)") "ab" "[$1$2$0$$]" = "[aa$][bb$]");
  check "くり返しの ( ) は、最後" (replace (compile "(a|b)*c") "abbac" "$1" = "a");
  check "( ) の分け方は、左がほしいだけ" (replace (compile "(a*)(a*)(b?)") "aab" "<$1|$2|$3>" = "<aa||b>");
  check "ない ( ) は断る" (match template (compile "(?:a)(b)") "$2" with _ -> false | exception No_group 2 -> true);
  let same a b = difference (compile a) (compile b) in
  check "同じもの" (same "(a|b)*" "(a*b*)*" = None && same "a{2,}" "aaa*" = None && same "(?~b)" "[^b]*" = None && same "a$b" "b^a" = None);
  check "ちがうもの" (same "a*" "a+" = Some (`Left, "") && same "(a|b)*abb" "(a|b)*bb" = Some (`Right, "bb"));
  check "例がない" (example (compile "a$b") = None);
  refuses "(?=a)" "(? の後ろは : と ~ だけ使えます";
  refuses "(a" "( が閉じていません";
  refuses "a)" "( がないのに ) があります";
  refuses "[a" "[ が閉じていません";
  refuses "*a" "くり返すものがありません";
  refuses "a{3,2}" "{ } の中が逆です";
  refuses "[z-a]" "範囲が逆です";
  refuses "\\" "\\ の後ろがありません";
  refuses "(a)\\1" "前に出たものをもう一度（\\1 など）は、使えません";
  refuses "((a{1000}){1000})" "くり返しが多すぎます";
  refuses (String.make 999 '(') "かっこが深すぎます";
  (match compile "(a|b)*a(a|b){20}" with _ -> check "状態が多すぎるものは断る" false | exception Too_big -> ());

  (* よく使われる作り方だと、30 文字でも終わらなくなる組み合わせ *)
  let start = Sys.time () in
  check "(a*)*b" (not (matches (compile "(a*)*b") (String.make 200_000 'a')));
  check "a?^n a^n" (matches (compile (String.concat "" (List.init 60 (fun _ -> "a?")) ^ String.make 60 'a')) (String.make 60 'a'));
  (* 1 文字ずつ合うのに、もっと長いかもしれないと、毎回終わりまで見に行きたくなる組み合わせ *)
  check "全部探しても 2 乗にならない" (List.length (find_all (compile "a|a*b") (String.make 200_000 'a')) = 200_000 && List.length (find_all (compile "a*b|c") (String.make 200_000 'a' ^ "c")) = 1);
  check "( ) を拾っても" (String.length (replace (compile "((a*)*)*b") (String.make 50_000 'a' ^ "b") "$1") = 50_000);
  check "時間が爆発しない" (Sys.time () -. start < 5.);

  (* 状態は、これ以上減らせないところまで減っているか *)
  let states pattern = Array.length (compile pattern).dfa.next in
  check "状態の数" (states "(a|b)*abb" = 4 && states "a|b|c|d" = 2 && states "(aa)*" = 2);

  Random.init 2687;
  let pick all = List.nth all (Random.int (List.length all)) in
  let rec plain depth =
    if depth = 0 then pick [ "a"; "b"; "[ab]"; "c" ]
    else match Random.int 3 with 0 -> plain (depth - 1) ^ plain (depth - 1) | 1 -> "(" ^ plain (depth - 1) ^ "|" ^ plain (depth - 1) ^ ")" | _ -> "(" ^ plain (depth - 1) ^ ")+"
  in
  let rec make depth =
    if depth = 0 then pick [ "a"; "b"; "."; "[ab]"; "[^a]"; "c" ]
    else match Random.int 10 with
      | 0 | 1 | 2 -> make (depth - 1) ^ make (depth - 1)
      | 3 | 4 -> "(" ^ make (depth - 1) ^ "|" ^ make (depth - 1) ^ ")"
      | 5 -> "(" ^ make (depth - 1) ^ ")*"
      | 6 -> "(" ^ make (depth - 1) ^ "){" ^ pick [ "1,2"; "0,2"; "2"; "1," ] ^ "}"
      | 9 -> "(?~" ^ plain (depth - 1) ^ ")"
      | 7 -> pick [ "^" ^ make (depth - 1); make (depth - 1) ^ "$" ]
      | _ -> "(" ^ make (depth - 1) ^ "|)"
  in
  let tried = ref 0 in
  let whole re text = let length = String.length text in longest re text 0 = Some length in
  let before = ref (compile "a") and differ = ref 0 and equal = ref 0 in
  for _ = 1 to 3000 do
    let pattern = make 3 in
    let re = compile pattern and tree, _ = Syntax.parse pattern in
    (* 作った例は、行の全部に合う。2 つのちがいは、本当に片方だけに合う *)
    for _ = 1 to 3 do match example re with Some text -> check (Printf.sprintf "%s の例 %s" pattern text) (whole re text) | None -> () done;
    (match difference re !before with
    | Some (side, text) -> incr differ; check (Printf.sprintf "%s だけに合うはずの %s" pattern text) (whole re text = (side = `Left) && whole !before text = (side = `Right))
    | None -> incr equal);
    before := re;
    for _ = 1 to 8 do
      incr tried;
      let text = String.init (Random.int 9) (fun _ -> pick [ 'a'; 'b'; 'c' ]) in
      let places = List.init (String.length text + 1) Fun.id in
      let ends = slow tree text in
      let same = List.for_all (fun at -> longest re text at = List.fold_left (fun _ stop -> Some stop) None (ends at)) places in
      check (Printf.sprintf "%s を %s で" pattern text) (same && matches re text = List.exists (fun at -> ends at <> []) places)
    done
  done;
  if !failed = 0 then Printf.printf "全部通りました（でたらめな組み合わせ %d 通り、ちがうと言った %d 組、同じと言った %d 組も）\n" !tried !differ !equal else exit 1
