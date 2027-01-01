# frozen_string_literal: true

require 'cgi'
require 'fileutils'
require 'json'
require 'time'
require 'tmpdir'
require 'yaml'

module Slopssg
  # 1 つのページ
  Page = Struct.new(:source, :address, :title, :date, :tags, :layout, :html, :headings, :summary, :post, keyword_init: true) do
    alias_method :post?, :post
  end

  # フォルダ 1 つ分のホームページ
  class Site
    # 切れているリンク。作り終えたあとで見る
    attr_reader :root, :settings, :pages, :broken

    DEFAULTS = { 'title' => '名前のないホームページ', 'url' => '', 'language' => 'ja', 'description' => '' }.freeze

    def initialize(root, drafts: false, strict: false)
      @strict = strict
      @root = File.expand_path(root)
      @drafts = drafts
    end

    # 全部作り直す。途中で失敗したら、前に作ったものをそのまま残す
    def build(target)
      target = File.expand_path(target)
      raise Error, "#{target} には作れません（元のファイルを消してしまいます）" if @root == target || @root.start_with?("#{target}/")
      raise Error, "#{target} は slopssg が作ったフォルダではないので、消しません" if File.exist?(target) && !File.exist?(mark(target)) && !Dir.empty?(target)

      load
      Dir.mktmpdir('.slopssg', FileUtils.mkdir_p(File.dirname(target)).first) do |work|
        fresh = File.join(work, 'site')
        FileUtils.mkdir_p(fresh)
        write_all(fresh)
        @broken = find_broken(fresh)
        raise Error, [*@broken, 'リンクが切れているので、作りませんでした'].join("\n") if @strict && !@broken.empty?

        FileUtils.touch(mark(fresh))
        FileUtils.chmod(0o755, fresh)
        FileUtils.mv(target, File.join(work, 'old')) if File.exist?(target)
        FileUtils.mv(fresh, target)
      end
      @pages.size
    end

    def posts = @pages.select(&:post?).sort_by { |page| [page.date, page.address] }.reverse

    def tags = posts.flat_map { |post| post.tags.map { |tag| [tag, post] } }.group_by(&:first).transform_values { |pairs| pairs.map(&:last) }.sort.to_h

    private

    def mark(folder) = File.join(folder, '.slopssg')

    def load
      path = File.join(@root, 'site.yml')
      raise Error, "#{@root} に site.yml がありません（slopssg new で作れます）" unless File.exist?(path)

      data, = Front.split("---\n#{File.read(path, encoding: 'UTF-8')}\n---\n", 'site.yml')
      @settings = DEFAULTS.merge(data)
      @templates = Dir[File.join(@root, 'layouts', '*.erb')].to_h { |file| [File.basename(file, '.erb'), Template.new(file)] }
      @pages = Dir.glob('{posts,pages}/**/*.md', base: @root).sort.filter_map { |source| read(source) }
      same = @pages.group_by(&:address).find { |_, pages| pages.size > 1 }
      raise Error, "#{same[1].map(&:source).join(' と ')} が、同じ #{same[0]} になります" if same
    end

    def read(source)
      data, body = Front.split(File.read(File.join(@root, source), encoding: 'UTF-8'), source)
      return if data['draft'] && !@drafts

      post = source.start_with?('posts/')
      name = source.sub(%r{\A(?:posts|pages)/}, '').delete_suffix('.md')
      date = data['date'] || name[/\A\d{4}-\d\d-\d\d/]
      date = Date.parse(date.to_s) if date
      raise Error, "#{source}: 記事には date が要ります" if post && !date

      markdown = Markdown.new
      html = markdown.render(body)
      title = data['title'] || markdown.headings.first&.text || name
      address = post ? "posts/#{name.sub(/\A\d{4}-\d\d-\d\d-/, '')}/" : (name == 'index' ? '' : "#{name}/")
      Page.new(source:, address:, title: title.to_s, date:, tags: Array(data['tags']).map(&:to_s), layout: data['layout'] || (post ? 'post' : 'page'), html:, headings: markdown.headings, summary: data['summary'] || summarize(html), post:)
    rescue Date::Error
      raise Error, "#{source}: #{date} は日付として読めません"
    end

    def summarize(html)
      text = Markdown.plain(html[%r{<p>(.*?)</p>}m, 1].to_s).tr("\n", ' ')
      text.size > 120 ? "#{text[0, 119]}…" : text
    end

    def write_all(target)
      statics = File.join(@root, 'static')
      FileUtils.cp_r("#{statics}/.", target) if Dir.exist?(statics)
      @pages.each { |page| put(target, "#{page.address}index.html", layout(page.layout, page, page.source)) }
      unless @pages.any? { |page| page.address.empty? }
        put(target, 'index.html', layout('index', generated('', @settings['title']), 'トップページ'))
      end
      tags.each do |tag, found|
        put(target, "tags/#{tag_path(tag)}/index.html", layout('tag', generated("tags/#{tag_path(tag)}/", tag), "タグ #{tag}", posts: found))
      end
      if @templates.key?('search')
        put(target, 'search/index.html', layout('search', generated('search/', '探す'), '探すページ'))
        put(target, 'search.js', "const PAGES = #{JSON.generate(@pages.map { |page| { title: page.title, address: page.address, text: Markdown.plain(page.html).split.join(' ') } })};\n")
      end
      put(target, 'feed.xml', feed)
      put(target, 'sitemap.xml', sitemap)
    end

    def generated(address, title) = Page.new(address:, title:, tags: [], html: '', headings: [], summary: @settings['description'].to_s, post: false)

    def tag_path(tag) = tag.gsub(%r{[/\\.\s]}, '-')

    # ページのひな型で包み、さらに default のひな型で包む
    def layout(name, page, source, posts: self.posts)
      up = '../' * page.address.count('/')
      # となりの記事。日付の順に、前と次
      place = page.post? ? self.posts.index { |post| post.equal?(page) } : nil
      older = place && self.posts[place + 1]
      newer = place&.positive? ? self.posts[place - 1] : nil
      values = { site: @settings, page:, posts:, older:, newer:, tags:, up:, contents: contents(page), grass: method(:grass), link: ->(address) { address.empty? && up.empty? ? './' : "#{up}#{address}" }, tag_link: ->(tag) { "#{up}tags/#{tag_path(tag)}/" } }
      inner = template(name, source).render(values.merge(content: page.html))
      name == 'default' || !@templates.key?('default') ? inner : @templates['default'].render(values.merge(content: inner))
    end

    # ページの中のリンクを全部たどる。行き先のページと、その中の場所があるか
    def find_broken(target)
      texts = Hash.new { |all, file| all[file] = File.read(file, encoding: 'UTF-8') }
      @pages.flat_map do |page|
        from = File.join(target, page.address)
        texts[File.join(from, 'index.html')].scan(/<[^>]*?\s(?:href|src)="([^"]*)"/).flatten.uniq.filter_map do |address|
          to, place = CGI.unescapeHTML(address).split('#', 2)
          next if to.to_s.match?(%r{\A(?:[a-z][a-z\d+.-]*:|//)}i)

          to = CGI.unescapeURIComponent(to.to_s.split('?').first.to_s)
          file = to.empty? ? File.join(from, 'index.html') : File.expand_path(to.start_with?('/') ? ".#{to}" : to, to.start_with?('/') ? target : from)
          file = File.join(file, 'index.html') if File.directory?(file)
          next "#{page.source}: #{CGI.unescapeHTML(address)} がありません" unless File.file?(file)
          next if place.to_s.empty? || !file.end_with?('.html')

          "#{page.source}: #{CGI.unescapeHTML(address)} という場所が、ページの中にありません" unless texts[file].include?(%( id="#{CGI.escapeHTML(CGI.unescapeURIComponent(place))}"))
        end
      end
    end

    # 見出しの一覧。3 つより少なければ、要らない
    def contents(page)
      found = page.headings.select { |heading| heading.level.between?(2, 3) }
      return '' if found.size < 3

      %(<nav class="contents" aria-label="目次"><ul>#{found.map { |h| %(<li class="h#{h.level}"><a href="##{CGI.escapeHTML(h.id)}">#{CGI.escapeHTML(h.text)}</a></li>) }.join}</ul></nav>)
    end

    # 書いた日に色が付く。横が週、縦が曜日。最後の記事までの半年
    def grass
      days = posts.group_by(&:date)
      return '' if days.empty?

      last = days.keys.max
      first = last - last.wday - (7 * 25)
      cells = (first..last).map do |day|
        count = days[day]&.size.to_i
        %(<rect x="#{(day - first).to_i / 7 * 12}" y="#{day.wday * 12}" width="10" height="10" class="g#{[count, 3].min}">#{"<title>#{day}: #{count} 本</title>" if count.positive?}</rect>)
      end
      %(<svg class="grass" viewBox="0 0 310 82" role="img" aria-label="この半年で書いた日は #{days.keys.count { |day| day >= first }} 日">#{cells.join}</svg>)
    end

    def template(name, source) = @templates[name] || raise(Error, "#{source}: layouts/#{name}.erb がありません")

    def put(target, path, text)
      full = File.join(target, path)
      raise Error, "#{path} が 2 つできます" if File.exist?(full)

      FileUtils.mkdir_p(File.dirname(full))
      File.write(full, text)
    end

    def absolute(address) = "#{@settings['url'].to_s.chomp('/')}/#{address}".gsub(/[^\x21-\x7e]/) { |c| c.bytes.map { |b| format('%%%02X', b) }.join }

    def xml(text) = CGI.escapeHTML(text.to_s).gsub(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/, '')

    def feed
      entries = posts.first(20).map do |post|
        <<~XML
          <entry>
            <title>#{xml(post.title)}</title>
            <link href="#{xml(absolute(post.address))}"/>
            <id>#{xml(absolute(post.address))}</id>
            <updated>#{post.date.to_time.utc.iso8601}</updated>
            <content type="html">#{xml(post.html)}</content>
          </entry>
        XML
      end
      <<~XML
        <?xml version="1.0" encoding="utf-8"?>
        <feed xmlns="http://www.w3.org/2005/Atom">
        <title>#{xml(@settings['title'])}</title>
        <link href="#{xml(absolute(''))}"/>
        <link rel="self" href="#{xml(absolute('feed.xml'))}"/>
        <id>#{xml(absolute(''))}</id>
        <updated>#{(posts.first&.date || Date.new(1970, 1, 1)).to_time.utc.iso8601}</updated>
        <author><name>#{xml(@settings['author'] || @settings['title'])}</name></author>
        #{entries.join}</feed>
      XML
    end

    def sitemap
      addresses = ['', *@pages.map(&:address), *tags.keys.map { |tag| "tags/#{tag_path(tag)}/" }].uniq
      <<~XML
        <?xml version="1.0" encoding="utf-8"?>
        <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
        #{addresses.map { |address| "<url><loc>#{xml(absolute(address))}</loc></url>" }.join("\n")}
        </urlset>
      XML
    end
  end
end
