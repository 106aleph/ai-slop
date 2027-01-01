# frozen_string_literal: true

require 'socket'
require 'uri'

module Slopssg
  # 手元で見るためのサーバー。ファイルを直すと、開いているページが自分で読み直す。
  class Server
    TYPES = { '.html' => 'text/html; charset=utf-8', '.css' => 'text/css; charset=utf-8', '.js' => 'text/javascript; charset=utf-8', '.xml' => 'application/xml; charset=utf-8', '.svg' => 'image/svg+xml', '.png' => 'image/png', '.jpg' => 'image/jpeg', '.webp' => 'image/webp', '.ico' => 'image/x-icon', '.txt' => 'text/plain; charset=utf-8' }.freeze
    RELOAD = "<script>new EventSource('/__slopssg').onmessage = () => location.reload();</script>"

    attr_reader :port

    def initialize(site, target, port:, out: $stdout)
      @site = site
      @target = target
      @out = out
      @socket = TCPServer.new('127.0.0.1', port)
      @port = @socket.addr[1]
      @version = 0
      @trouble = nil
    end

    def start
      rebuild
      Thread.new { watch }
      loop { Thread.new(@socket.accept) { |client| answer(client) } }
    rescue IOError
      # stop で閉じた
    end

    def stop = @socket.close

    private

    def rebuild
      count = @site.build(@target)
      @trouble = nil
      @out.puts "#{count} ページ作りました"
      @out.puts @site.broken
    rescue Error => e
      @trouble = e.message
      @out.puts e.message
    ensure
      @version += 1
    end

    def stamp = Dir.glob('{site.yml,posts/**/*,pages/**/*,layouts/**/*,static/**/*}', base: @site.root).map { |name| [name, File.stat(File.join(@site.root, name)).mtime] rescue nil }

    def watch
      before = stamp
      loop do
        sleep 0.3
        now = stamp
        next if now == before

        before = now
        rebuild
      end
    end

    def answer(client)
      request = client.gets.to_s
      nil until client.gets.to_s.strip.empty?
      verb, path = request.split
      return reply(client, 405, 'text/plain; charset=utf-8', 'GET だけです') unless %w[GET HEAD].include?(verb)
      return stream(client) if path == '/__slopssg'
      return reply(client, 500, TYPES['.html'], "<!DOCTYPE html><meta charset=\"utf-8\"><title>作れませんでした</title><h1>作れませんでした</h1><p>#{CGI.escapeHTML(@trouble)}</p>#{RELOAD}") if @trouble

      file(client, URI.decode_www_form_component(path.split('?').first.gsub('+', '%2B')))
    rescue SystemCallError, IOError, ArgumentError
      # 途中で閉じられただけ
    ensure
      client.close
    end

    def file(client, path)
      full = File.expand_path(File.join(@target, path.delete("\0")))
      full = File.join(full, 'index.html') if File.directory?(full) && path.end_with?('/')
      # 外のファイルは見せない
      return reply(client, 404, TYPES['.html'], "<!DOCTYPE html><meta charset=\"utf-8\"><title>ありません</title><h1>ありません</h1>#{RELOAD}") unless full.start_with?("#{File.expand_path(@target)}/") && File.file?(full)

      body = File.binread(full)
      type = TYPES.fetch(File.extname(full).downcase, 'application/octet-stream')
      body = body.sub('</body>', "#{RELOAD}</body>") if type == TYPES['.html']
      reply(client, 200, type, body)
    end

    def reply(client, status, type, body)
      client.write "HTTP/1.1 #{status} #{status == 200 ? 'OK' : 'NG'}\r\nContent-Type: #{type}\r\nContent-Length: #{body.bytesize}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n"
      client.write body
    end

    def stream(client)
      client.write "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-store\r\n\r\n: つながりました\n\n"
      seen = @version
      loop do
        sleep 0.2
        client.write ": \n\n" if (Time.now.to_f * 5).to_i.modulo(50).zero?
        next if seen == @version

        seen = @version
        client.write "data: 変わりました\n\n"
      end
    end
  end
end
