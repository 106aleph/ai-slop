# frozen_string_literal: true

require 'minitest/autorun'
require 'net/http'
require 'rexml/document'
require 'stringio'
require 'tmpdir'
require_relative '../lib/slopssg'

class MarkdownTest < Minitest::Test
  def html(text) = Slopssg::Markdown.html(text).strip

  def test_blocks
    {
      "# 見出し #\n本文\n続き" => %(<h1 id="見出し">見出し</h1>\n<p>本文\n続き</p>),
      "a\n***\nb" => "<p>a</p>\n<hr>\n<p>b</p>",
      "> a\nb\n> - c" => "<blockquote>\n<p>a\nb</p>\n<ul>\n<li>c</li>\n</ul>\n</blockquote>",
      "```rb x\n<a>\n# 見出しではない\n```\nb" => %(<pre><code class="language-rb">&lt;a&gt;\n<span class="com"># 見出しではない</span>\n</code></pre>\n<p>b</p>),
      "~~~\n```\n閉じない" => "<pre><code>```\n閉じない\n</code></pre>",
      "    a\n\n      b\n\nc" => "<pre><code>a\n\n  b\n</code></pre>\n<p>c</p>",
      "| a | b |\n|:--|--:|\n| `x\\|y` | 2 |\n| 3 |" => %(<table>\n<thead>\n<tr><th style="text-align: left">a</th><th style="text-align: right">b</th></tr>\n</thead>\n<tbody>\n<tr><td style="text-align: left"><code>x|y</code></td><td style="text-align: right">2</td></tr>\n<tr><td style="text-align: left">3</td><td style="text-align: right"></td></tr>\n</tbody>\n</table>),
      '#タグ' => '<p>#タグ</p>',
      '' => ''
    }.each { |text, want| assert_equal want, html(text), text }
  end

  def test_notes_and_ruby
    assert_equal %(<p>あ<sup><a href="#note-1" id="ref-1">1</a></sup>い<sup><a href="#note-2" id="ref-2">2</a></sup>う<sup><a href="#note-1">1</a></sup>[^ない]</p>\n<section class="notes" aria-label="注">\n<ol>\n<li id="note-1"><em>甲</em><sup><a href="#note-3" id="ref-3">3</a></sup> <a href="#ref-1" aria-label="本文に戻る">↩</a></li>\n<li id="note-2">乙 <a href="#ref-2" aria-label="本文に戻る">↩</a></li>\n<li id="note-3">丙 <a href="#ref-3" aria-label="本文に戻る">↩</a></li>\n</ol>\n</section>),
                 html("あ[^a]い[^b]う[^a][^ない]\n\n[^b]: 乙\n[^a]: *甲*[^c]\n[^c]: 丙\n[^使わない]: 丁")
    assert_equal '<p><ruby>仕様<rt>バグ</rt></ruby>です。｜《》 《題》</p>', html('｜仕様《バグ》です。｜《》 《題》')
    page = Slopssg::Markdown.new
    page.render("# ｜念《ねん》のため[^1]\n\n[^1]: x")
    assert_equal '念のため', page.headings.first.text
  end

  def test_code_is_painted
    assert_includes html("```ruby\ndef a = 'x' # 注\n```"), %(<span class="key">def</span> a = <span class="str">&#39;x&#39;</span> <span class="com"># 注</span>)
    assert_includes html("```bash\necho $# a#b\n```"), 'echo $# a#b'
    assert_includes html("```rust\nfn f<'a>(x: &'a str) {} // 注\n```"), '&#39;a str) {} <span class="com">// 注</span>'
    assert_includes html("```知らない言葉\nif 1\n```"), ">if 1\n<"
    dice = Random.new(660)
    1000.times do
      code = Array.new(dice.rand(30)) { ['"', "'", '`', '\\', '#', '//', '/*', '*/', '--', ' ', "\n", 'if', '<b>', '12', '卵', '&'].sample(random: dice) }.join.gsub(/^`+/, '')
      %w[ruby rust js sql].each { |name| assert_equal "#{code}\n".lines, CGI.unescapeHTML(html("~~~~ #{name}\n#{code}\n~~~~")[%r{<code[^>]*>(.*)</code>}m, 1].gsub(%r{</?span[^>]*>}, '')).lines, code }
    end
  end

  def test_lists
    {
      "- a\n- b\n  - c\n- d" => "<ul>\n<li>a</li>\n<li>b\n<ul>\n<li>c</li>\n</ul></li>\n<li>d</li>\n</ul>",
      "- a\n\n- b" => "<ul>\n<li>\n<p>a</p>\n</li>\n<li>\n<p>b</p>\n</li>\n</ul>",
      "3. a\n4. b\n\nc" => "<ol start=\"3\">\n<li>a</li>\n<li>b</li>\n</ol>\n<p>c</p>",
      "- a\n続き\n\n      code" => "<ul>\n<li>\n<p>a\n続き</p>\n<pre><code>code\n</code></pre>\n</li>\n</ul>",
      "- [x] 済み\n- [ ] まだ" => %(<ul>\n<li><input type="checkbox" disabled checked> 済み</li>\n<li><input type="checkbox" disabled> まだ</li>\n</ul>),
      "- a\n* b" => "<ul>\n<li>a</li>\n</ul>\n<ul>\n<li>b</li>\n</ul>"
    }.each { |text, want| assert_equal want, html(text), text }
  end

  def test_inline
    {
      '**太い**、*斜め*、~~消す~~、`<b>`' => '<strong>太い</strong>、<em>斜め</em>、<del>消す</del>、<code>&lt;b&gt;</code>',
      '***両方***' => '<strong><em>両方</em></strong>',
      '*a **b** c*' => '<em>a <strong>b</strong> c</em>',
      'snake_case_name と _斜め_' => 'snake_case_name と <em>斜め</em>',
      '2 * 3 * 4 ** 5' => '2 * 3 * 4 ** 5',
      '\\*a\\* \\\\ `\\*`' => '*a* \\ <code>\\*</code>',
      '`` a`b ``と`閉じない' => '<code>a`b</code>と`閉じない',
      "a  \nb\\\nc" => "a<br>\nb<br>\nc",
      '[a *b*](x "題") ![絵](p.png)' => '<a href="x" title="題">a <em>b</em></a> <img src="p.png" alt="絵">',
      '[a](b_(c)_d) [x] [y](' => '<a href="b_(c)_d">a</a> [x] [y](',
      '<https://a.b/?x=1&y=2> https://a.b/c。続き' => '<a href="https://a.b/?x=1&amp;y=2">https://a.b/?x=1&amp;y=2</a> <a href="https://a.b/c">https://a.b/c</a>。続き',
      '<script>alert("x")</script> &amp;' => '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp;amp;',
      '[押す](javascript:alert(1)) [大](JavaScript:x) [相対](a/b:c)' => '<a href="#">押す</a> <a href="#">大</a> <a href="a/b:c">相対</a>',
      '![" onerror="x](" y)' => nil
    }.each { |text, want| want ? assert_equal("<p>#{want}</p>", html(text), text) : refute_match(/<img[^>]*" onerror/, html(text)) }
    assert_equal %(<p><a href="/z" title="題">名前</a> と <a href="/z" title="題">a</a></p>), html("[名前] と [a][名前]\n\n[名前]: /z \"題\"")
  end

  def test_same_headings_get_different_ids
    page = Slopssg::Markdown.new
    page.render("# a\n# a\n## `b` *c*")
    assert_equal [[1, 'a', 'a'], [1, 'a', 'a-1'], [2, 'b c', 'b-c']], page.headings.map(&:to_a)
  end

  # どんな文字の並びでも、止まらず、開いたものは閉じる
  def test_junk
    dice = Random.new(2687)
    letters = ['｜a《b》', '[^1]', "\n[^1]: ", '*', '_', '`', '[', ']', '(', ')', '!', '<', '>', '~', '#', '-', ' ', '  ', "\n", '|', '\\', 'a', '卵', '1.', ':', '"', 'https://a']
    3000.times do
      text = Array.new(dice.rand(40)) { letters.sample(random: dice) }.join
      REXML::Document.new("<x>#{html(text).gsub(/<(br|hr|img[^>]*)>/, '<\1/>').gsub(/<input type="checkbox" disabled( checked)?>/, '')}</x>")
    rescue REXML::ParseException => e
      flunk "#{text.inspect}: #{e.message.lines.first}"
    end
    start = Process.clock_gettime(Process::CLOCK_MONOTONIC)
    ['*' * 3000, '[' * 3000, '_a' * 2000, '`' * 3000, '> ' * 300, "#{'- ' * 200}a", '![' * 1500].each { |text| html(text) }
    assert_operator Process.clock_gettime(Process::CLOCK_MONOTONIC) - start, :<, 10
  end
end

class SiteTest < Minitest::Test
  def setup
    @work = Dir.mktmpdir
    @root = File.join(@work, 'site')
    @out = File.join(@work, 'public')
    assert_equal 0, command('new', @root)
  end

  def teardown = FileUtils.rm_rf(@work)

  def command(*args)
    @said = StringIO.new
    Slopssg::Command.run(args, out: @said, err: @said)
  end

  def put(name, text)
    FileUtils.mkdir_p(File.dirname(File.join(@root, name)))
    File.write(File.join(@root, name), text)
  end

  def read(name) = File.read(File.join(@out, name), encoding: 'UTF-8')
  def build = command('build', @root, '-o', @out)

  def refuse(words)
    assert_equal 1, build
    assert_includes @said.string, words
  end

  def test_every_link_leads_somewhere
    assert_equal 0, build, @said.string
    checked = 0
    Dir.glob('**/*.html', base: @out).each do |file|
      read(file).scan(/(?:href|src)="([^"]+)"/).flatten.reject { |to| to.start_with?('http') }.each do |to|
        to, place = to.split('#', 2)
        next assert_includes(read(file), %( id="#{place}")) if to.empty?

        full = File.expand_path(to, File.join(@out, File.dirname(file)))
        full = File.join(full, 'index.html') if to.end_with?('/')
        assert File.file?(full), "#{file} の #{to} が切れている"
        checked += 1
      end
    end
    assert_operator checked, :>, 20
  end

  def test_feed_and_order
    build
    feed = REXML::Document.new(read('feed.xml'))
    assert_equal %w[続きませんでした はじめました], REXML::XPath.match(feed, '//xmlns:entry/xmlns:title').map(&:text)
    assert_includes read('index.html'), '毎日書くつもりです'
    REXML::Document.new(read('sitemap.xml'))
  end

  def test_values_are_escaped
    put 'posts/x.md', "---\ntitle: <b>&\ndate: 2687-01-01\ntags: [a/../b]\n---\n本文"
    assert_equal 0, build, @said.string
    assert_includes read('posts/x/index.html'), '<h1>&lt;b&gt;&amp;</h1>'
    assert File.file?(File.join(@out, 'tags/a----b/index.html'))
  end

  def test_drafts_and_mistakes
    put 'posts/x.md', "---\ndraft: true\ndate: 2687-01-01\n---\n# 下書き"
    build
    refute File.exist?(File.join(@out, 'posts/x'))
    assert_equal 0, command('build', @root, '-o', @out, '--drafts')
    assert_includes read('posts/x/index.html'), '下書き'
    before = read('index.html')
    put 'posts/x.md', "---\ntitle: a\n---\n"
    refuse 'posts/x.md: 記事には date が要ります'
    put 'posts/x.md', "---\n- a\n---\n"
    refuse '「名前: 値」の形'
    put 'posts/x.md', "---\ndate: 2687-13-01\n---\n"
    refuse '日付として読めません'
    put 'posts/x.md', "---\ndate: 2687-01-01\nlayout: ない\n---\n"
    refuse 'layouts/ない.erb がありません'
    put 'posts/x.md', "---\ndate: 2687-01-01\n---\n"
    put 'posts/2687-01-01-x.md', ''
    refuse '同じ posts/x/ になります'
    FileUtils.rm_rf(File.join(@root, 'posts', 'x.md'))
    put 'layouts/post.erb', "a\n<%= nai %>"
    refuse 'post.erb の 2 行目'
    assert_equal before, read('index.html'), '失敗したら、前のものが残る'
  end

  def test_broken_links
    assert_equal 0, build
    refute_includes @said.string, 'ありません'
    put 'pages/x.md', "# 見出し\n[a](../about/) [b](#見出し) [c](/style.css) [d](#%E8%A6%8B%E5%87%BA%E3%81%97) [e](https://a.b/) [f](../nai/) [g](../about/#nai) [h](nai.png?x)"
    assert_equal 0, build
    assert_equal ['pages/x.md: ../nai/ がありません', 'pages/x.md: ../about/#nai という場所が、ページの中にありません', 'pages/x.md: nai.png?x がありません'], @said.string.lines(chomp: true).drop(1)
    before = read('x/index.html')
    put 'pages/x.md', "変えた [f](../nai/)"
    assert_equal 1, command('build', @root, '-o', @out, '--strict')
    assert_equal before, read('x/index.html')
  end

  def test_post_search_and_grass
    assert_equal 0, command('post', @root, '今日も "書いた" / たぶん'), @said.string
    assert_equal 1, command('post', @root, '今日も "書いた" / たぶん')
    assert_equal 0, command('post', @root, '..')
    assert_equal 0, build, @said.string
    year = Date.today.year + 660
    assert_includes read('index.html'), '今日も &quot;書いた&quot; / たぶん'
    assert_match(/class="g2"><title>#{year}-\d\d-\d\d: 2 本/, read('index.html'))
    REXML::Document.new(read('index.html')[%r{<svg.*?</svg>}m])
    pages = JSON.parse(read('search.js')[/\[.*\]/m])
    assert_equal 5, pages.size
    assert_includes pages.find { |page| page['title'] == 'はじめました' }['text'], '次のものを、毎日書きます'
    FileUtils.rm(File.join(@root, 'layouts/search.erb'))
    put 'layouts/default.erb', '<%== content %>'
    build
    refute File.exist?(File.join(@out, 'search.js')), '前からあるホームページには、勝手に足さない'
  end

  def test_contents
    put 'posts/x.md', "---\ndate: 2687-01-01\n---\n# 題\n## 一\n### <二>\n## 三"
    build
    assert_includes read('posts/x/index.html'), '<li class="h2"><a href="#一">一</a></li><li class="h3"><a href="#二">&lt;二&gt;</a></li>'
    refute_includes read('posts/hajimemashite/index.html'), 'class="contents"'
  end

  def test_neighbors
    put 'layouts/post.erb', '@<%= older&.title %>|<%= newer&.title %>@'
    FileUtils.rm_rf(Dir[File.join(@root, 'posts', '*')])
    { 'a' => '2026-01-01', 'b' => '2026-01-02', 'c' => '2026-01-03' }.each { |name, date| put "posts/#{name}.md", "---\ntitle: #{name}\ndate: #{date}\n---\n" }
    build
    assert_equal ['@|b@', '@a|c@', '@b|@'], %w[a b c].map { |name| read("posts/#{name}/index.html")[/@.*@/] }
  end

  def test_never_deletes_what_it_did_not_make
    FileUtils.mkdir_p(@out)
    File.write(File.join(@out, '大事.txt'), 'x')
    refuse '消しません'
    assert File.exist?(File.join(@out, '大事.txt'))
    @out = @root
    refuse '作れません'
    @out = @work
    refuse '作れません'
  end

  def test_server_rebuilds_and_reloads
    server = Slopssg::Server.new(Slopssg::Site.new(@root), @out, port: 0, out: StringIO.new)
    running = Thread.new { server.start }
    sleep 0.05 until File.exist?(File.join(@out, 'index.html'))
    get = ->(path) { Net::HTTP.start('127.0.0.1', server.port, nil) { |http| http.get(path) } }
    assert_includes get.call('/').body.force_encoding('UTF-8'), 'EventSource'
    assert_equal 'text/css; charset=utf-8', get.call('/style.css')['content-type']
    assert_equal '404', get.call('/../site/site.yml').code
    assert_equal '404', get.call('/%2e%2e/site/site.yml').code
    events = TCPSocket.new('127.0.0.1', server.port)
    events.write "GET /__slopssg HTTP/1.1\r\n\r\n"
    put 'pages/new.md', '# 増えた'
    Timeout.timeout(10) { nil until events.gets.to_s.start_with?('data:') }
    assert_includes get.call('/new/').body.force_encoding('UTF-8'), '増えた'
    put 'pages/new.md', "---\n- a\n---\n"
    Timeout.timeout(10) { nil until events.gets.to_s.start_with?('data:') }
    assert_equal '500', get.call('/new/').code
  ensure
    server&.stop
    running&.join(2)
  end
end
