-- | ことばの列を、木にする。小さなパーサーコンビネーターも自前。
module Parser (parseProgram) where

import Control.Monad (when)
import Lexer
import Syntax

newtype Parser a = Parser { run :: [Located] -> Either Problem (a, [Located]) }

instance Functor Parser where
  fmap f (Parser p) = Parser $ \s -> do (a, rest) <- p s; pure (f a, rest)

instance Applicative Parser where
  pure a = Parser $ \s -> Right (a, s)
  Parser f <*> Parser p = Parser $ \s -> do (g, s1) <- f s; (a, s2) <- p s1; pure (g a, s2)

instance Monad Parser where
  Parser p >>= f = Parser $ \s -> do (a, rest) <- p s; run (f a) rest

peek :: Parser Token
peek = Parser $ \s -> Right (snd (head s), s)

here :: Parser Pos
here = Parser $ \s -> Right (fst (head s), s)

advance :: Parser Token
advance = Parser step
  where
    step s@[(_, t)] = Right (t, s) -- ファイルの終わりは、消えない
    step ((_, t) : rest) = Right (t, rest)
    step [] = error "ここには来ない"

stop :: String -> Parser a
stop why = Parser $ \s -> Left (Problem (fst (head s)) why)

describe :: Token -> String
describe (Word w) = "「" ++ w ++ "」"
describe (Symbol s) = "「" ++ s ++ "」"
describe (Number n) = show n
describe (Decimal d) = show d
describe (Quote _) = "文字列"
describe EndOfFile = "ファイルの終わり"

-- | 次がこれなら進んで True
eat :: Token -> Parser Bool
eat want = do
  t <- peek
  if t == want then True <$ advance else pure False

need :: Token -> Parser ()
need want = do
  ok <- eat want
  t <- peek
  when (not ok) $ stop (describe want ++ "のはずが、" ++ describe t ++ "があります")

sym, word :: String -> Token
sym = Symbol
word = Word

reserved :: [String]
reserved = ["関数", "公開", "変数", "もし", "でなければ", "くり返す", "数える", "返す", "抜ける", "次へ", "真", "偽", "整数", "小数", "真偽", "メモリ"]

identifier :: Parser String
identifier = do
  t <- peek
  case t of
    Word w | w `notElem` reserved -> w <$ advance
    _ -> stop ("名前のはずが、" ++ describe t ++ "があります")

typeName :: Parser Type
typeName = do
  t <- peek
  case t of
    Word "整数" -> IntT <$ advance
    Word "小数" -> FloatT <$ advance
    Word "真偽" -> BoolT <$ advance
    Word "文字列" -> StrT <$ advance
    Symbol "[" -> ListT <$> (advance *> typeName <* need (sym "]"))
    _ -> stop "型は、整数・小数・真偽・文字列か、[整数] のような列です"

-- | 終わりの記号が来るまで、コンマ区切りで読む
commas :: Token -> Parser a -> Parser [a]
commas end p = do
  done <- eat end
  if done then pure [] else go
  where
    go = do
      a <- p
      more <- eat (sym ",")
      if more then (a :) <$> go else [a] <$ need end

parseProgram :: [Located] -> Either Problem [Function]
parseProgram tokens = fst <$> run go tokens
  where
    go = do
      t <- peek
      if t == EndOfFile then pure [] else (:) <$> function <*> go

function :: Parser Function
function = do
  pos <- here
  public <- eat (word "公開")
  need (word "関数")
  n <- identifier
  need (sym "(")
  ps <- commas (sym ")") ((,) <$> identifier <* need (sym ":") <*> typeName)
  arrow <- eat (sym "->")
  r <- if arrow then typeName else pure UnitT
  b <- block 0
  pure (Function pos n ps r b public)

block :: Int -> Parser [Stmt]
block depth = do
  when (depth > 200) $ stop "かっこが深すぎます"
  need (sym "{")
  go
  where
    go = do
      done <- eat (sym "}")
      if done then pure [] else (:) <$> statement (depth + 1) <*> go

