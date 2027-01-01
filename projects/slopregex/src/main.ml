let usage = {|使い方: slopregex [-i] [-v] [-n] [-o] [-c] [-l] [-R] [-C 行数] [-r 置き換え] 正規表現 [ファイル...]
       slopregex --dot 正規表現
       slopregex --same 正規表現 正規表現
       slopregex --example 正規表現

  -i  大文字と小文字を区別しない    -v  合わない行を出す
  -n  行の番号も出す                -o  合ったところだけを出す
  -c  合った行の数だけを出す        -l  合う行があるファイルの名前だけを出す
  -R  フォルダーの中を全部探す      -C  前後の行も、この数だけ出す
  -r  合ったところを置き換えて出す。$1 は 1 番目の ( )、$0 は全部、$$ は $
  --color    合ったところに色を付ける（端末では、いつも付く）
  --dot      中の仕組みを Graphviz の形で出す
  --same     2 つが同じものか調べる。ちがえば、片方だけに合う、いちばん短い文字を出す
  --example  合う文字を、でたらめに 5 つ作る

ファイルを書かなければ、標準入力から読みます。合う行があれば 0、なければ 1 で終わります。|}

let die code text = prerr_endline text; exit code

let () =
  let ignore_case = ref false and invert = ref false and number = ref false and only = ref false and count = ref false and names = ref false and deep = ref false and task = ref `Search and color = ref (Unix.isatty Unix.stdout && Sys.getenv_opt "NO_COLOR" = None) and by = ref None and around = ref 0 in
  let rec read = function
    | "-r" :: text :: rest -> by := Some text; read rest
    | "-C" :: text :: rest -> (match int_of_string_opt text with Some n when n >= 0 && n <= 10000 -> around := n; read rest | _ -> die 2 usage)
    | "--dot" :: rest -> task := `Dot; read rest
    | "--same" :: rest -> task := `Same; read rest
    | "--example" :: rest -> task := `Example; read rest
    | "--color" :: rest -> color := true; read rest
    | "--" :: rest -> rest
    | flag :: rest when String.length flag > 1 && flag.[0] = '-' ->
        String.iteri (fun i c -> if i > 0 then match c with 'i' -> ignore_case := true | 'v' -> invert := true | 'n' -> number := true | 'o' -> only := true | 'c' -> count := true | 'l' -> names := true | 'R' -> deep := true | _ -> die 2 usage) flag;
        read rest
    | rest -> rest
  in
  match read (List.tl (Array.to_list Sys.argv)) with
  | [] -> die 2 usage
  | pattern :: files ->
      let compile pattern =
        try Automaton.compile ~ignore_case:!ignore_case pattern with
        | Syntax.Bad (at, why) -> die 2 (Printf.sprintf "%s\n  %s\n  %s^" why pattern (String.concat "" (List.init at (fun i -> if Char.code pattern.[i] land 0xC0 = 0x80 then "" else if Char.code pattern.[i] >= 0xE0 then "  " else " "))))
        | Automaton.Too_big -> die 2 "状態が多くなりすぎるので、やめました"
      in
      let re = compile pattern in
      let quote text = if text = "" then "空の行" else "「" ^ text ^ "」" in
      match (!task, files) with
      | `Dot, _ -> print_string (Automaton.dot re)
      | `Same, [ other ] -> (
          match Automaton.difference re (compile other) with
          | exception Automaton.Too_big -> die 2 "くらべる組み合わせが多すぎるので、やめました"
          | None -> print_endline "同じものです"
          | Some (side, text) ->
              Printf.printf "ちがいます。%sは、%sだけに合います\n" (quote text) (match side with `Left -> pattern | `Right -> other);
              exit 1)
      | `Same, _ -> die 2 usage
      | `Example, _ ->
          Random.self_init ();
          for _ = 1 to 5 do match Automaton.example re with Some text -> print_endline text | None -> prerr_endline "合う文字は、ありません"; exit 1 done
      | `Search, _ ->
        (match !by with Some by -> (try ignore (Automaton.template re by) with Automaton.No_group n -> die 2 (Printf.sprintf "置き換えの $%d に当たる ( ) がありません" n)) | None -> ());
        let any = ref false and trouble = ref false and many = !deep || List.length files > 1 in
        let scan name input =
          let hits = ref 0 and line = ref 0 in
          (* 前の行は取っておいて、合ったときに出す。後ろの行は、あと何行出すかを数える *)
          let before = Queue.create () and after = ref 0 and last = ref 0 in
          let show mark at text = print_endline ((if many then name ^ mark else "") ^ (if !number then string_of_int at ^ mark else "") ^ text); last := at in
          let context = !around > 0 && not (!count || !only || !names) in
          let paint text =
            if not !color || !invert then text
            else begin
              let out = Buffer.create 256 in
              let last = List.fold_left (fun last (a, b) -> Buffer.add_string out (String.sub text last (a - last)); if b > a then Printf.bprintf out "\027[1;31m%s\027[0m" (String.sub text a (b - a)); b) 0 (Automaton.find_all re text) in
              Buffer.add_string out (String.sub text last (String.length text - last));
              Buffer.contents out
            end
          in
          (try
             while true do
               let text = input_line input in
               incr line;
               if Automaton.matches re text <> !invert then begin
                 any := true;
                 if !names then begin print_endline name; raise Exit end;
                 if context then begin
                   let first = match Queue.peek_opt before with Some (at, _) -> at | None -> !line in
                   if !last > 0 && first > !last + 1 then print_endline "--";
                   Queue.iter (fun (at, text) -> show "-" at text) before;
                   Queue.clear before;
                   after := !around;
                   last := !line
                 end;
                 incr hits;
                 let head = (if many then name ^ ":" else "") ^ if !number then string_of_int !line ^ ":" else "" in
                 if !count then ()
                 else if !only && not !invert then List.iter (fun (a, b) -> if b > a then print_endline (head ^ String.sub text a (b - a))) (Automaton.find_all re text)
                 else print_endline (head ^ match !by with Some by -> Automaton.replace re text by | None -> paint text)
               end
               else if context then
                 if !after > 0 then begin decr after; show "-" !line text end
                 else begin Queue.add (!line, text) before; if Queue.length before > !around then ignore (Queue.pop before) end
             done
           with End_of_file | Exit -> ());
          if !count && not !names then Printf.printf "%s%d\n" (if many then name ^ ":" else "") !hits
        in
        let complain why = prerr_endline why; trouble := true in
        let binary input =
          let head = really_input_string input (min 8000 (in_channel_length input)) in
          seek_in input 0;
          String.contains head '\000'
        in
        let read_file ?(skip_binary = false) name =
          try let input = open_in_bin name in Fun.protect ~finally:(fun () -> close_in input) (fun () -> if not (skip_binary && binary input) then scan name input) with Sys_error why -> complain why
        in
        (* 隠しフォルダーと、リンクの先と、文章でないファイルは見ない *)
        let rec walk name =
          match (Unix.lstat name).st_kind with
          | S_DIR -> Array.iter (fun one -> if one.[0] <> '.' then walk (if name = "." then one else Filename.concat name one)) (let all = Sys.readdir name in Array.sort compare all; all)
          | S_REG -> read_file ~skip_binary:true name
          | _ -> ()
          | exception Unix.Unix_error (why, _, _) -> complain (name ^ ": " ^ Unix.error_message why)
          | exception Sys_error why -> complain why
        in
        if !deep then List.iter walk (if files = [] then [ "." ] else files)
        else if files = [] then scan "-" stdin
        else List.iter read_file files;
        exit (if !trouble then 2 else if !any then 0 else 1)
