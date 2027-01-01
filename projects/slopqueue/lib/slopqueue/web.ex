defmodule Slopqueue.Web do
  @moduledoc """
  HTTP で仕事を預かる。つながりごとに 1 つのプロセスを作る。

      POST   /jobs            {"name": "メモ", "args": {...}, "in": ミリ秒, "max": 回数}
      GET    /jobs            いまある仕事
      GET    /counts          数だけ
      POST   /jobs/:id/retry  あきらめた仕事を、もう一度
      DELETE /jobs/:id        やめる
  """
  alias Slopqueue.{Json, Queue}

  @max_body 100_000

  def child_spec(options), do: %{id: __MODULE__, start: {__MODULE__, :start_link, [options]}}

  def start_link(options) do
    tcp = [
      :binary,
      packet: :http_bin,
      active: false,
      reuseaddr: true,
      ip: {127, 0, 0, 1},
      backlog: 256,
      send_timeout: 5000
    ]

    with {:ok, socket} <- :gen_tcp.listen(options[:port], tcp) do
      pid = spawn_link(fn -> receive(do: (:go -> accept(socket, options[:queue] || Queue))) end)
      :ok = :gen_tcp.controlling_process(socket, pid)
      send(pid, :go)
      {:ok, pid}
    end
  end

  defp accept(socket, queue) do
    case :gen_tcp.accept(socket) do
      {:ok, client} ->
        pid = spawn(fn -> receive(do: (:go -> serve(client, queue))) end)
        # 渡している間に向こうが切っても、受付は止めない
        :gen_tcp.controlling_process(client, pid)
        send(pid, :go)

      {:error, _} ->
        Process.sleep(50)
    end

    accept(socket, queue)
  end

  defp serve(client, queue) do
    {status, answer} =
      with {:ok, {:http_request, method, {:abs_path, path}, _}} <- :gen_tcp.recv(client, 0, 5000),
           {:ok, headers} <- headers(client, %{}, 0),
           {:ok, body} <- body(client, headers) do
        route(
          to_string(method),
          path |> String.split("?") |> hd() |> String.split("/", trim: true),
          body,
          headers,
          queue
        )
      else
        {:error, :large} -> {413, %{error: "大きすぎます"}}
        _ -> {400, %{error: "読めませんでした"}}
      end

    text = IO.iodata_to_binary(Json.encode(answer))

    :gen_tcp.send(client, [
      "HTTP/1.1 #{status} #{if status < 400, do: "OK", else: "NG"}\r\n",
      "Content-Type: application/json; charset=utf-8\r\nContent-Length: #{byte_size(text)}\r\nConnection: close\r\n\r\n",
      text
    ])

    :gen_tcp.close(client)
  end

  defp headers(_, _, 100), do: {:error, :large}

  defp headers(client, found, count) do
    case :gen_tcp.recv(client, 0, 5000) do
      {:ok, {:http_header, _, name, _, value}} ->
        headers(client, Map.put(found, name |> to_string() |> String.downcase(), value), count + 1)

      {:ok, :http_eoh} ->
        {:ok, found}

      _ ->
        {:error, :bad}
    end
  end

  defp body(client, headers) do
    :inet.setopts(client, packet: :raw)

    case Integer.parse(Map.get(headers, "content-length", "0")) do
      {0, ""} -> {:ok, ""}
      {size, ""} when size in 1..@max_body -> :gen_tcp.recv(client, size, 5000)
      {size, ""} when size > @max_body -> {:error, :large}
      _ -> {:error, :bad}
    end
  end

  # ブラウザーで開いたよそのページから、勝手に仕事を入れられないようにする
  defp route(method, _, _, %{"origin" => _}, _) when method != "GET", do: {403, %{error: "ブラウザーからは受け取りません"}}

  defp route("POST", ["jobs"], body, _, queue) do
    with {:ok, %{"name" => name} = job} when is_binary(name) and name != "" <- Json.decode(body),
         wait when is_integer(wait) and wait in 0..31_536_000_000 <- Map.get(job, "in", 0),
         max when is_integer(max) and max in 1..100 <- Map.get(job, "max", 5),
         every when every == nil or (is_integer(every) and every in 100..31_536_000_000) <- Map.get(job, "every") do
      {:ok, id} = Queue.add(queue, name, Map.get(job, "args", %{}), in: wait, max: max, every: every)
      {201, %{id: id}}
    else
      _ -> {400, %{error: "name（文字）、in（0 以上のミリ秒）、max（1 から 100）、every（100 以上のミリ秒）を確かめてください"}}
    end
  end

  defp route("GET", ["jobs"], _, _, queue), do: {200, Enum.map(Queue.jobs(queue), &Map.from_struct/1)}
  defp route("GET", ["counts"], _, _, queue), do: {200, Queue.counts(queue)}
  defp route("POST", ["jobs", id, "retry"], _, _, queue), do: change(id, &Queue.retry(queue, &1))
  defp route("DELETE", ["jobs", id], _, _, queue), do: change(id, &Queue.cancel(queue, &1))
  defp route(_, _, _, _, _), do: {404, %{error: "ありません"}}

  defp change(id, work) do
    with {id, ""} <- Integer.parse(id), :ok <- work.(id) do
      {200, %{id: id}}
    else
      {:error, :running} -> {409, %{error: "いま、やっている最中です"}}
      {:error, :alive} -> {409, %{error: "まだ、あきらめていません"}}
      _ -> {404, %{error: "その仕事はありません"}}
    end
  end
end
