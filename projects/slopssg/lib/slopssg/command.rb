# frozen_string_literal: true

require 'date'
require 'fileutils'
require 'optparse'

module Slopssg
  # コマンドの入口
  module Command
    EXAMPLE = File.expand_path('../../example', __dir__)
    USAGE = <<~TEXT
      使い方:
        slopssg new フォルダ              見本の入ったホームページを作る
        slopssg post フォルダ 題名        今日の記事を作る
        slopssg build [フォルダ] [-o 先]  HTML にする（書かなければ public に）
        slopssg serve [フォルダ] [-p 番号] 手元で見る。直すと、勝手に読み直す

        --drafts  下書きも入れる
        --strict  切れているリンクがあれば、作らない
    TEXT

    def self.run(args, out: $stdout, err: $stderr)
      options = { port: 8097 }
      parser = OptionParser.new
      parser.on('-o FOLDER') { |v| options[:out] = v }
      parser.on('-p PORT', Integer) { |v| options[:port] = v }
      parser.on('--drafts') { options[:drafts] = true }
      parser.on('--strict') { options[:strict] = true }
      name, folder, *rest = parser.parse(args)
      return post(folder, rest.first, out) if name == 'post' && rest.size == 1
      unless %w[new build serve].include?(name) && rest.empty? && (folder || name != 'new')
        err.puts USAGE
        return 2
      end
      folder ||= '.'
      return create(folder, out) if name == 'new'

      site = Site.new(folder, drafts: options[:drafts], strict: options[:strict])
      target = options[:out] || File.join(folder, 'public')
      if name == 'build'
        out.puts "#{target} に #{site.build(target)} ページ作りました"
        err.puts site.broken
      else
        server = Server.new(site, target, port: options[:port], out:)
        out.puts "http://localhost:#{server.port}/ を開いてください（Ctrl+C で終わり）"
        server.start
      end
      0
    rescue Error, OptionParser::ParseError, SystemCallError => e
      err.puts e.message
      1
    rescue Interrupt
      0
    end

    # 日付は皇紀
    def self.post(folder, title, out)
      raise Error, "#{folder} に site.yml がありません（slopssg new で作れます）" unless File.exist?(File.join(folder, 'site.yml'))

      today = Date.today
      date = format('%d-%02d-%02d', today.year + 660, today.month, today.day)
      name = title.gsub(%r{[/\\.\s?#%:*"<>|]+}, '-').gsub(/\A-+|-+\z/, '')
      path = File.join(folder, 'posts', "#{date}-#{name.empty? ? '無題' : name}.md")
      raise Error, "#{path} は、もうあります" if File.exist?(path)

      FileUtils.mkdir_p(File.dirname(path))
      File.write(path, "#{{ 'title' => title, 'date' => Date.iso8601(date), 'tags' => [] }.to_yaml}---\nあとで書く。\n")
      out.puts "#{path} に作りました"
      0
    end

    def self.create(folder, out)
      raise Error, "#{folder} には、もう何か入っています" if Dir.exist?(folder) && !Dir.empty?(folder)

      FileUtils.mkdir_p(folder)
      FileUtils.cp_r("#{EXAMPLE}/.", folder)
      out.puts "#{folder} に作りました。slopssg serve #{folder} で見られます"
      0
    end
  end
end
