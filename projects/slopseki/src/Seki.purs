-- 席替え。全員の願いがかなう並びをさがす。かなわないときは、どの願いどうしがぶつかるかを言う
module Seki where

import Kihon

-- 席は、前の左から順に 0, 1, 2…。窓は左、ドアは右のいちばん後ろ、黒板は前
type Room = { wide :: Int, deep :: Int }

-- 願い。mine と yours は人の番号。場所だけの願いでは、yours は使わない
type Wish = { kind :: Kind, mine :: Int, yours :: Int }

-- 画面と話すときは、番号にする
type Kind = Int

apart = 0 :: Kind
beside = 1 :: Kind
behind = 2 :: Kind
far = 3 :: Kind
window = 4 :: Kind
front = 5 :: Kind
door = 6 :: Kind

column :: Room -> Int -> Int
column room seat = seat % room.wide

line :: Room -> Int -> Int
line room seat = seat / room.wide

-- ななめも 1 と数える遠さ
gap :: Room -> Int -> Int -> Int
gap room a b = max (abs (column room a - column room b)) (abs (line room a - line room b))

lonely :: Wish -> Boolean
lonely wish = 3 < wish.kind

-- mine が a、yours が b に座ったとき、願いがかなうか
happy :: Room -> Wish -> Int -> Int -> Boolean
happy room wish a b
  | wish.kind == apart = 1 < gap room a b
  | wish.kind == beside = line room a == line room b && gap room a b == 1
  | wish.kind == behind = line room b < line room a
  | wish.kind == far = 2 < gap room a b
  | wish.kind == window = column room a == 0
  | wish.kind == front = line room a == 0
  | true = gap room a (room.wide * room.deep - 1) < 2

-- 並び（人ごとの席）で、かなっていない願いの番号
broken :: Room -> Array Wish -> Array Int -> Array Int
broken room wishes seats = filter bad (each (size wishes) \k -> k)
  where
  bad k = let wish = wishes ! k in not (happy room wish (seats ! wish.mine) (seats ! wish.yours))

-- さがす途中の形。left は、あと何回ためせるか
type State = { left :: Int, found :: Array (Array Int) }

-- 人ごとに、座れる席を並べておいて、いちばん迷いの少ない人から決める
-- order は、席をためす順番。変えると、ちがう並びが見つかる
solve :: Room -> Array Wish -> Int -> Array Int -> Int -> State
solve room wishes people order budget = search { left: budget, found: [] } (each people \_ -> 0 - 1) (each people start)
  where
  start who = filter (\seat -> all (\wish -> happy room wish seat seat) (mineOnly who)) order
  mineOnly who = filter (\wish -> lonely wish && wish.mine == who) wishes
  pairs = filter (\wish -> not (lonely wish)) wishes

  search :: State -> Array Int -> Array (Array Int) -> State
  search state seats free
    | state.left == 0 = state
    | true =
        let who = tightest seats free
        in if who < 0 then { left: state.left, found: [ seats ] }
           else fold (sit who seats free) { left: state.left - 1, found: [] } (free ! who)

  sit who seats free state seat
    | 0 < size state.found || state.left == 0 = state
    | true =
        let next = each people \other -> if other == who then [ seat ] else if 0 - 1 < seats ! other then free ! other else filter (fine who seat other) (free ! other)
        in if all (\list -> 0 < size list) next then search state (change who seat seats) next else state

  -- who が seat に座っても、other は there に座れるか
  fine who seat other there = not (seat == there) && all ok pairs
    where
    ok wish
      | wish.mine == who && wish.yours == other = happy room wish seat there
      | wish.mine == other && wish.yours == who = happy room wish there seat
      | true = true

  tightest seats free = fold pick (0 - 1) (each people \k -> k)
    where
    pick best who
      | 0 - 1 < seats ! who = best
      | best < 0 = who
      | true = if size (free ! who) < size (free ! best) then who else best

all :: forall a. (a -> Boolean) -> Array a -> Boolean
all ok list = size (filter ok list) == size list

-- 1 つ外すだけで、かなうようになる願いの集まり。外してもかなわないものは、ぶつかりに関係がない
-- 考えきれなかったときは、かなうことにして残す
clash :: Room -> Array Wish -> Int -> Array Int -> Int -> Array Int
clash room wishes people order budget = fold slim (each (size wishes) \k -> k) (each (size wishes) \k -> k)
  where
  slim keep k =
    let rest = filter (\j -> not (j == k)) keep
        tried = solve room (map (\j -> wishes ! j) rest) people order budget
    in if size tried.found == 0 && 0 < tried.left then rest else keep
