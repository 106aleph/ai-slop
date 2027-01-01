-- | 文字の列を、ことばの列にする。全角の数字やかっこも、半角と同じに扱う。
module Lexer (Token (..), Located, tokenize) where

import Data.Char (isAlpha, isAlphaNum, isDigit, isSpace)
import Syntax

data Token = Word String | Number Integer | Decimal Double | Symbol String | EndOfFile deriving (Eq, Show)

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
tokenize = go (Pos 1 1) . map narrow
  where
    go pos [] = Right [(pos, EndOfFile)]
    go pos ('\n' : rest) = go (Pos (line pos + 1) 1) rest
    go pos ('/' : '/' : rest) = go pos (dropWhile (/= '\n') rest)
    go pos text@(c : rest)
      | isSpace c = go (right 1 pos) rest
      | isDigit c = number pos text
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

    right n (Pos l c) = Pos l (c + n)
    starts s text = take (length s) text == s
