# frozen_string_literal: true

require 'cgi'
require 'erb'

module Slopssg
  # ERB のひな型。<%= %> は HTML として安全な形に直して出し、<%== %> はそのまま出す。
  class Template
    def initialize(path)
      @path = path
      source = File.read(path, encoding: 'UTF-8').gsub(/<%=(=?)(.*?)(-?)%>/m) do
        found = Regexp.last_match
        found[1].empty? ? "<%= safe((#{found[2]})) #{found[3]}%>" : "<%= (#{found[2]}) #{found[3]}%>"
      end
      @erb = ERB.new(source, trim_mode: '-')
      @erb.filename = path
    end

    def render(values)
      @erb.result(View.new(values).scope)
    rescue NameError, ArgumentError, TypeError, SyntaxError => e
      line = e.backtrace&.find { |l| l.start_with?(@path) }.to_s[/:(\d+)/, 1]
      raise Error, "#{@path}#{" の #{line} 行目" if line}: #{e.message.lines.first.to_s.chomp}"
    end

    # ひな型の中から使えるもの
    class View
      def initialize(values)
        values.each { |name, value| define_singleton_method(name) { value } }
      end

      def safe(text) = CGI.escapeHTML(text.to_s)
      def scope = binding
    end
  end
end
