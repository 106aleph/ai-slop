-- | WebAssembly の命令と、その並べ方（バイナリの形）。
module Wasm (everywhere, ValType (..), Instr (..), Func (..), Import (..), Module (..), encode, leb, sleb) where

import Data.Bits (shiftR, testBit, (.&.), (.|.))
import qualified Data.ByteString.Builder as B
import qualified Data.ByteString.Lazy as L
import Data.List (elemIndex, group, nub)
import Data.Maybe (fromJust)
import Data.Word (Word8)

data ValType = I32 | I64 | F64 deriving (Eq, Show)

data Instr
  = Op Word8                      -- 後ろに何もつかない命令
  | LocalGet Int | LocalSet Int
  | ConstI32 Integer | ConstI64 Integer | ConstF64 Double
  | CallF Int
  | Block [Instr] | Loop [Instr]
  | IfElse (Maybe ValType) [Instr] [Instr]
  | Br Int | BrIf Int
  | Load | StoreI                 -- 8 バイトの整数
  | Mem Word8 Int                 -- ほかの読み書き。命令と、ずらす量
  | Text String                   -- 文字列の番地。最後に ConstI32 になる
  deriving (Eq, Show)

data Func = Func { funcParams :: [ValType], funcResult :: Maybe ValType, locals :: [ValType], instrs :: [Instr], export :: Maybe String }
data Import = Import { importName :: String, importParams :: [ValType], importResult :: Maybe ValType }
data Module = Module { imports :: [Import], funcs :: [Func], pages :: Int, statics :: Maybe (Integer, [Integer]) } -- 最初から置いておくもの。番地と、8 バイトずつの中身

-- | 中に入っている命令も、全部取り出す
everywhere :: Instr -> [Instr]
everywhere i = i : case i of
  Block b -> concatMap everywhere b
  Loop b -> concatMap everywhere b
  IfElse _ yes no -> concatMap everywhere (yes ++ no)
  _ -> []

bytes :: [Word8] -> B.Builder
bytes = foldMap B.word8

-- | 符号なしの LEB128。7 ビットずつ、小さいほうから
leb :: Int -> [Word8]
leb n
  | n < 128 = [fromIntegral n]
  | otherwise = (fromIntegral (n .&. 127) .|. 128) : leb (n `shiftR` 7)

-- | 符号つき
sleb :: Integer -> [Word8]
sleb n
  | (rest == 0 && not (testBit low 6)) || (rest == -1 && testBit low 6) = [low]
  | otherwise = (low .|. 128) : sleb rest
  where
    low = fromIntegral (n .&. 127) :: Word8
    rest = n `shiftR` 7

vec :: [B.Builder] -> B.Builder
vec items = bytes (leb (length items)) <> mconcat items

-- | 長さをつけてから、中身を置く
sized :: B.Builder -> B.Builder
sized b = let whole = B.toLazyByteString b in bytes (leb (fromIntegral (L.length whole))) <> B.lazyByteString whole

section :: Word8 -> B.Builder -> B.Builder
section n b = B.word8 n <> sized b

text :: String -> B.Builder
text s = sized (B.stringUtf8 s)

valType :: ValType -> Word8
valType I32 = 0x7F
valType I64 = 0x7E
valType F64 = 0x7C

instr :: Instr -> B.Builder
instr i = case i of
  Op n -> B.word8 n
  LocalGet n -> B.word8 0x20 <> bytes (leb n)
  LocalSet n -> B.word8 0x21 <> bytes (leb n)
  ConstI32 n -> B.word8 0x41 <> bytes (sleb n)
  ConstI64 n -> B.word8 0x42 <> bytes (sleb n)
  ConstF64 d -> B.word8 0x44 <> B.doubleLE d
  CallF n -> B.word8 0x10 <> bytes (leb n)
  Block b -> bytes [0x02, 0x40] <> foldMap instr b <> end
  Loop b -> bytes [0x03, 0x40] <> foldMap instr b <> end
  IfElse t yes no -> bytes [0x04, maybe 0x40 valType t] <> foldMap instr yes <> (if null no then mempty else B.word8 0x05 <> foldMap instr no) <> end
  Br n -> B.word8 0x0C <> bytes (leb n)
  BrIf n -> B.word8 0x0D <> bytes (leb n)
  Load -> bytes [0x29, 3, 0]
  StoreI -> bytes [0x37, 3, 0]
  Mem op offset -> bytes (op : 2 : leb offset)
  Text _ -> error "ここには来ない"
  where
    end = B.word8 0x0B

encode :: Module -> L.ByteString
encode m =
  B.toLazyByteString $
    bytes [0, 0x61, 0x73, 0x6D, 1, 0, 0, 0]
      <> section 1 (vec [B.word8 0x60 <> types ps <> types (maybe [] pure r) | (ps, r) <- signatures])
      <> section 2 (vec [text "slop" <> text (importName i) <> B.word8 0 <> kind (importParams i, importResult i) | i <- imports m])
      <> section 3 (vec [kind (signature f) | f <- funcs m])
      <> section 5 (vec [B.word8 0 <> bytes (leb (pages m))])
      <> section 7 (vec ((text "memory" <> bytes [2, 0]) : [text n <> B.word8 0 <> bytes (leb i) | (i, Just n) <- zip [length (imports m) ..] (map export (funcs m))]))
      <> section 10 (vec [sized (vec [bytes (leb (length g)) <> B.word8 (valType (head g)) | g <- group (locals f)] <> foldMap instr (instrs f) <> B.word8 0x0B) | f <- funcs m])
      <> maybe mempty (\(from, cells) -> section 11 (vec [B.word8 0 <> instr (ConstI32 from) <> B.word8 0x0B <> sized (foldMap (B.int64LE . fromInteger) cells)])) (statics m)
  where
    signature f = (funcParams f, funcResult f)
    signatures = nub ([(importParams i, importResult i) | i <- imports m] ++ map signature (funcs m))
    kind s = bytes (leb (fromJust (elemIndex s signatures)))
    types ts = vec (map (B.word8 . valType) ts)
