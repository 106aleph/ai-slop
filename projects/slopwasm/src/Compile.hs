-- | 型を確かめながら、木を WebAssembly の命令にする。まちがいは、最初の 1 つを場所つきで返す。
module Compile (compile) where

import Control.Monad (foldM, unless, when)
import Data.List (find, findIndex)
import qualified Data.Map.Strict as M
import Syntax
import qualified Wasm as W
import Wasm (Instr (..))

type Result = Either Problem

-- | もとからある関数。表示は、動かす側（JavaScript）が用意する
builtins :: [(String, [Type], Type)]
builtins = [("表示", [IntT], UnitT), ("表示する小数", [FloatT], UnitT), ("文字", [IntT], UnitT)]

data Env = Env
  { functions :: M.Map String (Int, [Type], Type)
  , scopes :: [M.Map String (Int, Type)]  -- 内側から順に
  , slots :: [Type]                       -- 使った場所（逆順）
  , resultType :: Type
  , loopDepth :: Maybe Int                -- くり返しの中なら、外へ出るまでの段数
  }

fail' :: Pos -> String -> Result a
fail' pos why = Left (Problem pos why)

valType :: Type -> W.ValType
valType IntT = W.I64
valType FloatT = W.F64
valType _ = W.I32

valueOf :: Type -> Maybe W.ValType
valueOf UnitT = Nothing
valueOf t = Just (valType t)

