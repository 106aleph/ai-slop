-- 標準ライブラリーのかわり。数と配列の、いるものだけ
module Kihon where

infixr 0 apply as $
infixr 5 join as <>
infixl 6 plus as +
infixl 6 minus as -
infixl 7 times as *
infixl 7 divide as /
infixl 7 modulo as %
infix 4 same as ==
infix 4 below as <
infixr 3 and as &&
infixr 2 or as ||
infixl 8 at as !

foreign import plus :: Int -> Int -> Int
foreign import minus :: Int -> Int -> Int
foreign import times :: Int -> Int -> Int
foreign import divide :: Int -> Int -> Int
foreign import modulo :: Int -> Int -> Int
foreign import and :: Boolean -> Boolean -> Boolean
foreign import or :: Boolean -> Boolean -> Boolean
foreign import not :: Boolean -> Boolean
foreign import same :: Int -> Int -> Boolean
foreign import below :: Int -> Int -> Boolean

-- 配列
foreign import at :: forall a. Array a -> Int -> a
foreign import size :: forall a. Array a -> Int
foreign import join :: forall a. Array a -> Array a -> Array a
foreign import map :: forall a b. (a -> b) -> Array a -> Array b
foreign import each :: forall b. Int -> (Int -> b) -> Array b
foreign import fold :: forall a b. (b -> a -> b) -> b -> Array a -> b
foreign import filter :: forall a. (a -> Boolean) -> Array a -> Array a
foreign import change :: forall a. Int -> a -> Array a -> Array a

apply :: forall a b. (a -> b) -> a -> b
apply f x = f x

abs :: Int -> Int
abs n = if n < 0 then 0 - n else n

max :: Int -> Int -> Int
max a b = if a < b then b else a
