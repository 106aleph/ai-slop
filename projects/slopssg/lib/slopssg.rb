# frozen_string_literal: true

require_relative 'slopssg/markdown'
require_relative 'slopssg/front'
require_relative 'slopssg/template'
require_relative 'slopssg/site'
require_relative 'slopssg/server'
require_relative 'slopssg/command'

# Markdown のフォルダを、ホームページにする。
module Slopssg
  # そのまま人に見せられる間違い
  class Error < StandardError; end
end
