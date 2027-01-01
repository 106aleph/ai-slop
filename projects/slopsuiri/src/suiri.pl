% 事件を作って、手がかりから犯人をしぼり、どう考えたかを言葉にする。
% ことがらは「種類-名前」で表す。たとえば who-'犬'、where-'台所'。
:- dynamic(known/4).

kind(who, ['田中', '佐藤', '鈴木', '犬']).
kind(where, ['台所', '会議室', '屋上', '倉庫']).
kind(what, ['スプーン', 'ノート', '傘', '名刺']).
kind(when, ['1 時', '2 時', '3 時', '4 時']).

% どの組を表に書くか。いつも、先に出てくる種類を左に置く
order(who, 1). order(where, 2). order(what, 3). order(when, 4).

thing(K-V) :- kind(K, Vs), member(V, Vs).
tidy(K1-V1, K2-V2, A, B) :- order(K1, N1), order(K2, N2), ( N1 < N2 -> A = K1-V1, B = K2-V2 ; A = K2-V2, B = K1-V1 ).

% ---- 推理。わかったことを known(左, 右, yes か no, わけ) にためて、増えなくなるまで続ける ----

told(X, Y, Answer) :- tidy(X, Y, A, B), known(A, B, Answer, _).

learn(X, Y, Answer, Why) :-
    tidy(X, Y, A, B),
    \+ known(A, B, _, _),
    assertz(known(A, B, Answer, Why)).

% 1 つ進める。簡単な考え方から順に試す
think(_, Step) :- exclude_others(Step), !.
think(_, Step) :- last_one(Step), !.
think(_, Step) :- through(Step), !.
think(Clues, Step) :- earlier(Clues, Step), !.

% 手がかりから、じかにわかること
hear(Clues, step(A, B, yes, clue(C))) :- member(C, Clues), C = same(X, Y), tidy(X, Y, A, B), learn(A, B, yes, clue(C)).
hear(Clues, step(A, B, no, clue(C))) :- member(C, Clues), C = diff(X, Y), tidy(X, Y, A, B), learn(A, B, no, clue(C)).
hear(Clues, step(A, B, no, clue(C))) :-
    member(C, Clues), C = either(X, K-V1, K-V2),
    kind(K, Vs), member(V, Vs), V \== V1, V \== V2,
    tidy(X, K-V, A, B), learn(A, B, no, clue(C)).
hear(Clues, step(A, B, no, clue(C))) :-
    member(C, Clues), C = before(K1-V1, K2-V2), K1 \== K2,
    tidy(K1-V1, K2-V2, A, B), learn(A, B, no, clue(C)).

% X が Y なら、X は、ほかの同じ種類のものではない
exclude_others(step(A, B, no, only(X, Y))) :-
    known(L, R, yes, _), ( X = L, Y = R ; X = R, Y = L ),
    Y = K-V, kind(K, Vs), member(W, Vs), W \== V,
    tidy(X, K-W, A, B), learn(A, B, no, only(X, Y)).

% ほかの 3 つがちがうなら、残りの 1 つ
last_one(step(A, B, yes, rest(X, K))) :-
    thing(X), X = K0-_, kind(K, Vs), K \== K0,
    \+ ( member(V, Vs), told(X, K-V, yes) ),
    left(X, K, Vs, [V1]),
    tidy(X, K-V1, A, B), learn(A, B, yes, rest(X, K)).

left(_, _, [], []).
left(X, K, [V|Vs], Left) :- told(X, K-V, no), !, left(X, K, Vs, Left).
left(X, K, [V|Vs], [V|Left]) :- left(X, K, Vs, Left).

% X と Y が同じ人のことなら、Y についてわかることは、X についても言える
through(step(A, B, Answer, through(X, Y, Z))) :-
    known(L, R, yes, _), ( X = L, Y = R ; X = R, Y = L ),
    Y = KY-_, X = KX-_,
    known(P, Q, Answer, _), ( P == Y, Z = Q ; Q == Y, Z = P ),
    Z = KZ-_, KZ \== KX, KZ \== KY,
    tidy(X, Z, A, B), learn(A, B, Answer, through(X, Y, Z)).

% X が Y より早いなら、X は、Y のいちばん遅い時刻より前。逆も同じ
earlier(Clues, step(A, B, no, clue_time(C))) :-
    member(C, Clues), C = before(X, Y),
    kind(when, Ts), left(X, when, Ts, Xs), left(Y, when, Ts, Ys),
    Xs = [First|_], last_of(Ys, Last),
    ( member(T, Xs), \+ T @< Last, W = X ; member(T, Ys), \+ First @< T, W = Y ),
    tidy(W, when-T, A, B), learn(A, B, no, clue_time(C)).

last_of([X], X) :- !.
last_of([_|Xs], X) :- last_of(Xs, X).

% 手がかりを全部聞いてから、考える。どちらも、新しくわかることがなくなるまで
reason(Clues, [Step|More]) :- hear(Clues, Step), !, reason(Clues, More).
reason(Clues, Steps) :- ponder(Clues, Steps).
ponder(Clues, [Step|More]) :- think(Clues, Step), !, ponder(Clues, More).
ponder(_, []).

