# frozen_string_literal: true

require 'cgi'
require 'strscan'

module Slopssg
  # Markdown を HTML にする。見出し、段落、一覧、引用、コード、表、リンク、画像、強調がわかる。
  class Markdown
    Heading = Struct.new(:level, :text, :id)

    attr_reader :headings

    def self.html(text) = new.render(text)

    def initialize
      @headings = []
      @links = {}
      @ids = Hash.new(0)
    end

    def render(text)
      lines = text.encode(universal_newline: true).gsub("\t", '    ').lines(chomp: true)
      blocks(collect_links(lines)).join("\n") + "\n"
    end

    private

    FENCE = /\A {0,3}(`{3,}|~{3,}) *([^`]*?) *\z/
    HEADING = /\A {0,3}(\#{1,6})(?: +(.*?))?(?: +#+)? *\z/
    RULE = /\A {0,3}([-*_])(?: *\1){2,} *\z/
    BULLET = /\A( {0,3})([-*+]|\d{1,9}[.)])( +|\z)(.*)\z/
    TABLE = /\A *\|?(?: *:?-+:? *\|)+ *(?::?-+:? *)?\z/

    # [名前]: 行き先 を先に集めておく。コードの中のものは、集めない
    def collect_links(lines)
      fence = nil
      lines.reject do |line|
        if fence
          fence = nil if line.strip.start_with?(fence) && line.strip.delete(fence[0]).empty?
          next false
        end
        fence = line[FENCE, 1]
        next false if fence
        next false unless (found = line.match(/\A {0,3}\[([^\]]+)\]: *(\S+)(?: +"(.*)")? *\z/))

        @links[found[1].downcase] ||= [found[2], found[3]]
      end
    end

    def blocks(lines)
      out = []
      until lines.empty?
        line = lines.first
        if line.strip.empty? then lines = lines.drop(1)
        elsif (found = line.match(FENCE)) then lines = fence(lines, found, out)
        elsif (found = line.match(HEADING)) then lines = heading(lines, found, out)
        elsif line.match?(RULE)
          out << '<hr>'
          lines = lines.drop(1)
        elsif line.match?(/\A {0,3}>/) then lines = quote(lines, out)
        elsif line.match?(BULLET) then lines = list(lines, out)
        elsif line.start_with?('    ') then lines = indented(lines, out)
        elsif line.include?('|') && lines[1]&.match?(TABLE) && cells(line).size == cells(lines[1]).size then lines = table(lines, out)
        else lines = paragraph(lines, out)
        end
      end
      out
    end

    def fence(lines, found, out)
      mark = found[1]
      body = lines.drop(1).take_while { |l| !(l.strip.start_with?(mark) && l.strip.delete(mark[0]).empty?) }
      name = found[2].split.first
      out << %(<pre><code#{%( class="language-#{escape(name)}") if name}>#{body.map { |l| "#{escape(l)}\n" }.join}</code></pre>)
      lines.drop(body.size + 2)
    end

    def heading(lines, found, out)
      level = found[1].size
      html = inline(found[2].to_s)
      plain = CGI.unescapeHTML(html.gsub(/<[^>]*>/, ''))
      base = plain.downcase.gsub(/[^\p{Word}\- ]/, '').strip.tr(' ', '-')
      base = '見出し' if base.empty?
      count = @ids[base]
      @ids[base] += 1
      id = count.zero? ? base : "#{base}-#{count}"
      @headings << Heading.new(level, plain, id)
      out << %(<h#{level} id="#{escape(id)}">#{html}</h#{level}>)
      lines.drop(1)
    end

    def quote(lines, out)
      body = lines.take_while.with_index { |l, i| l.match?(/\A {0,3}>/) || (i.positive? && !l.strip.empty? && !starts_block?(l)) }
      out << "<blockquote>\n#{blocks(body.map { |l| l.sub(/\A {0,3}> ?/, '') }).join("\n")}\n</blockquote>"
      lines.drop(body.size)
    end

    def list(lines, out)
      ordered = lines.first[BULLET, 2].match?(/\d/)
      start = lines.first[BULLET, 2].to_i
      kind = lines.first[BULLET, 2][-1]
      items = []
      loose = false
      while (found = lines.first&.match(BULLET)) && found[2][-1] == kind && !lines.first.match?(RULE)
        indent = found[1].size + found[2].size + (found[4].empty? || found[3].size > 4 ? 1 : found[3].size)
        item = [lines.first[indent..].to_s]
        lines = lines.drop(1)
        # 字下げしてある行と、空行をはさまない続きは、この項目の中身
        until lines.empty?
          line = lines.first
          break if !line.strip.empty? && !line.start_with?(' ' * indent) && (item.last.strip.empty? || starts_block?(line))

          item << (line.start_with?(' ' * indent) ? line[indent..] : line.lstrip)
          lines = lines.drop(1)
        end
        blank = item.reverse.take_while { |l| l.strip.empty? }.size
        item = item[0, item.size - blank]
        loose ||= item.any? { |l| l.strip.empty? } || (blank.positive? && lines.first&.match?(BULLET) && lines.first[BULLET, 2][-1] == kind)
        items << item
      end
      tag = ordered ? 'ol' : 'ul'
      first = %( start="#{start}") if ordered && start != 1
      body = items.map { |item| "<li>#{item_html(item, loose)}</li>" }
      out << "<#{tag}#{first}>\n#{body.join("\n")}\n</#{tag}>"
      lines
    end

    def item_html(item, loose)
      box = nil
      if (found = item.first&.match(/\A\[([ xX])\] +(.*)\z/))
        box = %(<input type="checkbox" disabled#{' checked' unless found[1] == ' '}> )
        item = [found[2], *item.drop(1)]
      end
      parts = blocks(item)
      # 間に空行のない一覧では、段落の <p> を付けない
      parts = parts.map { |part| part.start_with?('<p>') ? part[3..-5] : part } unless loose
      html = parts.join("\n")
      html = loose && box ? html.sub('<p>', "<p>#{box}") : "#{box}#{html}"
      html.start_with?('<p>', '<ul', '<ol', '<pre', '<blockquote') ? "\n#{html}\n" : html
    end

    def indented(lines, out)
      body = lines.take_while { |l| l.start_with?('    ') || l.strip.empty? }
      body = body[0, body.rindex { |l| !l.strip.empty? } + 1]
      out << "<pre><code>#{body.map { |l| "#{escape(l[4..].to_s)}\n" }.join}</code></pre>"
      lines.drop(body.size)
    end

    def cells(line) = line.strip.sub(/\A\|/, '').sub(/(?<!\\)\|\z/, '').split(/(?<!\\)\|/, -1).map { |cell| cell.strip.gsub('\\|', '|') }

    def table(lines, out)
      aligns = cells(lines[1]).map { |cell| { [true, true] => 'center', [true, false] => 'left', [false, true] => 'right' }[[cell.start_with?(':'), cell.end_with?(':')]] }
      rows = lines.drop(2).take_while { |l| !l.strip.empty? && !starts_block?(l) }
      row = lambda do |line, tag|
        found = cells(line)
        "<tr>#{aligns.each_with_index.map { |align, i| "<#{tag}#{%( style="text-align: #{align}") if align}>#{inline(found[i].to_s)}</#{tag}>" }.join}</tr>"
      end
      body = "\n<tbody>\n#{rows.map { |l| row.call(l, 'td') }.join("\n")}\n</tbody>" unless rows.empty?
      out << "<table>\n<thead>\n#{row.call(lines[0], 'th')}\n</thead>#{body}\n</table>"
      lines.drop(2 + rows.size)
    end

    def starts_block?(line) = [FENCE, HEADING, RULE, BULLET, /\A {0,3}>/].any? { |pattern| line.match?(pattern) }

    def paragraph(lines, out)
      body = [lines.first] + lines.drop(1).take_while { |l| !l.strip.empty? && !starts_block?(l) }
      text = body.map(&:lstrip).join("\n").rstrip
      out << "<p>#{inline(text)}</p>"
      lines.drop(body.size)
    end

    def escape(text) = CGI.escapeHTML(text)

    # 段落の中。先頭から 1 つずつ見て、印の対を探す
    def inline(text, depth = 0)
      return escape(text) if depth > 20

      out = +''
      scan = StringScanner.new(text)
      until scan.eos?
        if scan.skip(/\\(?=[!-\/:-@\[-`{-~])/) then out << escape(scan.getch)
        elsif scan.scan(/(`+)(?!`)(.+?)(?<!`)\1(?!`)/m) then out << code(scan[2])
        elsif scan.skip(/`+/) then out << scan.matched
        elsif scan.skip(/(?: {2,}|\\)\n */) then out << "<br>\n"
        elsif scan.scan(/<((?:https?|mailto):[^\s<>]+)>/) then out << link(scan[1], nil, escape(scan[1].delete_prefix('mailto:')))
        elsif (found = scan.scan(%r{https?://[^\s<>"、。「」（）]*[^\s<>"、。「」（）.,:;!?)'*_]})) then out << link(found, nil, escape(found))
        elsif scan.scan(STRONG) then out << "<strong>#{inline(scan[2], depth + 1)}</strong>"
        elsif scan.scan(/~~(?=\S)(.+?)(?<=\S)~~/m) then out << "<del>#{inline(scan[1], depth + 1)}</del>"
        elsif scan.scan(EMPHASIS) then out << "<em>#{inline(scan[1] || scan[2], depth + 1)}</em>"
        elsif (html = reference(scan, depth)) then out << html
        # 印になりうる文字まで、まとめて進む。言葉の途中の _ は、印にしない
        else out << escape(scan.scan(/(?:\p{Alnum}_+(?=\p{Alnum})|(?!https?:)[^\\`<*_~!\[ \n]| (?! *\n))+/) || scan.getch)
        end
      end
      out
    end

    STRONG = /(\*\*|__)(?=\S)(.+?[*_]*)(?<=\S)\1/m
    EMPHASIS = /\*(?=[^\s*])((?:[^*]|\*\*(?=\S).+?(?<=\S)\*\*)+?)(?<=\S)\*(?!\*)|_(?=[^\s_])(.+?)(?<=[^\s_])_(?![\p{Alnum}_])/m
    REFERENCE = /!?\[((?:[^\[\]\\]|\\.|\[[^\[\]]*\])*)\](?:\((?:<([^<>\n]*)>|([^\s()]*(?:\([^\s()]*\)[^\s()]*)*))(?:\s+"(.*?)")?\)|\[([^\]]*)\])?/m

    def code(text)
      text = text.tr("\n", ' ')
      text = text[1..-2] if text.match?(/\A .*[^ ].* \z/)
      "<code>#{escape(text)}</code>"
    end

    # 行き先がわからなければ nil を返し、読む場所も進めない
    def reference(scan, depth)
      found = scan.check(REFERENCE) && scan.string.byteslice(scan.pos..).match(/\A#{REFERENCE}/o)
      return unless found

      address = found[2] || found[3]
      title = found[4]
      unless address
        name = found[5].to_s.empty? ? found[1] : found[5]
        address, title = @links[name.downcase]
        return unless address
      end
      scan.pos += found[0].bytesize
      if found[0].start_with?('!')
        return %(<img src="#{escape(safe(address))}" alt="#{escape(found[1])}"#{%( title="#{escape(title)}") if title}>)
      end

      link(address, title, inline(found[1], depth + 1))
    end

    def link(address, title, html) = %(<a href="#{escape(safe(address))}"#{%( title="#{escape(title)}") if title}>#{html}</a>)

    # javascript: などは、押しても何も起きないようにする
    def safe(address) = address.match?(/\A(?:https?:|mailto:|tel:|[^:]*\z|[^:]*[\/?#])/i) ? address : '#'
  end
end
