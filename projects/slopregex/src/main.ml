let usage = {|使い方: slopregex [-i] [-v] [-n] [-o] [-c] [-C 行数] [-r 置き換え] 正規表現 [ファイル...]
       slopregex --dot 正規表現

  -i  大文字と小文字を区別しない    -v  合わない行を出す
  -n  行の番号も出す                -o  合ったところだけを出す
  -c  合った行の数だけを出す        -r  合ったところを置き換えて出す
  -C  前後の行も、この数だけ出す
  --dot  中の仕組みを Graphviz の形で出す

ファイルを書かなければ、標準入力から読みます。合う行があれば 0、なければ 1 で終わります。|}

let die code text = prerr_endline text; exit code

let () =
  let ignore_case = ref false and invert = ref false and number = ref false and only = ref false and count = ref false and dot = ref false and by = ref None and around = ref 0 in
  let rec read = function
    | "-r" :: text :: rest -> by := Some text; read rest
    | "-C" :: text :: rest -> (match int_of_string_opt text with Some n when n >= 0 && n <= 10000 -> around := n; read rest | _ -> die 2 usage)
    | "--dot" :: rest -> dot := true; read rest
    | "--" :: rest -> rest
    | flag :: rest when String.length flag > 1 && flag.[0] = '-' ->
        String.iteri (fun i c -> if i > 0 then match c with 'i' -> ignore_case := true | 'v' -> invert := true | 'n' -> number := true | 'o' -> only := true | 'c' -> count := true | _ -> die 2 usage) flag;
        read rest
    | rest -> rest
  in
  match read (List.tl (Array.to_list Sys.argv)) with
  | [] -> die 2 usage
  | pattern :: files ->
      let re =
        try Automaton.compile ~ignore_case:!ignore_case pattern with
        | Syntax.Bad (at, why) -> die 2 (Printf.sprintf "%s\n  %s\n  %s^" why pattern (String.concat "" (List.init at (fun i -> if Char.code pattern.[i] land 0xC0 = 0x80 then "" else if Char.code pattern.[i] >= 0xE0 then "  " else " "))))
        | Automaton.Too_big -> die 2 "状態が多くなりすぎるので、やめました"
      in
      if !dot then print_string (Automaton.dot re)
      else begin
        let any = ref false and trouble = ref false and many = List.length files > 1 in
        let scan name input =
          let hits = ref 0 and line = ref 0 in
          (* 前の行は取っておいて、合ったときに出す。後ろの行は、あと何行出すかを数える *)
          let before = Queue.create () and after = ref 0 and last = ref 0 in
          let show mark at text = print_endline ((if many then name ^ mark else "") ^ (if !number then string_of_int at ^ mark else "") ^ text); last := at in
          let context = !around > 0 && not (!count || !only) in
          (try
             while true do
               let text = input_line input in
               incr line;
               if Automaton.matches re text <> !invert then begin
                 any := true;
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
                 else print_endline (head ^ match !by with Some by -> Automaton.replace re text by | None -> text)
               end
               else if context then
                 if !after > 0 then begin decr after; show "-" !line text end
                 else begin Queue.add (!line, text) before; if Queue.length before > !around then ignore (Queue.pop before) end
             done
           with End_of_file -> ());
          if !count then Printf.printf "%s%d\n" (if many then name ^ ":" else "") !hits
        in
        if files = [] then scan "-" stdin
        else List.iter (fun name -> try let input = open_in_bin name in Fun.protect ~finally:(fun () -> close_in input) (fun () -> scan name input) with Sys_error why -> prerr_endline why; trouble := true) files;
        exit (if !trouble then 2 else if !any then 0 else 1)
      end
