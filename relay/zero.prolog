% 0 を足した結果は何か、を質問する
:- initialization(main).

main :-
    read_line_to_string(user_input, Line),
    number_string(N, Line),
    Sum is N + 0,
    format("~d~n", [Sum]),
    halt.
