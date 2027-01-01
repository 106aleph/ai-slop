# 事件と推理を、Prolog に聞いて、日本語にする
import { Prolog, show, items, deref } from './prolog.js'

# 「who-'犬'」を、{ kind, name } に
thing = (term) ->
  [kind, name] = (deref(one).name for one in deref(term).args)
  { kind, name }

who = ({ kind, name }) ->
  switch kind
    when 'who' then name
    when 'where' then "#{name}にいた人"
    when 'what' then "#{name}を持っていた人"
    else "#{name}に来た人"
did = ({ kind, name }, yes_ = true) ->
  switch kind
    when 'who' then (if yes_ then "#{name}" else "#{name}ではない")
    when 'where' then (if yes_ then "#{name}にいた" else "#{name}にはいなかった")
    when 'what' then (if yes_ then "#{name}を持っていた" else "#{name}を持っていなかった")
    else (if yes_ then "#{name}に来た" else "#{name}には来ていない")
# 「ので」につなぐ形
since = (one, yes_) -> if one.kind is 'who' then (if yes_ then "#{one.name}な" else "#{one.name}ではない") else did one, yes_

# 数字の前を、少し空ける
space = (text) -> text.replace /([^\s「、])(\d)/g, '$1 $2'
clueText = ({ name, args: [a, b, c] }) ->
  space switch name
    when 'same' then "#{who a}は、#{did b}。"
    when 'diff' then "#{who a}は、#{did b, false}。"
    when 'before' then "#{who a}は、#{who b}より先に来た。"
    else "#{who a}は、#{b.name}か#{did c}。"

export class Case
  constructor: (rules, seed) ->
    @prolog = new Prolog rules
    made = @prolog.first "make(#{seed}, Rows, Clues)"
    terms = items made.Clues
    @rows = (deref(one).name for one in row.args for row in items made.Rows)
    @facts = terms.map (one) -> { name: one.name, args: one.args.map thing }
    @clues = @facts.map clueText
    keys = terms.map (one) -> show one
    found = @prolog.first "solve(#{show made.Clues}, Steps)"
    @steps = items(found.Steps).map (step) =>
      [a, b, answer, why] = step.args
      left = thing a
      right = thing b
      yes_ = deref(answer).name is 'yes'
      why = deref why
      clue = if why.name in ['clue', 'clue_time'] then keys.indexOf show why.args[0] else -1
      { left, right, yes: yes_, clue, text: space @reason(why, clue) + "#{who left}は、#{did right, yes_}。" }
    @culprit = deref(@prolog.first('culprit(Who)').Who).name

  reason: (why, clue) ->
    parts = why.args
    switch why.name
      when 'clue' then "手がかり #{clue + 1} から、"
      when 'clue_time' then "手がかり #{clue + 1} の順番から、"
      when 'only' then "#{who thing parts[0]}は#{since thing(parts[1]), true}ので、"
      when 'rest' then "#{who thing parts[0]}は、ほかの 3 つとちがうので、残りの 1 つ。"
      else
        # X は Y。その Y について、Z がわかっている
        "「#{who thing parts[0]}」と「#{who thing parts[1]}」は同じ人なので、"

  # 自分で聞く。答えは 20 個まで
  ask: (text) ->
    out = []
    for answer from @prolog.ask text
      names = Object.keys answer
      out.push if names.length then names.map((name) -> "#{name} = #{show answer[name]}").join(', ') else 'はい'
      break if out.length is 20
    out

export KINDS =
  who: ['田中', '佐藤', '鈴木', '犬']
  where: ['台所', '会議室', '屋上', '倉庫']
  what: ['スプーン', 'ノート', '傘', '名刺']
  when: ['1 時', '2 時', '3 時', '4 時']
