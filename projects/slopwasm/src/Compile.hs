-- | 型を確かめながら、木を WebAssembly の命令にする。まちがいは、最初の 1 つを場所つきで返す。
module Compile (compile, parts) where

import Control.Monad (foldM, unless, when)
import Data.Char (ord)
import Data.List (find, findIndex, nub)
import qualified Data.Map.Strict as M
import Syntax
import qualified Wasm as W
import Wasm (Instr (..))

type Result = Either Problem

-- | もとからある関数。表示は、動かす側（JavaScript）が用意する
builtins :: [(String, [Type], Type)]
builtins = [("表示", [IntT], UnitT), ("表示する小数", [FloatT], UnitT), ("文字", [IntT], UnitT)]

-- | 列と文字列の部品。この言葉で書いてある。中身は何でも 8 バイトなので、整数の列として扱えば、どの列にも使える。
-- 「とる」だけは、この言葉では書けないので allocate で作る。
parts :: String
parts = unlines
  [ "関数 つなぐ(左: [整数], 右: [整数]) -> [整数] {"
  , "  変数 答え = とる(長さ(左) + 長さ(右));"
  , "  数える 番 = 0 から 長さ(左) - 1 まで { 答え[番] = 左[番]; }"
  , "  数える 番 = 0 から 長さ(右) - 1 まで { 答え[長さ(左) + 番] = 右[番]; }"
  , "  返す 答え;"
  , "}"
  , "関数 切り出す(元: [整数], 始め: 整数, 終わり: 整数) -> [整数] {"
  , "  もし 始め < 0 || 終わり < 始め || 終わり > 長さ(元) { 変数 外 = 元[0 - 1]; }"
  , "  変数 答え = とる(終わり - 始め);"
  , "  数える 番 = 0 から 終わり - 始め - 1 まで { 答え[番] = 元[始め + 番]; }"
  , "  返す 答え;"
  , "}"
  , "関数 写す(元: [整数]) -> [整数] { 返す 切り出す(元, 0, 長さ(元)); }"
  , "関数 うめる(大きさ: 整数, 値: 整数) -> [整数] {"
  , "  変数 答え = とる(大きさ);"
  , "  数える 番 = 0 から 大きさ - 1 まで { 答え[番] = 値; }"
  , "  返す 答え;"
  , "}"
  , "関数 同じ(左: [整数], 右: [整数]) -> 真偽 {"
  , "  もし 長さ(左) != 長さ(右) { 返す 偽; }"
  , "  数える 番 = 0 から 長さ(左) - 1 まで { もし 左[番] != 右[番] { 返す 偽; } }"
  , "  返す 真;"
  , "}"
  , "関数 話す(言葉: [整数]) {"
  , "  数える 番 = 0 から 長さ(言葉) - 1 まで { 文字(言葉[番]); }"
  , "  文字(10);"
  , "}"
  -- いちばん小さい数は、正の数にできない。だから、負のまま割っていく
  , "関数 数字(数: 整数) -> [整数] {"
  , "  変数 けた = もし 数 < 0 { 2 } でなければ { 1 };"
  , "  変数 残り = 数 / 10;"
  , "  くり返す 残り != 0 { けた = けた + 1; 残り = 残り / 10; }"
  , "  変数 答え = とる(けた);"
  , "  もし 数 < 0 { 答え[0] = 45; }"
  , "  残り = 数;"
  , "  くり返す 真 {"
  , "    けた = けた - 1;"
  , "    変数 一 = 残り % 10;"
  , "    答え[けた] = 48 + もし 一 < 0 { 0 - 一 } でなければ { 一 };"
  , "    残り = 残り / 10;"
  , "    もし 残り == 0 { 返す 答え; }"
  , "  }"
  , "}"
  ]

-- | 列は、長さ（8 バイト）と、8 バイトずつの中身。足りなければ、メモリを増やす。片づけはしない。
-- 1 GiB まで増えたら止まる
allocate :: W.Func
allocate = W.Func [W.I64] (Just W.I32) [W.I32, W.I32]
  ( [LocalGet 0, ConstI64 (2 ^ (27 :: Int)), Op 0x5A, IfElse Nothing [Op 0x00] []]
  ++ [ConstI32 heap, Mem 0x28 0, LocalSet 1]
  ++ [LocalGet 1, LocalGet 0, Op 0xA7, ConstI32 8, Op 0x6C, Op 0x6A, ConstI32 8, Op 0x6A, LocalSet 2]
  ++ [LocalGet 2, ConstI32 (2 ^ (30 :: Int)), Op 0x4B, IfElse Nothing [Op 0x00] []]
  ++ [LocalGet 2, size, Op 0x00, ConstI32 65536, Op 0x6C, Op 0x4B]
  ++ [IfElse Nothing ([LocalGet 2, ConstI32 65535, Op 0x6A, ConstI32 16, Op 0x76, size, Op 0x00, Op 0x6B, Op 0x40, Op 0x00] ++ [ConstI32 (-1), Op 0x46, IfElse Nothing [Op 0x00] []]) []]
  ++ [ConstI32 heap, LocalGet 2, Mem 0x36 0, LocalGet 1, LocalGet 0, Mem 0x37 0, LocalGet 1]
  ) Nothing
  where size = Op 0x3F