compile :: [Function] -> Result W.Module
compile program = do
  table <- foldM add (M.fromList [(n, (i, ps, r)) | (i, (n, ps, r)) <- zip [0 ..] builtins]) (zip [length builtins + 1 ..] program)
  fs <- mapM (one table) program
  pure W.Module { W.imports = [W.Import n (map valType ps) (valueOf r) | (n, ps, r) <- builtins], W.funcs = placeFunction : fs, W.pages = memoryPages }
  where
    add table (i, f)
      | name f `M.member` table = fail' (funAt f) ("関数「" ++ name f ++ "」が 2 つあります")
      | otherwise = pure (M.insert (name f) (i, map snd (params f), result f) table)
    one table f = do
      let names = map fst (params f)
      case find (\n -> length (filter (== n) names) > 1) names of
        Just n -> fail' (funAt f) ("「" ++ n ++ "」が 2 つあります")
        Nothing -> pure ()
      let scope = M.fromList (zip names (zip [0 ..] (map snd (params f))))
          env = Env table [M.empty, scope] (reverse (map snd (params f))) (result f) Nothing
      (is, env') <- block env (code f)
      unless (result f == UnitT || ends (code f)) $ fail' (funAt f) ("「" ++ name f ++ "」は、最後まで行っても何も返さないことがあります")
      pure W.Func
        { W.funcParams = map (valType . snd) (params f)
        , W.funcResult = valueOf (result f)
        , W.locals = map valType (drop (length (params f)) (reverse (slots env')))
        , W.instrs = is ++ [Op 0x00 | result f /= UnitT] -- ここには来ない
        , W.export = if exported f then Just (name f) else Nothing
        }

-- | かならず「返す」で終わるか
ends :: [Stmt] -> Bool
ends = any (go . stmt)
  where
    go (Return _) = True
    go (If _ a b) = ends a && ends b
    go (While c b) | BoolLit True <- body c = not (breaks b)
    go _ = False
    breaks = any (b . stmt)
    b Break = True
    b (If _ x y) = breaks x || breaks y
    b _ = False

-- | 中で作った変数は、外に出ると消える
block :: Env -> [Stmt] -> Result ([Instr], Env)
block env stmts = do
  (is, env') <- foldM step ([], env { scopes = M.empty : scopes env }) stmts
  pure (concat (reverse is), env' { scopes = scopes env })
  where
    step (done, e) s = do (is, e') <- statement e s; pure (is : done, e')

-- | もう 1 段、中に入る
deeper :: Int -> Env -> Env
deeper n env = env { loopDepth = (+ n) <$> loopDepth env }

statement :: Env -> Stmt -> Result ([Instr], Env)
statement env (Stmt pos s) = case s of
  Let n ty e -> do
    (is, t) <- expr env e
    when (t == UnitT) $ fail' pos "何も返さないものは、変数に入れられません"
    maybe (pure ()) (\want -> same pos want t) ty
    when (n `M.member` head (scopes env)) $ fail' pos ("変数「" ++ n ++ "」は、もうあります")
    let i = length (slots env)
    pure (is ++ [LocalSet i], env { slots = t : slots env, scopes = M.insert n (i, t) (head (scopes env)) : tail (scopes env) })
  Assign n e -> do
    (i, want) <- variable env pos n
    is <- typed env want e
    pure (is ++ [LocalSet i], env)
  Store a e -> do
    address <- typed env IntT a
    value <- typed env IntT e
    pure (address ++ place ++ value ++ [StoreI], env)
  If c yes no -> do
    test <- typed env BoolT c
    (a, env1) <- block (deeper 1 env) yes
    (b, env2) <- block (deeper 1 env1) no
    pure (test ++ [IfElse Nothing a b], env2 { loopDepth = loopDepth env })
  While c b -> do
    test <- typed env BoolT c
    (is, env') <- block env { loopDepth = Just 0 } b
    -- 外の箱（抜ける先）の中に、くり返し（次への行き先）を置く
    pure ([Block [Loop (test ++ [Op 0x45, BrIf 1] ++ is ++ [Br 0])]], env' { loopDepth = loopDepth env })
  Return e -> case (e, resultType env) of
    (Nothing, UnitT) -> pure ([Op 0x0F], env)
    (Nothing, t) -> fail' pos (show t ++ "を返すはずです")
    (Just _, UnitT) -> fail' pos "この関数は、何も返さないはずです"
    (Just x, t) -> do is <- typed env t x; pure (is ++ [Op 0x0F], env)
  Break -> jump 1 "抜ける"
  Continue -> jump 0 "次へ"
  Do e -> do
    (is, t) <- expr env e
    pure (is ++ [Op 0x1A | t /= UnitT], env)
  where
    jump extra word = case loopDepth env of
      Nothing -> fail' pos ("「" ++ word ++ "」は、くり返しの中でだけ使えます")
      Just n -> pure ([Br (n + extra)], env)

same :: Pos -> Type -> Type -> Result ()
same pos want got = unless (want == got) $ fail' pos (show want ++ "のはずが、" ++ show got ++ "です")

typed :: Env -> Type -> Expr -> Result [Instr]
typed env want e = do
  (is, got) <- expr env e
  same (at e) want got
  pure is

variable :: Env -> Pos -> String -> Result (Int, Type)
variable env pos n = maybe (fail' pos ("変数「" ++ n ++ "」がありません")) pure (firstJust (map (M.lookup n) (scopes env)))
  where
    firstJust xs = case [x | Just x <- xs] of (x : _) -> Just x; [] -> Nothing

-- | 番地を、8 バイト単位にして、32 ビットにする
place :: [Instr]
place = [CallF (length builtins)]

-- | 大きすぎる番地が、切り捨てられて正しい番地になってしまわないように、確かめてから変える。負の数も、符号なしで見ると大きい
placeFunction :: W.Func
placeFunction = W.Func [W.I64] (Just W.I32) [] [LocalGet 0, ConstI64 cells, Op 0x5A, IfElse Nothing [Op 0x00] [], LocalGet 0, Op 0xA7, ConstI32 8, Op 0x6C] Nothing

-- | 使えるメモリ。1 ページは 64 KiB
memoryPages :: Int
memoryPages = 16

cells :: Integer
cells = fromIntegral memoryPages * 65536 `div` 8

expr :: Env -> Expr -> Result ([Instr], Type)
expr env (Expr pos e) = case e of
  IntLit n -> pure ([ConstI64 n], IntT)
  FloatLit d -> pure ([ConstF64 d], FloatT)
  BoolLit b -> pure ([ConstI32 (if b then 1 else 0)], BoolT)
  Var n -> do (i, t) <- variable env pos n; pure ([LocalGet i], t)
  Negate x -> do
    (is, t) <- expr env x
    case t of
      IntT -> pure (ConstI64 0 : is ++ [Op 0x7D], IntT)
      FloatT -> pure (is ++ [Op 0x9A], FloatT)
      _ -> fail' pos (show t ++ "に「-」はつけられません")
  Not x -> do is <- typed env BoolT x; pure (is ++ [Op 0x45], BoolT)
  Index a -> do is <- typed env IntT a; pure (is ++ place ++ [Load], IntT)
  IfExpr c yes no -> do
    test <- typed env BoolT c
    (a, t) <- expr env yes
    when (t == UnitT) $ fail' pos "「もし」の式は、何かを返すはずです"
    b <- typed env t no
    pure (test ++ [IfElse (Just (valType t)) a b], t)
  -- 左で決まるときは、右を見ない
  Binary And a b -> do x <- typed env BoolT a; y <- typed env BoolT b; pure (x ++ [IfElse (Just W.I32) y [ConstI32 0]], BoolT)
  Binary Or a b -> do x <- typed env BoolT a; y <- typed env BoolT b; pure (x ++ [IfElse (Just W.I32) [ConstI32 1] y], BoolT)
  Binary op a b -> do
    (x, t) <- expr env a
    y <- typed env t b
    case findIndex (== op) [Add, Sub, Mul, Div, Rem, Eq, Ne, Lt, Gt, Le, Ge] >>= code' t of
      Just n -> pure (x ++ y ++ [Op n], if op `elem` [Add, Sub, Mul, Div, Rem] then t else BoolT)
      Nothing -> fail' pos (show t ++ "には使えない計算です")
  Call "整数" [x] -> convert x [(FloatT, [Op 0xFC, Op 0x06]), (BoolT, [Op 0xAD])] IntT
  Call "小数" [x] -> convert x [(IntT, [Op 0xB9])] FloatT
  Call "平方根" [x] -> do is <- typed env FloatT x; pure (is ++ [Op 0x9F], FloatT)
  Call n args -> case M.lookup n (functions env) of
    Nothing -> fail' pos ("関数「" ++ n ++ "」がありません")
    Just (i, ps, r)
      | length ps /= length args -> fail' pos ("「" ++ n ++ "」に渡すのは " ++ show (length ps) ++ " 個です（" ++ show (length args) ++ " 個あります）")
      | otherwise -> do is <- concat <$> sequence (zipWith (typed env) ps args); pure (is ++ [CallF i], r)
  where
    convert x table to = do
      (is, t) <- expr env x
      if t == to then pure (is, to) else case lookup t table of
        Just more -> pure (is ++ more, to)
        Nothing -> fail' pos (show t ++ "は、" ++ show to ++ "にできません")
    code' IntT i = Just ([0x7C, 0x7D, 0x7E, 0x7F, 0x81, 0x51, 0x52, 0x53, 0x55, 0x57, 0x59] !! i)
    code' FloatT i = case [0xA0, 0xA1, 0xA2, 0xA3, 0, 0x61, 0x62, 0x63, 0x64, 0x65, 0x66] !! i of 0 -> Nothing; n -> Just n
    code' BoolT 5 = Just 0x46
    code' BoolT 6 = Just 0x47
    code' _ _ = Nothing
