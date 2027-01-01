// スロップ語の文法。名前にひらがなを使えないことにして、空白なしでも読めるようにしている。
{{
  const binary = (head, tail) => tail.reduce((left, [op, right, line]) => ({ type: 'calc', op, left, right, line }), head);
}}
{
  const line = () => location().start.line;
}

Program = _ body:Statement* { return body; }

Statement
  = 'たぶん' _ body:Block { return { type: 'maybe', body, line: line() }; }
  / '念のため' _ body:Block { return { type: 'twice', body, line: line() }; }
  / 'あとでやる' _ body:Block { return { type: 'later', body, line: line() }; }
  / 'そのうち' _ body:Block { return { type: 'never', body, line: line() }; }
  / 'ずっと' _ body:Block { return { type: 'while', test: null, body, line: line() }; }
  / '試す' _ body:Block 'ダメなら' _ other:Block { return { type: 'try', body, other, line: line() }; }
  / '手順' __ name:Name '（' _ args:Names? '）' _ body:Block { return { type: 'define', name, args: args ?? [], body, line: line() }; }
  / 'やめる' _ End { return { type: 'break', line: line() }; }
  / '申し訳ありません' _ End { return { type: 'sorry', line: line() }; }
  / item:Name 'を' _ list:Expression 'から順に' _ body:Block { return { type: 'each', item, list, body, line: line() }; }
  / name:Name 'を' _ by:Expression 'だけ'? _ way:('増やす' / '減らす') _ End { return { type: 'set', name, value: { type: 'calc', op: way === '増やす' ? '+' : '-', left: { type: 'name', name, line: line() }, right: by, line: line() }, line: line() }; }
  / name:Name 'は' _ value:List End { return { type: 'set', name, value, line: line() }; }
  / test:Condition 'なら' _ body:Block other:('でなければ' _ @(Block / one:Statement { return [one]; }))? { return { type: 'if', test, body, other: other ?? [], line: line() }; }
  / test:Condition 'の間' _ body:Block { return { type: 'while', test, body, line: line() }; }
  / count:Expression '回' _ body:Block { return { type: 'times', count, body, line: line() }; }
  / value:Expression 'と言う' _ End { return { type: 'say', value, line: line() }; }
  / value:Expression 'を返す' _ End { return { type: 'return', value, line: line() }; }
  / call:Call End { return { type: 'do', call, line: line() }; }

Block = '{' _ body:Statement* '}' _ { return body; }
End '。' = '。' _
Names = head:Name tail:('、' _ @Name)* { return [head, ...tail]; }

Condition = head:Both tail:('または' _ @Both)* { return tail.reduce((left, right) => ({ type: 'or', left, right }), head); }
Both = head:Compare tail:('かつ' _ @Compare)* { return tail.reduce((left, right) => ({ type: 'and', left, right }), head); }
Compare
  = left:Expression 'が' _ right:Expression op:('より大きい' / 'より小さい' / '以上' / '以下' / 'と同じ' / 'と違う' / 'で割り切れる') _ { return { type: 'compare', op, left, right, line: line() }; }

List = head:Expression tail:('、' _ @Expression)* { return tail.length ? { type: 'list', items: [head, ...tail] } : head; }
// 「と」は、言葉をつなぐ。「と言う」「と同じ」「と違う」の「と」は、つながない
Expression = of:Joined asked:('と聞いた返事' _)? { return asked ? { type: 'ask', of, line: line() } : of; }
Joined = head:Sum tail:('と' !('言う' / '同じ' / '違う' / '聞いた') _ @Sum)* { return tail.reduce((left, right) => ({ type: 'join', left, right }), head); }
Sum = head:Product tail:(op:[+\-＋－] _ right:Product { return [{ '＋': '+', '－': '-' }[op] ?? op, right, line()]; })* { return binary(head, tail); }
Product = head:Part tail:(op:[*/%×÷] _ right:Part { return [{ '×': '*', '÷': '/' }[op] ?? op, right, line()]; })* { return binary(head, tail); }
Part = of:Value parts:('の' _ @(
    'どれか' _ { return { type: 'any' }; }
  / '数' _ { return { type: 'count' }; }
  / way:('さかさま' / '合計' / '小さい順' / '大きい順') _ { return { type: 'made', way }; }
  / index:Value '番目' _ { return { type: 'at', index }; }))* { return parts.reduce((of, part) => ({ ...part, of, line: line() }), of); }
Value
  = Call
  / text:Text { return { type: 'value', value: text }; }
  / number:Number { return { type: 'value', value: number }; }
  / '（' _ inside:List '）' _ { return inside; }
  / name:Name { return { type: 'name', name, line: line() }; }

Call = name:Name '（' _ args:('' @Expression|.., '、' _|) '）' _ { return { type: 'call', name, args, line: line() }; }
Text = '「' letters:$[^」]* '」' _ { return letters; }
Number = digits:$([0-9]+ ('.' [0-9]+)?) _ { return Number(digits); }
  / digits:$[０-９]+ _ { return Number(digits.normalize('NFKC')); }
Name = !Word name:$([A-Za-z_々ァ-ヴー一-龠] (!Tail [A-Za-z0-9_々ァ-ヴー一-龠])*) _ { return name; }
// 名前の終わりに付く決まった言葉は、名前に入れない
Tail = '回' _ '{' / '以上' _ ('なら' / 'の間' / 'かつ' / 'または') / '以下' _ ('なら' / 'の間' / 'かつ' / 'または') / '番目'
Word = ('手順' __ / '試す' / '念のため' / '申し訳')

_ = ([ \t\r\n\u3000] / '※' [^\n]*)*
__ = [ \t\r\n\u3000]+
