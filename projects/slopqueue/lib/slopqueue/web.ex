defmodule Slopqueue.Web do
  @moduledoc """
  HTTP で仕事を預かる。つながりごとに 1 つのプロセスを作る。

      POST   /jobs            {"name": "メモ", "args": {...}, "in": ミリ秒, "max": 回数}
      GET    /                ブラウザーで見る画面
      GET    /jobs            いまある仕事
      GET    /recent          最近やったこと
      GET    /counts          数だけ
      POST   /jobs/:id/retry  あきらめた仕事を、もう一度
      DELETE /jobs/:id        やめる
      POST   /pause /resume   休む、また始める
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

    {type, text} =
      case answer do
        {:html, page} -> {"text/html", IO.iodata_to_binary(page)}
        _ -> {"application/json", IO.iodata_to_binary(Json.encode(answer))}
      end

    :gen_tcp.send(client, [
      "HTTP/1.1 #{status} #{if status < 400, do: "OK", else: "NG"}\r\n",
      "Content-Type: #{type}; charset=utf-8\r\nX-Content-Type-Options: nosniff\r\n",
      "Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'\r\nContent-Length: #{byte_size(text)}\r\nConnection: close\r\n\r\n",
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
         {:ok, options} <- options(job) do
      case Queue.add(queue, name, Map.get(job, "args", %{}), options) do
        {:ok, id} -> {201, %{id: id}}
        {:same, id} -> {200, %{id: id, same: true}}
        {:error, :missing} -> {400, %{error: "after に、まだ預かっていない番号があります"}}
      end
    else
      {:error, key} -> {400, %{error: "#{key} が正しくありません"}}
      _ -> {400, %{error: "name（文字）を確かめてください"}}
    end
  end

  defp route("GET", [], _, _, queue),
    do: {200, {:html, page(Queue.jobs(queue), Queue.counts(queue), Queue.recent(queue))}}

  defp route("GET", ["recent"], _, _, queue), do: {200, Queue.recent(queue)}

  defp route("POST", [word], _, _, queue) when word in ["pause", "resume"] do
    :ok = Queue.pause(queue, word == "pause")
    {200, Queue.counts(queue)}
  end

  defp route("GET", ["jobs"], _, _, queue), do: {200, Enum.map(Queue.jobs(queue), &Map.from_struct/1)}
  defp route("GET", ["counts"], _, _, queue), do: {200, Queue.counts(queue)}
  defp route("POST", ["jobs", id, "retry"], _, _, queue), do: change(id, &Queue.retry(queue, &1))
  defp route("DELETE", ["jobs", id], _, _, queue), do: change(id, &Queue.cancel(queue, &1))
  defp route(_, _, _, _, _), do: {404, %{error: "ありません"}}

  # 決まりに合わないものがあれば、その名前を返す
  defp options(job) do
    checks = [
      in: &((is_integer(&1) and &1 in 0..31_536_000_000) or &1 in ["あとで", "明日", "来週", "いつか"]),
      max: &(is_integer(&1) and &1 in 1..100),
      every: &(is_integer(&1) and &1 in 100..31_536_000_000),
      cron:
        &(is_binary(&1) and byte_size(&1) <= 200 and Queue.time(&1) != nil and job["every"] == nil and job["in"] == nil),
      priority: &(is_integer(&1) and &1 in -9..9),
      key: &(is_binary(&1) and &1 != "" and byte_size(&1) <= 200),
      after: &(is_list(&1) and length(&1) <= 100 and Enum.all?(&1, fn id -> is_integer(id) and id > 0 end))
    ]

    given = for {key, check} <- checks, value = job[to_string(key)], do: {key, value, check.(value)}

    case Enum.find(given, fn {_, _, good} -> not good end) do
      nil -> {:ok, for({key, value, _} <- given, do: {key, if(key == :in, do: later(value), else: value)})}
      {key, _, _} -> {:error, key}
    end
  end

  # 人は「あとで」を、ミリ秒では言わない
  defp later("あとで"), do: 3_600_000 + :rand.uniform(7_200_000)
  defp later("明日"), do: max(Queue.time("0 9 * * *") - System.system_time(:millisecond), 0)
  defp later("来週"), do: max(Queue.time("0 9 * * 1") - System.system_time(:millisecond), 0)
  defp later("いつか"), do: 86_400_000 + :rand.uniform(30_000_000_000)
  defp later(value), do: value

  defp change(id, work) do
    with {id, ""} <- Integer.parse(id), :ok <- work.(id) do
      {200, %{id: id}}
    else
      {:error, :running} -> {409, %{error: "いま、やっている最中です"}}
      {:error, :alive} -> {409, %{error: "まだ、あきらめていません"}}
      _ -> {404, %{error: "その仕事はありません"}}
    end
  end

  # ---- 画面。見るだけ。2 秒ごとに読み直す ----

  @style """
  :root { color-scheme: light dark; --ink: light-dark(#1d2b24, #e3ebe5); --paper: light-dark(#fbfcf8, #141a17); --line: light-dark(#b9c6bc, #3c4a42); --go: light-dark(#0b5c8a, #7cc4ee); --bad: light-dark(#b3261e, #ff9d94); }
  * { box-sizing: border-box; }
  body { margin: auto; max-width: 60rem; padding: 1rem 1.2rem 4rem; color: var(--ink); background: var(--paper); font: 1rem/1.7 "Hiragino Sans", "Noto Sans JP", sans-serif; overflow-wrap: anywhere; }
  h1 { border-bottom: 4px double var(--line); margin: 0 0 1rem; font-size: 1.4rem; }
  h2 { font-size: 1.1rem; margin: 1.8rem 0 .5rem; }
  dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(8rem, 1fr)); gap: .6rem; margin: 0; }
  dl div { border: 1px solid var(--line); padding: .4rem .8rem; }
  dt { font-size: .85rem; }
  dd { margin: 0; font-size: 1.8rem; line-height: 1.2; font-variant-numeric: tabular-nums; }
  ul { list-style: none; margin: 0; padding: 0; }
  li { display: grid; grid-template-columns: 3.5rem 1fr auto; gap: 0 .8rem; border-top: 1px solid var(--line); padding: .35rem 0; }
  li small { grid-column: 2 / -1; }
  .dead b, .dead small { color: var(--bad); }
  .running { border-left: 6px solid var(--go); padding-left: .6rem; }
  .rest { border: 2px dashed var(--bad); padding: .4rem .8rem; }
  """

  defp page(jobs, counts, recent) do
    now = System.system_time(:millisecond)
    groups = Enum.group_by(jobs, & &1.state)

    rows = fn state, side ->
      groups
      |> Map.get(state, [])
      |> Enum.sort_by(&{&1.at, &1.id})
      |> Enum.take(50)
      |> Enum.map(&row(state, &1.id, &1.name, side.(&1), note(&1)))
    end

    parts = [
      {"やっている最中", rows.(:running, fn _ -> "" end)},
      {"あとでやる", rows.(:waiting, &"あと #{span(&1.at - now)}")},
      {"ほかの仕事を待っている", rows.(:blocked, &"#{Enum.map_join(&1.after, "、", fn id -> "#{id} 番" end)}のあと")},
      {"あきらめた", rows.(:dead, &"#{&1.tries} 回やった")},
      {"最近やった",
       for(
         r <- Enum.take(recent, 20),
         do: row(if(r.error, do: :dead, else: :done), r.id, r.name, "#{r.took} ミリ秒", r.error)
       )}
    ]

    [
      "<!doctype html><html lang=\"ja\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">",
      "<meta http-equiv=\"refresh\" content=\"2\"><title>slopqueue</title><style>#{@style}</style></head><body><h1>slopqueue</h1>",
      if(counts[:paused], do: "<p class=\"rest\">休憩中です。仕事は、たまっています。</p>", else: ""),
      "<dl>",
      for(
        {name, key} <- [{"あとでやる", :waiting}, {"最中", :running}, {"あきらめた", :dead}, {"やった", :done}],
        do: "<div><dt>#{name}</dt><dd>#{counts[key]}</dd></div>"
      ),
      "</dl>",
      for({title, [_ | _] = rows} <- parts, do: ["<h2>#{title}</h2><ul>", rows, "</ul>"]),
      "</body></html>"
    ]
  end

  defp row(state, id, name, side, note) do
    [
      "<li class=\"#{state}\"><span>#{id}</span><b>",
      escape(name),
      "</b><span>#{side}</span>",
      if(note, do: ["<small>", escape(note), "</small>"], else: ""),
      "</li>"
    ]
  end

  defp note(job) do
    repeat = if job.cron, do: "くり返し #{job.cron}", else: job.every && "#{span(job.every)}ごと"
    failed = if job.error && job.state != :dead, do: "#{job.tries} 回だめだった: #{job.error}", else: job.error
    first = if job.priority != 0, do: "優先 #{job.priority}"
    [first, repeat, failed] |> Enum.filter(& &1) |> Enum.join("　") |> then(&if(&1 == "", do: nil, else: &1))
  end

  defp span(ms) do
    cond do
      ms < 1000 -> "少し"
      ms < 60_000 -> "#{div(ms, 1000)} 秒"
      ms < 3_600_000 -> "#{div(ms, 60_000)} 分"
      ms < 86_400_000 -> "#{div(ms, 3_600_000)} 時間"
      true -> "#{div(ms, 86_400_000)} 日"
    end
  end

  defp escape(text),
    do: text |> String.replace("&", "&amp;") |> String.replace("<", "&lt;") |> String.replace(">", "&gt;")
end
