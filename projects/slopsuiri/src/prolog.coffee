# 小さな Prolog。事実と決まりを読んで、聞かれたことに合う答えを、後戻りしながら探す
# ものは 4 種類: 名前（Atom）、数（JavaScript の数）、まだわからないもの（Var）、組（Struct）

class Atom
  constructor: (@name) ->
class Var
  constructor: (@id) -> @ref = null
class Struct
  constructor: (@name, @args, @key = null) ->
# 決まりの中の変数。使うときに、frame の何番目かで新しい Var に置きかえる
class Slot
  constructor: (@at, @label) ->

atoms = new Map
export atom = (name) ->
  atoms.set name, new Atom name unless atoms.has name
  atoms.get name
NIL = atom '[]'
YES = atom 'true'
count = 0
fresh = -> new Var count++
export deref = (t) ->
  t = t.ref while t instanceof Var and t.ref isnt null
  t

export class Mistake extends Error

# ---- 読む ----

INFIX =
  ':-': [1200, 'xfx'], ';': [1100, 'xfy'], '->': [1050, 'xfy'], ',': [1000, 'xfy']
  '=': [700, 'xfx'], '\\=': [700, 'xfx'], '==': [700, 'xfx'], '\\==': [700, 'xfx'], '@<': [700, 'xfx'], 'is': [700, 'xfx']
  '<': [700, 'xfx'], '>': [700, 'xfx'], '=<': [700, 'xfx'], '>=': [700, 'xfx'], '=:=': [700, 'xfx'], '=\\=': [700, 'xfx']
  '+': [500, 'yfx'], '-': [500, 'yfx'], '*': [400, 'yfx'], '/': [400, 'yfx'], '//': [400, 'yfx'], 'mod': [400, 'yfx']
PREFIX = { ':-': 1200, '\\+': 900, '-': 200 }
TOKEN = ///
  (\s+ | %[^\n]*)                          # 空白と、% から行の終わりまで
  | ([0-9]+)
  | ([A-Z_][A-Za-z0-9_]*)                  # 変数
  | ([a-z\u3041-\u9fff][A-Za-z0-9_\u3041-\u9fff]* | \[\] | !)
  | '((?:[^'\n]|'')*)'
  | ([-+*/\\<>=:@;]+ | [(),|\[\].])
///y

split = (text) ->
  out = []
  TOKEN.lastIndex = at = 0
  while at < text.length
    found = TOKEN.exec text
    unless found
      throw new Mistake "#{text[...at].split('\n').length} 行目の「#{text[at]}」が、読めません"
    [all, blank, number, name, word, quoted, sign] = found
    unless blank?
      # 「f(」のように、名前のすぐ後ろのかっこだけが、中身の始まり
      kind = if number? then 'number' else if name? then 'var' else if quoted? then 'quoted' else if word? then 'atom' else 'sign'
      value = number ? name ? word ? quoted?.replaceAll("''", "'") ? sign
      out.push { kind, value, at, call: text[at + all.length] is '(' }
    at = TOKEN.lastIndex
  out

class Reader
  constructor: (@text) ->
    @tokens = split @text
    @i = 0
  fail: (token) ->
    where = if token then "#{@text[...token.at].split('\n').length} 行目の「#{token.value}」のあたり" else '文の終わり'
    throw new Mistake "#{where}が、おかしいです"
  sees: (value) -> @tokens[@i]?.value is value and @tokens[@i].kind isnt 'quoted'
  eat: (value) -> if @sees value then @i++ else @fail @tokens[@i]
  # 1 つの文。最後は「.」
  sentence: ->
    return null if @i >= @tokens.length
    @names = new Map
    term = @term 1200
    @eat '.'
    term
  variable: (name) ->
    return fresh() if name is '_'
    @names.set name, fresh() unless @names.has name
    @names.get name
  term: (limit) ->
    left = @simple limit
    level = 0
    loop
      token = @tokens[@i]
      break unless token and token.kind isnt 'quoted' and Object.hasOwn INFIX, token.value
      [weight, kind] = INFIX[token.value]
      break if weight > limit or (if kind is 'yfx' then level > weight else level >= weight)
      @i++
      right = @term if kind is 'xfy' then weight else weight - 1
      left = new Struct token.value, [left, right]
      level = weight
    left
  list: (end) ->
    items = [@term 999]
    while @sees ','
      @i++
      items.push @term 999
    items
  simple: (limit) ->
    token = @tokens[@i++]
    @fail() unless token
    { kind, value } = token
    return Number value if kind is 'number'
    return @variable value if kind is 'var'
    if kind is 'sign'
      if value is '('
        inner = @term 1200
        @eat ')'
        return inner
      if value is '['
        items = @list()
        tail = NIL
        if @sees '|'
          @i++
          tail = @term 999
        @eat ']'
        return items.reduceRight ((rest, item) -> new Struct '.', [item, rest]), tail
      if value is '-' and @tokens[@i]?.kind is 'number'
        return -Number @tokens[@i++].value
      if Object.hasOwn(PREFIX, value) and not token.call or value is '\\+'
        return new Struct value, [@term Math.min limit, PREFIX[value]]
      @fail token if value in ['.', ',', ')', ']', '|']
    if token.call
      @i++
      args = @list()
      @eat ')'
      return new Struct value, args
    atom value

