module Main (main) where

import Compile (compile, parts)
import qualified Data.ByteString.Lazy as L
import Data.Char (isAscii)
import Lexer (tokenize)
import Parser (parseProgram)
import Syntax
import System.Environment (getArgs)
import System.Exit (exitWith, ExitCode (..))
import System.IO
import Wasm (encode)

main :: IO ()
main = do
  mapM_ (`hSetEncoding` utf8) [stdout, stderr]
  args <- getArgs
  case args of
    [from, to] -> do
      source <- withFile from ReadMode $ \h -> do hSetEncoding h utf8; s <- hGetContents h; length s `seq` pure s
      case do { own <- tokenize parts >>= parseProgram; tokenize source >>= parseProgram >>= compile own } of
        Right m -> L.writeFile to (encode m)
        Left problem -> hPutStrLn stderr (explain from source problem) >> exitWith (ExitFailure 1)
    _ -> hPutStrLn stderr "使い方: slopwasm 入力.slop 出力.wasm" >> exitWith (ExitFailure 2)

-- | まちがいの場所を、その行と印で見せる
explain :: FilePath -> String -> Problem -> String
explain file source (Problem (Pos l c) why) =
  unlines [file ++ ":" ++ show l ++ ":" ++ show c ++ ": " ++ why, "  " ++ text, "  " ++ concatMap blank (take (c - 1) text) ++ "^"]
  where
    text = case drop (l - 1) (lines source) of (x : _) -> x; [] -> ""
    blank ch = if isAscii ch then " " else "　"
