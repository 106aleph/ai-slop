-- | ことばの形。型は整数（i64）、小数（f64）、真偽だけ。
module Syntax where

data Type = IntT | FloatT | BoolT | UnitT deriving (Eq)

instance Show Type where
  show IntT = "整数"
  show FloatT = "小数"
  show BoolT = "真偽"
  show UnitT = "なし"

-- | 行と桁。まちがいを知らせるときに使う
data Pos = Pos { line :: Int, column :: Int } deriving (Eq, Show)

data Problem = Problem Pos String deriving (Eq, Show)

data Op = Add | Sub | Mul | Div | Rem | Eq | Ne | Lt | Le | Gt | Ge | And | Or deriving (Eq, Show, Enum, Bounded)

data Expr = Expr { at :: Pos, body :: ExprBody } deriving (Show)

data ExprBody
  = IntLit Integer
  | FloatLit Double
  | BoolLit Bool
  | Var String
  | Binary Op Expr Expr
  | Negate Expr
  | Not Expr
  | Call String [Expr]
  | Index Expr                 -- メモリ[番地]
  | IfExpr Expr Expr Expr
  deriving (Show)

data Stmt = Stmt { stmtAt :: Pos, stmt :: StmtBody } deriving (Show)

data StmtBody
  = Let String (Maybe Type) Expr
  | Assign String Expr
  | Store Expr Expr
  | If Expr [Stmt] [Stmt]
  | While Expr [Stmt]
  | Return (Maybe Expr)
  | Break
  | Continue
  | Do Expr
  deriving (Show)

data Function = Function
  { funAt :: Pos
  , name :: String
  , params :: [(String, Type)]
  , result :: Type
  , code :: [Stmt]
  , exported :: Bool
  }
  deriving (Show)