# ---- 書く ----

plain = /^[a-z\u3041-\u9fff][A-Za-z0-9_\u3041-\u9fff]*$/
export show = (term, loose = 1200) ->
  term = deref term
  return String term if typeof term is 'number'
  return "_#{term.id}" if term instanceof Var
  return (if plain.test(term.name) or term.name in ['[]', '!'] then term.name else "'#{term.name}'") if term instanceof Atom
  if term.name is '.' and term.args.length is 2
    items = []
    while term instanceof Struct and term.name is '.'
      items.push show term.args[0], 999
      term = deref term.args[1]
    return "[#{items.join ', '}#{if term is NIL then '' else "|#{show term, 999}"}]"
  if term.args.length is 2 and Object.hasOwn INFIX, term.name
    [weight] = INFIX[term.name]
    text = "#{show term.args[0], weight}#{if term.name in [',', '-'] then term.name else " #{term.name} "}#{show term.args[1], weight}"
    return if weight > loose then "(#{text})" else text
  "#{term.name}(#{term.args.map((one) -> show one, 999).join ', '})"

# Prolog の並びを、JavaScript の配列に
export items = (term) ->
  term = deref term
  out = []
  while term instanceof Struct and term.name is '.'
    out.push deref term.args[0]
    term = deref term.args[1]
  out

# ---- 動かす ----

LIBRARY = '''
member(X, [X|_]).
member(X, [_|Xs]) :- member(X, Xs).
append([], Ys, Ys).
append([X|Xs], Ys, [X|Zs]) :- append(Xs, Ys, Zs).
reverse(Xs, Ys) :- '$reverse'(Xs, [], Ys).
'$reverse'([], Ys, Ys).
'$reverse'([X|Xs], Seen, Ys) :- '$reverse'(Xs, [X|Seen], Ys).
'''

rank = (t) -> if t instanceof Var then 0 else if typeof t is 'number' then 1 else if t instanceof Atom then 2 else 3
# 並べるときの順番。変数、数、名前、組
compare = (a, b) ->
  a = deref a
  b = deref b
  return 0 if a is b
  return rank(a) - rank(b) if rank(a) isnt rank(b)
  switch rank a
    when 0 then a.id - b.id
    when 1 then a - b
    when 2 then (if a.name < b.name then -1 else 1)
    else
      return a.args.length - b.args.length if a.args.length isnt b.args.length
      return (if a.name < b.name then -1 else 1) if a.name isnt b.name
      for one, i in a.args
        order = compare one, b.args[i]
        return order if order
      0

copy = (term, seen) ->
  term = deref term
  if term instanceof Var
    seen.set term, fresh() unless seen.has term
    return seen.get term
  return term unless term instanceof Struct
  new Struct term.name, term.args.map (one) -> copy one, seen

# 「名前/中身の数」。毎回つなげると遅いので、決まりを覚えるときに作っておく
keyOf = (term) -> term.key ?= "#{term.name}/#{term.args?.length ? 0}"

# 決まりの変数を、番号にしておく
freeze = (term, slots) ->
  term = deref term
  if term instanceof Var
    slots.set term, new Slot slots.size unless slots.has term
    return slots.get term
  return term unless term instanceof Struct
  new Struct term.name, (term.args.map (one) -> freeze one, slots), keyOf term
thaw = (term, frame) ->
  return (frame[term.at] ?= fresh()) if term instanceof Slot
  return term unless term instanceof Struct
  new Struct term.name, (thaw one, frame for one in term.args), term.key