statement :: Int -> Parser Stmt
statement depth = do
  pos <- here
  t <- peek
  Stmt pos <$> case t of
    Word "変数" -> do
      _ <- advance
      n <- identifier
      typed <- eat (sym ":")
      ty <- if typed then Just <$> typeName else pure Nothing
      need (sym "=")
      Let n ty <$> expression depth <* semi
    Word "もし" -> advance *> conditional depth
    Word "くり返す" -> advance *> (While <$> expression depth <*> block depth)
    Word "数える" -> do
      _ <- advance
      n <- identifier
      need (sym "=")
      from <- expression depth <* need (word "から")
      to <- expression depth <* need (word "まで")
      Count n from to <$> block depth
    Word "返す" -> do
      _ <- advance
      empty <- eat (sym ";")
      if empty then pure (Return Nothing) else Return . Just <$> expression depth <* semi
    Word "抜ける" -> Break <$ advance <* semi
    Word "次へ" -> Continue <$ advance <* semi
    _ -> do
      e <- expression depth
      assign <- eat (sym "=")
      if not assign
        then Do e <$ semi
        else case body e of
          Var n -> Assign n <$> expression depth <* semi
          Index address -> Store address <$> expression depth <* semi
          Element list i -> Replace list i <$> expression depth <* semi
          _ -> stop "ここには入れられません"
  where
    semi = need (sym ";")

conditional :: Int -> Parser StmtBody
conditional depth = do
  when (depth > 200) $ stop "「でなければ もし」が続きすぎます"
  c <- expression depth
  yes <- block depth
  other <- eat (word "でなければ")
  if not other
    then pure (If c yes [])
    else do
      pos <- here
      again <- eat (word "もし")
      if again then (\s -> If c yes [Stmt pos s]) <$> conditional (depth + 1) else If c yes <$> block depth

-- | 弱いものから順に。同じ強さなら、左から
levels :: [[(String, Op)]]
levels =
  [ [("||", Or)]
  , [("&&", And)]
  , [("==", Eq), ("!=", Ne), ("<=", Le), (">=", Ge), ("<", Lt), (">", Gt)]
  , [("+", Add), ("-", Sub)]
  , [("*", Mul), ("/", Div), ("%", Rem)]
  ]

expression :: Int -> Parser Expr
expression depth
  | depth > 200 = stop "式が深すぎます"
  | otherwise = climb levels
  where
    climb [] = unary depth
    climb (ops : stronger) = climb stronger >>= loop
      where
        loop left = do
          pos <- here
          t <- peek
          case t of
            Symbol s | Just op <- lookup s ops -> do
              _ <- advance
              right <- climb stronger
              loop (Expr pos (Binary op left right))
            _ -> pure left

unary :: Int -> Parser Expr
unary depth
  | depth > 200 = stop "式が深すぎます"
  | otherwise = do
      pos <- here
      t <- peek
      case t of
        Symbol "-" -> do
          _ <- advance
          e <- unary (depth + 1)
          pure (Expr pos (case body e of IntLit n -> IntLit (negate n); FloatLit d -> FloatLit (negate d); _ -> Negate e))
        Symbol "!" -> advance *> (Expr pos . Not <$> unary (depth + 1))
        _ -> primary depth >>= elements

-- | 後ろに [ ] がつけば、列の中を見る
elements :: Expr -> Parser Expr
elements e = do
  pos <- here
  more <- eat (sym "[")
  if more then (Expr pos . Element e <$> expression 1 <* need (sym "]")) >>= elements else pure e

primary :: Int -> Parser Expr
primary depth = do
  pos <- here
  t <- peek
  let inner = expression (depth + 1)
  case t of
    Number n -> Expr pos (IntLit n) <$ advance
    Decimal d -> Expr pos (FloatLit d) <$ advance
    Quote text -> Expr pos (StrLit text) <$ advance
    Symbol "[" -> Expr pos . ListLit <$> (advance *> commas (sym "]") inner)
    Word "真" -> Expr pos (BoolLit True) <$ advance
    Word "偽" -> Expr pos (BoolLit False) <$ advance
    Word "メモリ" -> Expr pos . Index <$> (advance *> need (sym "[") *> inner <* need (sym "]"))
    Word "もし" -> do
      _ <- advance
      c <- inner
      yes <- need (sym "{") *> inner <* need (sym "}")
      need (word "でなければ")
      Expr pos . IfExpr c yes <$> (need (sym "{") *> inner <* need (sym "}"))
    -- 型の名前を関数のように使うと、変換になる
    Word w | w `elem` ["整数", "小数", "文字列"] -> do
      _ <- advance
      Expr pos . Call w <$> (need (sym "(") *> commas (sym ")") inner)
    Word _ -> do
      n <- identifier
      call <- eat (sym "(")
      if call then Expr pos . Call n <$> commas (sym ")") inner else pure (Expr pos (Var n))
    Symbol "(" -> advance *> inner <* need (sym ")")
    _ -> stop ("式のはずが、" ++ describe t ++ "があります")
