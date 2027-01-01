-- | 文字の列を、ことばの列にする。全角の数字やかっこも、半角と同じに扱う。
module Lexer (Token (..), Located, tokenize) where

import Data.Char (isAlpha, isAlphaNum, isDigit, isSpace)
import Syntax

data Token = Word String | Number Integer | Decimal Double | Quote String | Symbol String | EndOfFile deriving (Eq, Show)

type Located = (Pos, Token)

symbols :: [String]
symbols = ["->", "==", "!=", "<=", ">=", "&&", "||", "+", "-", "*", "/", "%", "<", ">", "=", "!", "(", ")", "{", "}", "[", "]", ",", ":", ";"]

-- | 全角を半角にそろえる
narrow :: Char -> Char
narrow c
  | c >= '！' && c <= '～' = toEnum (fromEnum c - 0xFEE0)
  | c == '、' = ','
  | otherwise = c

tokenize :: String -> Either Problem [Located]
tokenize = go (Pos 1 1) . prepare
  where
    -- 「」の中と、// の後ろは、書いたままにしておく
    prepare ('「' : rest) = let (inside, after) = quoted (0 :: Int) rest in '「' : inside ++ prepare after
    prepare text@(c : rest)
      | take 2 (map narrow (take 2 text)) == "//" = let (comment, after) = break (== '\n') rest in '/' : '/' : drop 1 comment ++ prepare after
      | otherwise = narrow c : prepare rest
    prepare [] = []

    -- 対になる 」 まで。行の終わりまでになければ、そこで切る
    quoted depth text = case text of
      '\\' : c : rest | c /= '\n' -> keep ['\\', c] depth rest
      '「' : rest -> keep "「" (depth + 1) rest
      '」' : rest | depth == 0 -> ("」", rest) | otherwise -> keep "」" (depth - 1) rest
      c : rest | c /= '\n' -> keep [c] depth rest
      _ -> ("", text)
    keep cs depth rest = let (inside, after) = quoted depth rest in (cs ++ inside, after)

    go pos [] = Right [(pos, EndOfFile)]
    go pos ('\n' : rest) = go (Pos (line pos + 1) 1) rest
    go pos ('/' : '/' : rest) = go pos (dropWhile (/= '\n') rest)
    go pos text@(c : rest)
      | isSpace c = go (right 1 pos) rest
      | isDigit c = number pos text
      | c == '「' =
          let (inside, after) = quoted (0 :: Int) rest
           in if null inside || last inside /= '」' || not (closed inside)
                then Left (Problem pos "「 が閉じていません")
                else (:) . (,) pos . Quote <$> unescape pos (init inside) <*> go (right (1 + length inside) pos) after
      | isAlpha c || c == '_' =
          let (word, after) = span (\x -> isAlphaNum x || x == '_') text
           in ((pos, Word word) :) <$> go (right (length word) pos) after
      | otherwise = case filter (`starts` text) symbols of
          (s : _) -> ((pos, Symbol s) :) <$> go (right (length s) pos) (drop (length s) text)
          [] -> Left (Problem pos ("「" ++ [c] ++ "」は使えません"))

    number pos text =
      let (whole, after) = span isDigit text
       in case after of
            ('.' : more@(d : _)) | isDigit d ->
              let (part, end) = span isDigit more
                  size = length whole + 1 + length part
               in ((pos, Decimal (read (whole ++ "." ++ part))) :) <$> go (right size pos) end
            _ | read whole > (9223372036854775807 :: Integer) -> Left (Problem pos "数が大きすぎます（64 ビットまで）")
            _ -> ((pos, Number (read whole)) :) <$> go (right (length whole) pos) after

    -- 切られたものと、\」 で終わるものを、見分ける
    closed inside = let (again, rest) = quoted (0 :: Int) inside in length again == length inside && null rest && endsPlain inside
    endsPlain ('\\' : _ : rest) = endsPlain rest
    endsPlain [_] = True
    endsPlain (_ : rest) = endsPlain rest
    endsPlain [] = False

    unescape _ [] = Right []
    unescape pos ('\\' : c : rest) = case lookup c [('n', '\n'), ('\\', '\\'), ('「', '「'), ('」', '」')] of
      Just one -> (one :) <$> unescape pos rest
      Nothing -> Left (Problem pos ("「\\" ++ [c] ++ "」は知りません"))
    unescape pos (c : rest) = (c :) <$> unescape pos rest

    right n (Pos l c) = Pos l (c + n)
    starts s text = take (length s) text == s