export class Prolog
  constructor: (text = '') ->
    @rules = new Map
    @trail = []
    @steps = 0
    @consult LIBRARY
    @consult text

  consult: (text) ->
    reader = new Reader text
    while term = reader.sentence()
      # 「:- dynamic(f/2).」だけは、からの棚を作る。ほかの命令はない
      if term instanceof Struct and term.name is ':-' and term.args.length is 1
        [{ args: [name, size] }] = term.args[0].args
        @rules.set "#{name.name}/#{size}", []
      else @add term
    this

  add: (term) ->
    [head, body] = if term instanceof Struct and term.name is ':-' then term.args else [term, YES]
    head = deref head
    key = "#{head.name}/#{head.args?.length ? 0}"
    throw new Mistake "「#{show head}」には、決まりを足せません" if head instanceof Var or typeof head is 'number' or Object.hasOwn(BUILTIN, key) or CONTROL.has key
    slots = new Map
    rule = { head: freeze(head, slots), body: freeze(body, slots), size: slots.size, gone: false }
    # 探している途中で増えても、その探しものには見えないように、並びを作り直す
    @rules.set key, [...(@rules.get(key) ? []), rule]

  bind: (variable, value) ->
    variable.ref = value
    @trail.push variable
    true
  undo: (mark) ->
    @trail.pop().ref = null while @trail.length > mark
    return

  unify: (a, b) ->
    a = deref a
    b = deref b
    return true if a is b
    return @bind a, b if a instanceof Var
    return @bind b, a if b instanceof Var
    return false unless a instanceof Struct and b instanceof Struct and a.name is b.name and a.args.length is b.args.length
    for one, i in a.args
      return false unless @unify one, b.args[i]
    true

  # 決まりの頭と、聞かれたことを合わせる。合うところまでしか、新しい組を作らない
  meet: (pattern, term, frame) ->
    if pattern instanceof Slot
      known = frame[pattern.at]
      return @unify known, term if known?
      frame[pattern.at] = term
      return true
    term = deref term
    return pattern is term or term instanceof Var and @bind term, pattern unless pattern instanceof Struct or term instanceof Var
    return @bind term, thaw pattern, frame if term instanceof Var
    return false unless term instanceof Struct and term.name is pattern.name and term.args.length is pattern.args.length
    for one, i in pattern.args
      return false unless @meet one, term.args[i], frame
    true

  number: (term) ->
    term = deref term
    return term if typeof term is 'number'
    throw new Mistake "「#{show term}」は、計算できません" unless term instanceof Struct
    [a, b] = (@number one for one in term.args)
    switch "#{term.name}/#{term.args.length}"
      when '+/2' then a + b
      when '-/2' then a - b
      when '*/2' then a * b
      when '-/1' then -a
      when '///2', 'mod/2'
        throw new Mistake '0 では割れません' if b is 0
        if term.name is 'mod' then ((a % b) + b) % b else Math.trunc a / b
      else throw new Mistake "「#{show term}」は、計算できません"

  # 答えを 1 つずつ返す。続き（next）は、{ goal, next, cut } をつないだもの。choices は、後戻りできる場所の山
  solve: (goal, limit = 50000000) ->
    base = @trail.length
    choices = []
    next = { goal, next: null, cut: 0 }
    fuel = limit
    back = =>
      return false unless choices.length
      last = choices[choices.length - 1]
      @undo last.mark
      if last.rules
        next = last
        true
      else
        choices.pop()
        next = last.next
        true
    try
      loop
        if next is null
          yield this
          return unless back()
          continue
        throw new Mistake 'いつまでも終わらないので、止めました' if --fuel < 0
        @steps++
        # 後戻りしてきたとき。次の決まりから続ける
        if next.rules
          choice = next
          { term, rest, rules } = choice
          at = choice.at
        else
          { goal, cut } = next
          rest = next.next
          term = deref goal
          throw new Mistake '何を聞かれているか、わかりません' if term instanceof Var or typeof term is 'number'
          args = term.args
          choice = null
          key = keyOf term
          if CONTROL.has key
            switch key
              when 'true/0' then next = rest
              when '!/0'
                choices.length = cut
                next = rest
              when '$cut/1'
                choices.length = args[0]
                next = rest
              when 'fail/0'
                return unless back()
              when ',/2' then next = { goal: args[0], cut, next: { goal: args[1], cut, next: rest } }
              when ';/2', '->/2'
                [left, right] = if key is ';/2' then [deref(args[0]), args[1]] else [term, atom 'fail']
                choices.push { mark: @trail.length, next: { goal: right, cut, next: rest } }
                # もし。条件が 1 つ見つかったら、ほかの条件も、でなければ、も捨てる
                if left instanceof Struct and left.name is '->'
                  then_ = { goal: left.args[1], cut, next: rest }
                  next = { goal: left.args[0], cut: choices.length, next: { goal: new Struct('$cut', [choices.length - 1]), cut, next: then_ } }
                else next = { goal: left, cut, next: rest }
              when '\\+/1'
                if @once args[0]
                  return unless back()
                else next = rest
              when 'call/1' then next = { goal: args[0], cut: choices.length, next: rest }
            continue
          if builtin = BUILTIN[key]
            if builtin.call this, args then next = rest
            else return unless back()
            continue
          rules = @rules.get key
          throw new Mistake "「#{term.name}」（中身 #{args?.length ? 0} 個）という決まりは、ありません" unless rules
          at = 0
        # 合う決まりを探す
        mark = @trail.length
        args = term.args
        first = args and deref args[0]
        found = false
        # 次に合いそうな決まり。合わせると変数が決まってしまうので、先に見ておく
        seek = (i) ->
          i++ while i < rules.length and (rules[i].gone or first and differs rules[i].head.args[0], first)
          i
        more = seek at
        while more < rules.length
          rule = rules[more]
          more = seek more + 1
          frame = new Array rule.size
          ok = true
          if args
            for one, i in rule.head.args when not @meet one, args[i], frame
              ok = false
              break
          if ok
            found = true
            break
          @undo mark
        # まだ試していない決まりが残っていれば、後戻りの場所にする
        height = if choice then choices.length - 1 else choices.length
        if found and more < rules.length
          if choice then choice.at = more
          else choices.push { mark, term, rest, rules, at: more }
        else if choice then choices.pop()
        if found
          next = if rule.body is YES then rest else { goal: thaw(rule.body, frame), cut: height, next: rest }
        else return unless back()
    finally
      @undo base

  # 1 つでも答えがあるか。見つけたものは、残さない
  once: (goal) ->
    for _ from @solve goal
      return true
    false

  # 聞いて、変数の名前ごとの答えを、1 つずつ返す
  ask: (text) ->
    reader = new Reader if /\.\s*$/.test text then text else "#{text} ."
    goal = reader.sentence()
    return unless goal
    for _ from @solve goal
      yield Object.fromEntries ([name, copy(value, new Map)] for [name, value] from reader.names when name[0] isnt '_')
    return

  first: (text) ->
    for answer from @ask text
      return answer
    null

