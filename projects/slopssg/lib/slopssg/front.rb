# frozen_string_literal: true

require 'yaml'
require 'date'

module Slopssg
  # 1 つのファイルの、頭の情報（--- で囲んだ YAML）と本文
  module Front
    def self.split(text, name)
      found = text.match(/\A---[ \t]*\r?\n(.*?)^---[ \t]*\r?\n/m)
      return [{}, text] unless found

      data = YAML.safe_load(found[1], permitted_classes: [Date, Time])
      raise Error, "#{name}: 頭の情報は「名前: 値」の形で書いてください" unless data.nil? || data.is_a?(Hash)

      [data || {}, found.post_match]
    rescue Psych::Exception => e
      raise Error, "#{name}: 頭の情報が読めません（#{e.message}）"
    end
  end
end