-- | 列の何番目かを、番地にする。外なら止まる。負の数も、符号なしで見ると大きい
locate :: W.Func
locate = W.Func [W.I32, W.I64] (Just W.I32) []
  [LocalGet 1, LocalGet 0, Mem 0x29 0, Op 0x5A, IfElse Nothing [Op 0x00] [], LocalGet 0, LocalGet 1, Op 0xA7, ConstI32 8, Op 0x6C, Op 0x6A, ConstI32 8, Op 0x6A] Nothing

-- | 作りたての列に 1 つ入れて、その列を返す
insert :: W.Func
insert = W.Func [W.I32, W.I64, W.I64] (Just W.I32) []
  [LocalGet 0, LocalGet 1, Op 0xA7, ConstI32 8, Op 0x6C, Op 0x6A, LocalGet 2, Mem 0x37 8, LocalGet 0] Nothing

-- | どの型も、8 バイトの整数として見る
raw :: Type -> [Instr]
raw IntT = []
raw FloatT = [Op 0xBD]
raw _ = [Op 0xAD]

-- | 次に空いている番地を、ここに書いておく。「メモリ」のすぐ後ろ
heap :: Integer
heap = cells * 8

data Env = Env
  { functions :: M.Map String (Int, [Type], Type)
  , scopes :: [M.Map String (Int, Type)]  -- 内側から順に
  , slots :: [Type]                       -- 使った場所（逆順）
  , resultType :: Type
  , loopDepth :: Maybe Int                -- くり返しの中なら、次へ行くまでの段数
  , exitGap :: Int                        -- 抜けるには、それより何段多いか
  , runtime :: M.Map String Int           -- 部品の番号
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

-- | 部品と、書いた人の関数を、1 つにまとめる。列も文字列も使わないなら、部品は入れない
compile :: [Function] -> [Function] -> Result W.Module
compile own program = do
  let first = length builtins + 1 + length program -- ここから先が部品
      table0 = M.fromList [(n, (i, ps, r)) | (i, (n, ps, r)) <- zip [0 ..] builtins]
      numbers = M.fromList (zip ("とる" : "場所" : "入れる" : map name own) [first ..])
  table <- foldM add table0 (zip [length builtins + 1 ..] program)
  ownTable <- foldM add (M.insert "とる" (first, [IntT], ListT IntT) table0) (zip [first + 3 ..] own)
  mapM_ plain (filter exported program)
  fs <- mapM (one numbers table) program
  extra <- mapM (one numbers ownTable) own
  let used = concatMap W.everywhere (concatMap W.instrs fs)
      needed = not (null [() | CallF i <- used, i >= first]) || not (null [() | Text _ <- used])
      texts = nub [t | Text t <- used]
      places = scanl (\from t -> from + 8 + 8 * fromIntegral (length t)) (heap + 8) texts
      addresses = M.fromList (zip texts places)
      fill f = f { W.instrs = map (settle addresses) (W.instrs f) }
      contents = last places : concat [fromIntegral (length t) : map (fromIntegral . ord) t | t <- texts]
  when (last places > 2 ^ (28 :: Int)) $ fail' (Pos 1 1) "文字列が多すぎます"
  pure W.Module
    { W.imports = [W.Import n (map valType ps) (valueOf r) | (n, ps, r) <- builtins]
    , W.funcs = placeFunction : map fill fs ++ (if needed then allocate : locate : insert : extra else [])
    , W.pages = if needed then fromIntegral (last places `div` 65536) + 1 else memoryPages
    , W.statics = if needed then Just (heap, contents) else Nothing
    }
  where
    plain f = case find (`notElem` [IntT, FloatT, BoolT, UnitT]) (result f : map snd (params f)) of
      Just t -> fail' (funAt f) ("公開する関数では、" ++ show t ++ "を受け渡しできません")
      Nothing -> pure ()
    add table (i, f)
      | name f `M.member` table = fail' (funAt f) ("関数「" ++ name f ++ "」が 2 つあります")
      | otherwise = pure (M.insert (name f) (i, map snd (params f), result f) table)
    one numbers table f = do
      let names = map fst (params f)
      case find (\n -> length (filter (== n) names) > 1) names of
        Just n -> fail' (funAt f) ("「" ++ n ++ "」が 2 つあります")
        Nothing -> pure ()
      let scope = M.fromList (zip names (zip [0 ..] (map snd (params f))))
          env = Env table [M.empty, scope] (reverse (map snd (params f))) (result f) Nothing 1 numbers
      (is, env') <- block env (code f)
      unless (result f == UnitT || ends (code f)) $ fail' (funAt f) ("「" ++ name f ++ "」は、最後まで行っても何も返さないことがあります")
      pure W.Func
        { W.funcParams = map (valType . snd) (params f)
        , W.funcResult = valueOf (result f)
        , W.locals = map valType (drop (length (params f)) (reverse (slots env')))
        , W.instrs = is ++ [Op 0x00 | result f /= UnitT] -- ここには来ない
        , W.export = if exported f then Just (name f) else Nothing
        }

-- | 文字列を、置いた番地にする
settle :: M.Map String Integer -> Instr -> Instr
settle addresses i = case i of
  Text t -> ConstI32 (addresses M.! t)
  Block b -> Block (map again b)
  Loop b -> Loop (map again b)
  IfElse t yes no -> IfElse t (map again yes) (map again no)
  _ -> i
  where again = settle addresses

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
  Replace list i e -> do
    (is, t) <- expr env list
    case t of
      ListT inner -> do
        index <- typed env IntT i
        value <- typed env inner e
        pure (is ++ index ++ [part env "場所"] ++ value ++ [Mem (case inner of IntT -> 0x37; FloatT -> 0x39; _ -> 0x36) 0], env)
      StrT -> fail' pos "文字列の中は、書きかえられません"
      _ -> fail' pos (show t ++ "は、列ではありません")
  If c yes no -> do
    test <- typed env BoolT c
    (a, env1) <- block (deeper 1 env) yes
    (b, env2) <- block (deeper 1 env1) no
    pure (test ++ [IfElse Nothing a b], env2 { loopDepth = loopDepth env })
  While c b -> do
    test <- typed env BoolT c
    (is, env') <- block env { loopDepth = Just 0, exitGap = 1 } b
    -- 外の箱（抜ける先）の中に、くり返し（次への行き先）を置く
    pure ([Block [Loop (test ++ [Op 0x45, BrIf 1] ++ is ++ [Br 0])]], env' { loopDepth = loopDepth env, exitGap = exitGap env })
  -- 数はこちらで覚えておくので、中で書きかえても、回る回数は変わらない。終わりの数で比べてから足すので、あふれない
  Count n from to b -> do
    start <- typed env IntT from
    stop <- typed env IntT to
    let i = length (slots env)
        inside = env { slots = IntT : IntT : IntT : slots env, scopes = M.singleton n (i + 2, IntT) : scopes env, loopDepth = Just 0, exitGap = 2 }
    (is, env') <- block inside b
    pure
      ( start ++ [LocalSet i] ++ stop ++ [LocalSet (i + 1)]
          ++ [Block [LocalGet i, LocalGet (i + 1), Op 0x55, BrIf 0, Loop
                [LocalGet i, LocalSet (i + 2), Block is, LocalGet i, LocalGet (i + 1), Op 0x51, BrIf 1, LocalGet i, ConstI64 1, Op 0x7C, LocalSet i, Br 0]]]
      , env' { scopes = scopes env, loopDepth = loopDepth env, exitGap = exitGap env }
      )
  Return e -> case (e, resultType env) of
    (Nothing, UnitT) -> pure ([Op 0x0F], env)
    (Nothing, t) -> fail' pos (show t ++ "を返すはずです")
    (Just _, UnitT) -> fail' pos "この関数は、何も返さないはずです"
    (Just x, t) -> do is <- typed env t x; pure (is ++ [Op 0x0F], env)
  Break -> jump (exitGap env) "抜ける"
  Continue -> jump 0 "次へ"
  Do e -> do
    (is, t) <- expr env e
    pure (is ++ [Op 0x1A | t /= UnitT], env)
  where
    jump extra word = case loopDepth env of
      Nothing -> fail' pos ("「" ++ word ++ "」は、くり返しの中でだけ使えます")
      Just n -> pure ([Br (n + extra)], env)

-- | 部品を呼ぶ
part :: Env -> String -> Instr
part env n = CallF (runtime env M.! n)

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
  StrLit t -> pure ([Text t], StrT)
  ListLit [] -> fail' pos "空の列は、列(0, 0) のように書きます"
  ListLit items@(x : _) -> do
    (_, t) <- expr env x
    when (t == UnitT) $ fail' pos "何も返さないものは、列に入れられません"
    values <- mapM (typed env t) items
    let put i v = ConstI64 i : v ++ raw t ++ [part env "入れる"]
    pure (ConstI64 (fromIntegral (length items)) : part env "とる" : concat (zipWith put [0 ..] values), ListT t)
  Element list i -> do
    (is, t) <- expr env list
    index <- typed env IntT i
    let go inner = pure (is ++ index ++ [part env "場所", Mem (case inner of IntT -> 0x29; FloatT -> 0x2B; _ -> 0x28) 0], inner)
    case t of
      ListT inner -> go inner
      StrT -> go IntT
      _ -> fail' pos (show t ++ "は、列ではありません")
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
    let list = case t of ListT _ -> True; _ -> t == StrT
    if op == Add && list then pure (x ++ y ++ [part env "つなぐ"], t) else
      if op `elem` [Eq, Ne] && t == StrT then pure (x ++ y ++ [part env "同じ"] ++ [Op 0x45 | op == Ne], BoolT) else
      case findIndex (== op) [Add, Sub, Mul, Div, Rem, Eq, Ne, Lt, Gt, Le, Ge] >>= code' t of
        Just n -> pure (x ++ y ++ [Op n], if op `elem` [Add, Sub, Mul, Div, Rem] then t else BoolT)
        Nothing -> fail' pos (show t ++ "には使えない計算です")
  Call "整数" [x] -> convert x [(FloatT, [Op 0xFC, Op 0x06]), (BoolT, [Op 0xAD])] IntT
  Call "小数" [x] -> convert x [(IntT, [Op 0xB9])] FloatT
  Call "平方根" [x] -> do is <- typed env FloatT x; pure (is ++ [Op 0x9F], FloatT)
  Call "文字列" [x] -> do
    (is, t) <- expr env x
    case t of
      StrT -> pure (is, StrT)
      IntT -> pure (is ++ [part env "数字"], StrT)
      BoolT -> pure (is ++ [IfElse (Just W.I32) [Text "真"] [Text "偽"]], StrT)
      -- 列は書きかえられるので、写しを取る
      ListT IntT -> pure (is ++ [part env "写す"], StrT)
      _ -> fail' pos (show t ++ "は、文字列にできません")
  Call "表示" [x] -> do
    (is, t) <- expr env x
    case t of
      FloatT -> pure (is ++ [CallF 1], UnitT)
      BoolT -> pure (is ++ [IfElse (Just W.I32) [Text "真"] [Text "偽"], part env "話す"], UnitT)
      StrT -> pure (is ++ [part env "話す"], UnitT)
      _ -> do same pos IntT t; pure (is ++ [CallF 0], UnitT)
  -- 同じ名前の関数を自分で書いたら、そちらを使う
  Call "長さ" [x] | free "長さ" -> do is <- fst <$> listOf x; pure (is ++ [Mem 0x29 0], IntT)
  Call "切り出す" [x, from, to] | free "切り出す" -> do
    (is, t) <- listOf x
    a <- typed env IntT from
    b <- typed env IntT to
    pure (is ++ a ++ b ++ [part env "切り出す"], t)
  Call "列" [n, x] | free "列" -> do
    size <- typed env IntT n
    (is, t) <- expr env x
    when (t == UnitT) $ fail' pos "何も返さないものは、列に入れられません"
    pure (size ++ is ++ raw t ++ [part env "うめる"], ListT t)
  Call n args -> case M.lookup n (functions env) of
    Nothing -> fail' pos ("関数「" ++ n ++ "」がありません")
    Just (i, ps, r)
      | length ps /= length args -> fail' pos ("「" ++ n ++ "」に渡すのは " ++ show (length ps) ++ " 個です（" ++ show (length args) ++ " 個あります）")
      | otherwise -> do is <- concat <$> sequence (zipWith (typed env) ps args); pure (is ++ [CallF i], r)
  where
    free n = not (n `M.member` functions env)
    listOf x = do
      (is, t) <- expr env x
      case t of
        ListT _ -> pure (is, t)
        StrT -> pure (is, t)
        _ -> fail' (at x) ("列か文字列のはずが、" ++ show t ++ "です")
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
