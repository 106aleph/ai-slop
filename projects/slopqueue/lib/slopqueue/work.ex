defmodule Slopqueue.Work do
  @moduledoc "できる仕事の一覧。ふやすときは、ここに足す。`{:error, 理由}` を返すか、例外を出すと、あとでもう一度やる。"

  @doc "名前に合った仕事をする。"
  def run(name, args)

  # 言われたことを、ファイルに書き足す。
  def run("メモ", %{"text" => text}) do
    path = Application.get_env(:slopqueue, :memo, "data/memo.txt")
    File.mkdir_p!(Path.dirname(path))
    File.write!(path, text <> "\n", [:append])
  end

  # 決めた時間だけ、何もしない。
  def run("待つ", %{"ms" => ms}) when is_integer(ms) and ms >= 0, do: Process.sleep(ms)

  # 決めた割合で失敗する。やり直しを見るためのもの。
  def run("たぶんできる", args) do
    if :rand.uniform() < Map.get(args, "chance", 0.5), do: :ok, else: {:error, "たぶん、できませんでした"}
  end

  def run(name, _), do: {:error, "「#{name}」のやり方を知らないか、渡したものが足りません"}
end
