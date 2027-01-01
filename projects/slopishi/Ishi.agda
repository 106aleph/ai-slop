{-# OPTIONS --safe --without-K #-}

-- 石取りゲームの必勝法と、それがまちがっていない証明。
-- 証明が通らないと、このファイルはコンパイルできない。画面の機械は、ここにある関数だけで石を取る。
--
-- きまり: 山がいくつかある。順番に、1 つの山から好きなだけ（1 個以上）取る。取れなくなった人が負け。

module Ishi where

-- 標準ライブラリーは使わない。いるものは、ここで作る

data ⊥ : Set where

¬_ : Set → Set
¬ A = A → ⊥

data _≡_ {A : Set} (x : A) : A → Set where
  refl : x ≡ x

infix 4 _≡_ _<_

sym : {A : Set} {x y : A} → x ≡ y → y ≡ x
sym refl = refl

trans : {A : Set} {x y z : A} → x ≡ y → y ≡ z → x ≡ z
trans refl q = q

cong : {A B : Set} (f : A → B) {x y : A} → x ≡ y → f x ≡ f y
cong f refl = refl

subst : {A : Set} (P : A → Set) {x y : A} → x ≡ y → P x → P y
subst P refl p = p

data Either (A B : Set) : Set where
  left  : A → Either A B
  right : B → Either A B

data Nat : Set where
  zero : Nat
  suc  : Nat → Nat

data Bit : Set where
  o i : Bit

-- 山の石の数を、2 進法で書いたもの。大きいけたが先
data Heap : Nat → Set where
  []  : Heap zero
  _,_ : ∀ {n} → Bit → Heap n → Heap (suc n)

data Heaps (n : Nat) : Set where
  end : Heaps n
  _∷_ : Heap n → Heaps n → Heaps n

infixr 5 _,_ _∷_

-- 数が小さい、ということ。はじめてちがうけたで決まる
data _<_ : ∀ {n} → Heap n → Heap n → Set where
  here  : ∀ {n} {a b : Heap n} → (o , a) < (i , b)
  there : ∀ {n} {x} {a b : Heap n} → a < b → (x , a) < (x , b)

-- 1 手。どこか 1 つの山だけを、小さくする
data Move {n : Nat} : Heaps n → Heaps n → Set where
  take : ∀ {a b hs} → b < a → Move (a ∷ hs) (b ∷ hs)
  skip : ∀ {a hs hs'} → Move hs hs' → Move (a ∷ hs) (a ∷ hs')

-- けたごとの、くり上がらない足し算。同じものどうしは消える
_+_ : Bit → Bit → Bit
o + y = y
i + o = i
i + i = o

_⊕_ : ∀ {n} → Heap n → Heap n → Heap n
[] ⊕ [] = []
(x , a) ⊕ (y , b) = (x + y) , (a ⊕ b)

infixl 6 _+_ _⊕_

none : ∀ {n} → Heap n
none {zero}  = []
none {suc n} = o , none

-- 全部の山を足したもの。none なら「つりあっている」
total : ∀ {n} → Heaps n → Heap n
total end      = none
total (h ∷ hs) = h ⊕ total hs

Even : ∀ {n} → Heaps n → Set
Even hs = total hs ≡ none

-- ここから、足し算についての小さな証明

bit-self : ∀ x → x + x ≡ o
bit-self o = refl
bit-self i = refl

bit-none : ∀ x → x + o ≡ x
bit-none o = refl
bit-none i = refl

bit-swap : ∀ x y z → (x + y) + z ≡ (x + z) + y
bit-swap o o z = sym (bit-none z)
bit-swap o i o = refl
bit-swap o i i = refl
bit-swap i o o = refl
bit-swap i o i = refl
bit-swap i i o = refl
bit-swap i i i = refl

glue : ∀ {n} {x y} {a b : Heap n} → x ≡ y → a ≡ b → (x , a) ≡ (y , b)
glue refl refl = refl

self : ∀ {n} (a : Heap n) → a ⊕ a ≡ none
self []      = refl
self (x , a) = glue (bit-self x) (self a)

swap : ∀ {n} (a b c : Heap n) → (a ⊕ b) ⊕ c ≡ (a ⊕ c) ⊕ b
swap [] [] []                = refl
swap (x , a) (y , b) (z , c) = glue (bit-swap x y z) (swap a b c)

bit-cancel : ∀ x y z → x + z ≡ y + z → x ≡ y
bit-cancel o o z p  = refl
bit-cancel i i z p  = refl
bit-cancel o i o ()
bit-cancel o i i ()
bit-cancel i o o ()
bit-cancel i o i ()

bit-cancel' : ∀ x y z → x + y ≡ x + z → y ≡ z
bit-cancel' o y z p = p
bit-cancel' i o o p = refl
bit-cancel' i i i p = refl
bit-cancel' i o i ()
bit-cancel' i i o ()

top : ∀ {n} {x y} {a b : Heap n} → (x , a) ≡ (y , b) → x ≡ y
top refl = refl

rest : ∀ {n} {x y} {a b : Heap n} → (x , a) ≡ (y , b) → a ≡ b
rest refl = refl

cancel : ∀ {n} (a b c : Heap n) → a ⊕ c ≡ b ⊕ c → a ≡ b
cancel [] [] [] p                = refl
cancel (x , a) (y , b) (z , c) p = glue (bit-cancel x y z (top p)) (cancel a b c (rest p))

cancel' : ∀ {n} (a b c : Heap n) → a ⊕ b ≡ a ⊕ c → b ≡ c
cancel' [] [] [] p                = refl
cancel' (x , a) (y , b) (z , c) p = glue (bit-cancel' x y z (top p)) (cancel' a b c (rest p))

less : ∀ {n} {a b : Heap n} → b < a → ¬ (a ≡ b)
less here ()
less (there p) q = less p (rest q)

-- 定理 1。1 手動かすと、合計はかならず変わる。だから、つりあった形からは、つりあわない形にしか行けない

changes : ∀ {n} {hs hs' : Heaps n} → Move hs hs' → ¬ (total hs ≡ total hs')
changes (take {a} {b} {hs} p) q       = less p (cancel a b (total hs) q)
changes (skip {a} {hs} {hs'} m) q     = changes m (cancel' a (total hs) (total hs') q)

breaks : ∀ {n} {hs hs' : Heaps n} → Even hs → Move hs hs' → ¬ Even hs'
breaks e m e' = changes m (trans e (sym e'))

-- 定理 2。つりあわない形からは、つりあう形にする手が、かならずある
-- 合計 s のいちばん上のけたが 1 の山を見つけて、その山を h ⊕ s にする。それは h より小さい

Hit : ∀ {n} → Heap n → Heap n → Set
Hit s h = (h ⊕ s) < h

under : ∀ {n} (x : Bit) {a b : Heap n} → a < b → ((x + o) , a) < (x , b)
under o p = there p
under i p = there p

over : ∀ {n} (x : Bit) {a b : Heap n} → ((x + o) , a) < (x , b) → a < b
over o (there p) = p
over i (there p) = p

split : ∀ {n} (s a b : Heap n) → Hit s (a ⊕ b) → Either (Hit s a) (Hit s b)
split [] [] [] ()
split (i , s) (i , a) (y , b) p = left here
split (i , s) (o , a) (i , b) p = right here
split (i , s) (o , a) (o , b) ()
split (o , s) (x , a) (y , b) p with split s a b (over (x + y) p)
... | left q  = left (under x q)
... | right q = right (under y q)

empty : ∀ {n} (s : Heap n) → ¬ Hit s none
empty [] ()
empty (o , s) (there p) = empty s p

-- 取ったあとの形と、その手と、つりあった証明
data Reply {n : Nat} (s : Heap n) (hs : Heaps n) : Set where
  reply : ∀ {hs'} → Move hs hs' → total hs' ≡ total hs ⊕ s → Reply s hs

none-left : ∀ {n} (a : Heap n) → none ⊕ a ≡ a
none-left []      = refl
none-left (x , a) = glue refl (none-left a)

assoc : ∀ {n} (a b c : Heap n) → a ⊕ (b ⊕ c) ≡ (a ⊕ b) ⊕ c
assoc [] [] []                = refl
assoc (x , a) (y , b) (z , c) = glue (bits x y z) (assoc a b c)
  where
  bits : ∀ x y z → x + (y + z) ≡ (x + y) + z
  bits o y z = refl
  bits i o z = refl
  bits i i o = refl
  bits i i i = refl

find : ∀ {n} (s : Heap n) (hs : Heaps n) → Hit s (total hs) → Reply s hs
find s end p with empty s p
... | ()
find s (h ∷ hs) p with split s h (total hs) p
... | left q = reply (take q) (swap h s (total hs))
... | right q with find s hs q
...   | reply {hs'} m e = reply (skip m) (trans (cong (h ⊕_) e) (assoc h (total hs) s))

data Look {n : Nat} (s : Heap n) : Set where
  same : s ≡ none → Look s
  more : Hit s s → Look s

look : ∀ {n} (s : Heap n) → Look s
look []      = same refl
look (i , s) = more here
look (o , s) with look s
... | same p = same (glue refl p)
... | more p = more (there p)

-- 機械の手。つりあわせるか、もうつりあっている（自分の負け）と認める
data Answer {n : Nat} (hs : Heaps n) : Set where
  play   : ∀ {hs'} → Move hs hs' → Even hs' → Answer hs
  resign : Even hs → Answer hs

answer : ∀ {n} (hs : Heaps n) → Answer hs
answer hs with look (total hs)
... | same p = resign p
... | more p with find (total hs) hs p
...   | reply m e = play m (trans e (self (total hs)))

-- 定理 3。石は減っていくので、ゲームはかならず終わる

data Ends {n : Nat} (h : Heap n) : Set where
  ends : (∀ {b} → b < h → Ends b) → Ends h

zeros : ∀ {n} {a : Heap n} → Ends a → Ends (o , a)
zeros (ends f) = ends λ { (there p) → zeros (f p) }

ones : ∀ {n} {a : Heap n} → (∀ b → Ends (o , b)) → Ends a → Ends (i , a)
ones z (ends f) = ends λ { here → z _ ; (there p) → ones z (f p) }

shrinks : ∀ {n} (h : Heap n) → Ends h
shrinks []      = ends λ ()
shrinks (o , a) = zeros (shrinks a)
shrinks (i , a) = ones (λ b → zeros (shrinks b)) (shrinks a)

data Stops {n : Nat} (hs : Heaps n) : Set where
  stops : (∀ {hs'} → Move hs hs' → Stops hs') → Stops hs

both : ∀ {n} {h : Heap n} {hs} → Ends h → Stops hs → Stops (h ∷ hs)
both (ends f) (stops g) = stops λ { (take p) → both (f p) (stops g) ; (skip m) → both (ends f) (g m) }

over' : ∀ {n} (hs : Heaps n) → Stops hs
over' end      = stops λ ()
over' (h ∷ hs) = both (shrinks h) (over' hs)

-- まとめ。次の人が勝てる形と、負ける形。取れなくなったら負け、というきまりは、Lose の中に入っている

mutual
  data Win {n : Nat} (hs : Heaps n) : Set where
    by : ∀ {hs'} → Move hs hs' → Lose hs' → Win hs

  data Lose {n : Nat} (hs : Heaps n) : Set where
    any : (∀ {hs'} → Move hs hs' → Win hs') → Lose hs

no : {A : Set} → ⊥ → A
no ()

mutual
  loses : ∀ {n} {hs : Heaps n} → Stops hs → Even hs → Lose hs
  loses (stops f) e = any λ {hs'} m → wins (f m) (breaks e m)

  wins : ∀ {n} {hs : Heaps n} → Stops hs → ¬ Even hs → Win hs
  wins {hs = hs} (stops f) u with answer hs
  ... | play m e = by m (loses (f m) e)
  ... | resign e = no (u e)

-- どの形でも、次の人の勝ちか負けが決まっていて、どちらなのかと、勝ち方がわかる
theorem : ∀ {n} (hs : Heaps n) → Either (Win hs) (Lose hs)
theorem hs with answer hs
... | play m e = left (by m (loses (over' _) e))
... | resign e = right (loses (over' hs) e)

-- ここから下は、画面とのやりとり。中身を、証明のいらない形で渡す

data Bits : Set where
  stop : Bits
  next : Bit → Bits → Bits

data Piles : Set where
  done : Piles
  pile : Bits → Piles → Piles

data Turn : Set where
  quit : Turn
  move : Piles → Turn

pack : ∀ {n} → Bits → Heap n
pack {zero}  b          = []
pack {suc n} stop       = none
pack {suc n} (next x b) = x , pack b

bits : ∀ {n} → Heap n → Bits
bits []      = stop
bits (x , a) = next x (bits a)

piles : ∀ {n} → Heaps n → Piles
piles end      = done
piles (h ∷ hs) = pile (bits h) (piles hs)

turn : ∀ {n} → Heaps n → Turn
turn hs with answer hs
... | play {hs'} m e = move (piles hs')
... | resign e       = quit

sum : ∀ {n} → Heaps n → Bits
sum hs = bits (total hs)
