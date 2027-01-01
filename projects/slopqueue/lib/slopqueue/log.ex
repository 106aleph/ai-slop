defmodule Slopqueue.Log do
  @moduledoc """
  起きたことを、順にファイルの後ろへ書き足す。

  1 件は「長さ 4 バイト、CRC 4 バイト、中身」。
  書いている途中で電源が落ちると、最後の 1 件が半分だけ残る。開くときに、そこから後ろを切り捨てる。
  """

  defstruct [:path, :file]

  @doc "開いて、いままでの出来事を順に返す。壊れた終わりは切り捨てる。"
  def open(path) do
    File.mkdir_p!(Path.dirname(path))
    data = if File.exists?(path), do: File.read!(path), else: ""
    {events, good} = read(data, [], 0)

    if good < byte_size(data) do
      # 後ろに書き足したものまで読めなくならないように、壊れた所で切る
      {:ok, file} = :file.open(path, [:read, :write, :raw, :binary])
      {:ok, _} = :file.position(file, good)
      :ok = :file.truncate(file)
      :ok = :file.close(file)
    end

    {%__MODULE__{path: path, file: append(path)}, events, byte_size(data) - good}
  end

  defp append(path) do
    {:ok, file} = :file.open(path, [:append, :raw, :binary])
    file
  end

  defp read(<<size::32, crc::32, body::binary-size(size), rest::binary>>, events, at) do
    if :erlang.crc32(body) == crc,
      do: read(rest, [:erlang.binary_to_term(body) | events], at + 8 + size),
      else: {Enum.reverse(events), at}
  end

  defp read(_, events, at), do: {Enum.reverse(events), at}

  @doc "書いて、ディスクに届くまで待つ。ここから戻ったら、電源が落ちても残る。"
  def write(log, events) do
    :ok = :file.write(log.file, Enum.map(events, &pack/1))
    :ok = :file.datasync(log.file)
  end

  @doc "いま要るものだけに書き直す。新しいファイルを作ってから、名前を入れかえる。"
  def rewrite(log, events) do
    fresh = log.path <> ".new"
    {:ok, file} = :file.open(fresh, [:write, :raw, :binary])
    :ok = :file.write(file, Enum.map(events, &pack/1))
    :ok = :file.sync(file)
    :ok = :file.close(file)
    :ok = :file.close(log.file)
    :ok = :file.rename(fresh, log.path)
    %{log | file: append(log.path)}
  end

  def close(log), do: :file.close(log.file)

  defp pack(event) do
    body = :erlang.term_to_binary(event)
    [<<byte_size(body)::32, :erlang.crc32(body)::32>>, body]
  end
end