% 人の表が全部うまれば、解けた
solved :- \+ ( kind(who, Ps), member(P, Ps), member(K, [where, what, when]), \+ known(who-P, K-_, yes, _) ).

solve(Clues, Steps) :- retractall(known(_, _, _, _)), reason(Clues, Steps).

% 解けるかどうかだけを見る。人の表がうまったら、そこでやめる
solvable(Clues) :- retractall(known(_, _, _, _)), findall(S, hear(Clues, S), _), until_solved(Clues).
until_solved(_) :- solved, !.
until_solved(Clues) :- think(Clues, _), !, until_solved(Clues).

% ---- 事件を作る ----

% サイコロ。どの Prolog でも同じ目が出るように、自分で計算する
dice(S0, N, X, S) :- S is (S0 * 16807) mod 2147483647, X is S mod N.
shuffle([], [], S, S).
shuffle(Xs, [X|Ys], S0, S) :- Xs = [_|_], length(Xs, N), dice(S0, N, I, S1), pick(I, Xs, X, Rest), shuffle(Rest, Ys, S1, S).
pick(0, [X|Xs], X, Xs) :- !.
pick(I, [Y|Xs], X, [Y|Rest]) :- I1 is I - 1, pick(I1, Xs, X, Rest).

% 本当に起きたこと。人の順に row(who, where, what, when)
truth(Rows, S0, S) :-
    kind(who, Ps), kind(where, As), kind(what, Bs), kind(when, Cs),
    shuffle(As, As1, S0, S1), shuffle(Bs, Bs1, S1, S2), shuffle(Cs, Cs1, S2, S),
    rows(Ps, As1, Bs1, Cs1, Rows).
rows([], [], [], [], []).
rows([P|Ps], [A|As], [B|Bs], [C|Cs], [row(P, A, B, C)|Rows]) :- rows(Ps, As, Bs, Cs, Rows).

has(row(P, _, _, _), who-P). has(row(_, A, _, _), where-A). has(row(_, _, B, _), what-B). has(row(_, _, _, C), when-C).
time(row(_, _, _, T), T).

% 本当のことだけを言う手がかり。だれが台所にいたかは、そのまま言わない
true_clue(same, Rows, same(K1-V1, K2-V2)) :- member(R, Rows), has(R, K1-V1), has(R, K2-V2), order(K1, N1), order(K2, N2), N1 < N2, \+ ( K1 == who, V2 == '台所' ).
true_clue(diff, Rows, diff(K1-V1, K2-V2)) :- member(R, Rows), has(R, K1-V1), member(Q, Rows), Q \== R, has(Q, K2-V2), order(K1, N1), order(K2, N2), N1 < N2.
true_clue(before, Rows, before(K1-V1, K2-V2)) :- member(R, Rows), time(R, T), member(Q, Rows), time(Q, U), T @< U, has(R, K1-V1), K1 \== when, has(Q, K2-V2), K2 \== when.
true_clue(either, Rows, either(K1-V1, K2-V2, K2-V3)) :- member(R, Rows), has(R, K1-V1), K1 \== when, has(R, K2-A), K1 \== K2, K2 \== who, kind(K2, Vs), member(V2, Vs), member(V3, Vs), V2 @< V3, ( A == V2 ; A == V3 ).

some(Type, N, Rows, Clues, S0, S) :- findall(C, true_clue(Type, Rows, C), All), shuffle_some(N, All, Clues, S0, S).
shuffle_some(0, _, [], S, S) :- !.
shuffle_some(_, [], [], S, S) :- !.
shuffle_some(N, All, [C|Cs], S0, S) :- length(All, L), dice(S0, L, I, S1), pick(I, All, C, Rest), N1 is N - 1, shuffle_some(N1, Rest, Cs, S1, S).

% 手がかりを多めに集めて、なくても解けるものを、1 つずつ捨てる。ちがう答えになることは、ありえない。推理だけで解けるので
make(Seed, Rows, Clues) :-
    truth(Rows, Seed, S1),
    some(either, 3, Rows, C1, S1, S2), some(before, 4, Rows, C2, S2, S3), some(diff, 4, Rows, C3, S3, S4), some(same, 4, Rows, C4, S4, S5),
    append(C1, C2, D1), append(D1, C3, D2), append(D2, C4, Many),
    solvable(Many), !,
    shuffle(Many, Mixed, S5, _), prune(Mixed, [], Clues).
make(Seed, Rows, Clues) :- dice(Seed, 2, _, S), make(S, Rows, Clues).

prune([], Kept, Kept).
prune([C|Cs], Kept, Clues) :- append(Cs, Kept, Rest), ( solvable(Rest) -> prune(Cs, Kept, Clues) ; prune(Cs, [C|Kept], Clues) ).

% プリンは台所にあった。だから、台所にいた人が食べた
culprit(Who) :- known(who-Who, where-'台所', yes, _).