# 合わないことが、合わせてみる前にわかるか。1 つめの中身だけを、奥まで見る
differs = (pattern, term) ->
  term = term.ref while term instanceof Var and term.ref isnt null
  return false if pattern instanceof Slot or term instanceof Var
  return pattern isnt term unless pattern instanceof Struct
  return true unless term instanceof Struct and term.name is pattern.name and term.args.length is pattern.args.length
  for one, i in pattern.args
    return true if differs one, term.args[i]
  false

CONTROL = new Set ['true/0', '!/0', 'fail/0', ',/2', ';/2', '->/2', '\\+/1', 'call/1', '$cut/1']
BUILTIN = Object.assign Object.create(null),
  '=/2': ([a, b]) -> @unify a, b
  '\\=/2': ([a, b]) ->
    mark = @trail.length
    same = @unify a, b
    @undo mark
    not same
  '==/2': ([a, b]) -> compare(a, b) is 0
  '\\==/2': ([a, b]) -> compare(a, b) isnt 0
  '@</2': ([a, b]) -> compare(a, b) < 0
  'is/2': ([a, b]) -> @unify a, @number b
  '</2': ([a, b]) -> @number(a) < @number(b)
  '>/2': ([a, b]) -> @number(a) > @number(b)
  '=</2': ([a, b]) -> @number(a) <= @number(b)
  '>=/2': ([a, b]) -> @number(a) >= @number(b)
  '=:=/2': ([a, b]) -> @number(a) is @number(b)
  '=\\=/2': ([a, b]) -> @number(a) isnt @number(b)
  'var/1': ([a]) -> deref(a) instanceof Var
  'atom/1': ([a]) -> deref(a) instanceof Atom
  'number/1': ([a]) -> typeof deref(a) is 'number'
  'length/2': ([a, b]) -> @unify b, items(a).length
  'assertz/1': ([a]) ->
    @add copy a, new Map
    true
  'retractall/1': ([a]) ->
    a = deref a
    key = "#{a.name}/#{a.args?.length ? 0}"
    @rules.set key, (@rules.get(key) ? []).filter (rule) =>
      mark = @trail.length
      rule.gone = @unify a, thaw rule.head, []
      @undo mark
      not rule.gone
    true
  'findall/3': ([what, goal, out]) ->
    found = []
    found.push copy what, new Map for _ from @solve goal
    @unify out, found.reduceRight ((rest, one) -> new Struct '.', [one, rest]), NIL
