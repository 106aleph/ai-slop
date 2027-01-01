defmodule Slopqueue.QueueTest do
  use ExUnit.Case, async: true
  alias Slopqueue.{Job, Json, Log, Queue}

  setup do
    path = Path.join(System.tmp_dir!(), "slopqueue-#{System.unique_integer([:positive])}.log")
    on_exit(fn -> File.rm(path) end)
    {:ok, path: path}
  end

  defp start(path, work, options \\ []) do
    queue = start_raw(path, work, options)
    Process.link(queue)
    queue
  end

  # こちらは、止めてもテストまで止まらない
  defp start_raw(path, work, options) do
    {:ok, queue} = GenServer.start(Queue, [path: path, work: work, base: 2] ++ options)
    queue
  end

  defp until(check, left \\ 500) do
    cond do
      check.() -> :ok
      left == 0 -> flunk("待っても、そうなりませんでした")
      true -> Process.sleep(10) && until(check, left - 1)
    end
  end

  test "預けた仕事をやる。早い時間のものから", %{path: path} do
    me = self()
    queue = start(path, fn name, args -> send(me, {name, args}) end, limit: 1)
    Queue.add(queue, "あと", 1, in: 120)
    Queue.add(queue, "先", 2, in: 40)
    Queue.add(queue, "すぐ", 3)
    assert_receive {"すぐ", 3}
    assert_receive {"先", 2}
    assert_receive {"あと", 1}
    until(fn -> Queue.counts(queue) == %{waiting: 0, running: 0, dead: 0, done: 3} end)
  end

  test "だめならやり直し、だめな回数が多ければあきらめ、言われればまたやる", %{path: path} do
    {:ok, count} = Agent.start_link(fn -> 0 end)

    queue =
      start(path, fn
        "3 回目でできる", _ -> if Agent.get_and_update(count, &{&1 + 1, &1 + 1}) < 3, do: {:error, "まだ"}, else: :ok
        "例外", _ -> raise "こわれた"
        "急に消える", _ -> Process.exit(self(), :kill)
      end)

    Queue.add(queue, "3 回目でできる", nil)
    {:ok, bad} = Queue.add(queue, "例外", nil, max: 3)
    {:ok, gone} = Queue.add(queue, "急に消える", nil, max: 1)
    until(fn -> match?(%{done: 1, dead: 2, waiting: 0}, Queue.counts(queue)) end)
    assert Agent.get(count, & &1) == 3
    assert [%{id: ^bad, tries: 3, error: "こわれた"}, %{id: ^gone, tries: 1, error: ":killed"}] = Queue.jobs(queue)
    assert Queue.retry(queue, bad) == :ok
    assert Queue.retry(queue, 999) == {:error, :missing}
    until(fn -> match?(%{dead: 2}, Queue.counts(queue)) end)
  end

  test "同時にやるのは、決めた数まで。長すぎるものは止める", %{path: path} do
    {:ok, now} = Agent.start_link(fn -> {0, 0} end)

    queue =
      start(
        path,
        fn
          "長い", _ ->
            Process.sleep(:infinity)

          _, _ ->
            Agent.update(now, fn {n, most} -> {n + 1, max(most, n + 1)} end)
            Process.sleep(5)
            Agent.update(now, fn {n, most} -> {n - 1, most} end)
        end,
        limit: 3,
        timeout: 400
      )

    for i <- 1..30, do: Queue.add(queue, "短い", i)
    until(fn -> Queue.counts(queue).done == 30 end)
    assert {0, 3} = Agent.get(now, & &1)
    {:ok, id} = Queue.add(queue, "長い", nil, max: 1)
    until(fn -> Queue.counts(queue).running == 1 end)
    assert Queue.cancel(queue, id) == {:error, :running}
    until(fn -> Queue.counts(queue).dead == 1 end)
    assert [%{error: "400 ミリ秒" <> _}] = Queue.jobs(queue)
    assert Queue.cancel(queue, id) == :ok
    assert Queue.jobs(queue) == []
  end

  test "いきなり止めても、預かった仕事は消えない", %{path: path} do
    me = self()
    work = fn name, n -> send(me, {name, n}) && if(name == "途中", do: Process.sleep(:infinity)) end
    first = start_raw(path, work, limit: 1)
    Queue.add(first, "途中", 1)
    for n <- 2..50, do: Queue.add(first, "残り", n)
    {:ok, far} = Queue.add(first, "ずっと先", 0, in: 1_000_000)
    assert_receive {"途中", 1}
    ref = Process.monitor(first)
    Process.exit(first, :kill)
    assert_receive {:DOWN, ^ref, _, _, :killed}

    # 書いている途中で電源が落ちたことにする
    File.write!(path, <<0, 0, 0, 99, 1, 2, 3>>, [:append])
    second = start_raw(path, fn name, n -> send(me, {:again, name, n}) end, limit: 5)
    for n <- 2..50, do: assert_receive({:again, "残り", ^n})
    assert_receive {:again, "途中", 1}
    until(fn -> Queue.counts(second) == %{waiting: 1, running: 0, dead: 0, done: 50} end)
    assert {:ok, next} = Queue.add(second, "新しい", 0)
    assert next > far, "番号は使い回さない"
    GenServer.stop(second)
    third = start_raw(path, work, [])
    until(fn -> Queue.counts(third).done == 51 end)
    GenServer.stop(third)
  end

  test "どこで切れても、そこまでは読める", %{path: path} do
    {log, [], 0} = Log.open(path)
    Log.write(log, [:a, {:b, "スロップ"}])
    Log.write(log, [:c])
    Log.close(log)
    whole = File.read!(path)

    counts =
      for size <- 0..byte_size(whole) do
        File.write!(path, binary_part(whole, 0, size))
        {log, events, _} = Log.open(path)
        assert events == Enum.take([:a, {:b, "スロップ"}, :c], length(events))
        Log.write(log, [:after])
        Log.close(log)
        {log, again, 0} = Log.open(path)
        assert again == events ++ [:after]
        Log.close(log)
        length(events)
      end

    assert Enum.uniq(counts) == [0, 1, 2, 3]
  end

  test "記録は、いらなくなったら小さくなる", %{path: path} do
    queue = start(path, fn _, _ -> :ok end)
    for n <- 1..1500, do: Queue.add(queue, "x", n)
    until(fn -> Queue.counts(queue).done == 1500 end)
    GenServer.stop(queue)
    {log, events, 0} = Log.open(path)
    Log.close(log)
    assert length(events) < 1100
  end

  test "待つ時間は倍々で、1 時間まで" do
    for tries <- [1, 2, 5, 11, 12, 13, 1000] do
      full = min(1000 * 2 ** (tries - 1), 3_600_000)
      for _ <- 1..200, do: assert(Job.wait(tries) in div(full, 2)..full)
    end
  end

  test "JSON" do
    value = %{"a" => [1, -2.5, nil, true, "改\n行\"\\🎉"], "b" => %{"c" => []}}
    assert Json.decode(IO.iodata_to_binary(Json.encode(value))) == {:ok, value}

    assert Json.decode(~S( {"x": "\ud83c\udf89\u3042", "y": 1e3, "z": 0.5E-1} )) ==
             {:ok, %{"x" => "🎉あ", "y" => 1000.0, "z" => 0.05}}

    for bad <- [
          "",
          "{",
          "[1,]",
          "01",
          "1 2",
          ~S("\ud83c"),
          "\"\n\"",
          "tru",
          "1e999",
          "{1:2}",
          String.duplicate("[", 9999),
          "\"\xff\""
        ] do
      assert Json.decode(bad) == :error, bad
    end
  end

  test "くり返す仕事は、やめるまで来る。だめな回があっても、次の回は来る", %{path: path} do
    me = self()
    {:ok, count} = Agent.start_link(fn -> 0 end)

    queue =
      start(path, fn _, _ ->
        n = Agent.get_and_update(count, &{&1 + 1, &1 + 1})
        send(me, {:hit, n})
        if n == 2, do: {:error, "この回だけだめ"}, else: :ok
      end)

    {:ok, id} = Queue.add(queue, "時報", nil, every: 30, max: 1)
    for n <- 1..5, do: assert_receive({:hit, ^n}, 1000)
    assert [%{id: ^id, every: 30}] = Queue.jobs(queue)
    until(fn -> Queue.cancel(queue, id) == :ok end)
    assert Queue.jobs(queue) == []
    assert Queue.counts(queue).done >= 3
  end

  test "次の時間は、間隔の上に乗る。過ぎた分は飛ばす" do
    job = %Job{at: 1000, every: 100}
    assert Job.next(job, 1000) == 1100
    assert Job.next(job, 1099) == 1100
    assert Job.next(job, 1100) == 1200
    assert Job.next(job, 9999) == 10_000
    assert Job.next(job, 500) == 1100
  end

  test "くり返す仕事は、電源が落ちても残る", %{path: path} do
    queue = start_raw(path, fn _, _ -> :ok end, [])
    {:ok, id} = Queue.add(queue, "時報", nil, every: 20)
    until(fn -> Queue.counts(queue).done >= 2 end)
    GenServer.stop(queue)
    again = start(path, fn _, _ -> :ok end)
    done = Queue.counts(again).done
    assert done >= 2
    assert [%{id: ^id, every: 20}] = Queue.jobs(again)
    until(fn -> Queue.counts(again).done > done end)
  end

  test "大事なものから。休んでいる間にたまった分も", %{path: path} do
    me = self()
    queue = start(path, fn _, n -> send(me, {:ran, n}) end, limit: 1)
    Queue.pause(queue, true)
    for {n, priority} <- [{3, 0}, {4, -1}, {1, 9}, {2, 1}], do: Queue.add(queue, "x", n, priority: priority)
    refute_receive {:ran, _}, 50
    assert %{paused: true, waiting: 4} = Queue.counts(queue)
    Queue.pause(queue, false)
    for n <- 1..4, do: assert_receive({:ran, ^n})
    until(fn -> length(Queue.recent(queue)) == 4 end)
  end

  test "同じ合言葉の仕事は、終わるまでふやさない", %{path: path} do
    queue = start(path, fn _, _ -> :ok end)
    {:ok, id} = Queue.add(queue, "x", nil, in: 100, key: "掃除")
    assert Queue.add(queue, "x", nil, key: "掃除") == {:same, id}
    until(fn -> Queue.counts(queue).done == 1 end)
    assert {:ok, _} = Queue.add(queue, "x", nil, key: "掃除")
  end

  test "前の仕事が終わってから。電源が落ちても、順番は残る", %{path: path} do
    me = self()
    work = fn name, n -> send(me, {name, n}) end
    first = start_raw(path, work, [])
    Queue.pause(first, true)
    {:ok, a} = Queue.add(first, "前", 1)
    {:ok, b} = Queue.add(first, "前", 2, in: 60)
    {:ok, c} = Queue.add(first, "後", 3, after: [a, b, a])
    {:ok, _} = Queue.add(first, "最後", 4, after: [c])
    assert Queue.add(first, "x", nil, after: [99]) == {:error, :missing}
    ref = Process.monitor(first)
    Process.exit(first, :kill)
    assert_receive {:DOWN, ^ref, _, _, _}
    queue = start(path, work, [])
    assert %{paused: true, blocked: 2, waiting: 2} = Queue.counts(queue)
    Queue.pause(queue, false)
    assert_receive {"前", 1}
    refute_received {"後", 3}
    assert_receive {"前", 2}
    assert_receive {"後", 3}
    assert_receive {"最後", 4}
    # もう終わった仕事のあとなら、すぐ
    Queue.add(queue, "済", 5, after: [a])
    assert_receive {"済", 5}
  end

  test "前の仕事がやめになれば、あとの仕事はあきらめる", %{path: path} do
    queue = start(path, fn _, _ -> :ok end)
    {:ok, a} = Queue.add(queue, "x", nil, in: 100_000)
    {:ok, b} = Queue.add(queue, "y", nil, after: [a])
    :ok = Queue.cancel(queue, a)
    assert [%{id: ^b, state: :dead, error: "先にやるはずの" <> _}] = Queue.jobs(queue)
    :ok = Queue.retry(queue, b)
    until(fn -> Queue.counts(queue).done == 1 end)
  end

  test "前の版が書いた記録も読める", %{path: path} do
    {log, [], 0} = Log.open(path)
    old = %Job{id: 7, name: "昔", at: 0} |> Map.drop([:cron, :priority, :key, :after])
    Log.write(log, [{:add, old}])
    Log.close(log)
    me = self()
    start(path, fn name, _ -> send(me, name) end)
    assert_receive "昔"
  end

  test "cron" do
    at = fn text ->
      {:ok, t, _} = DateTime.from_iso8601(text <> ":00+09:00")
      DateTime.to_unix(t, :millisecond)
    end

    now = at.("2027-01-01T08:59")

    for {cron, want} <- [
          {"0 9 * * *", "2027-01-01T09:00"},
          {"59 8 * * *", "2027-01-02T08:59"},
          {"*/15 * * * *", "2027-01-01T09:00"},
          {"5,50-52 8 * * *", "2027-01-02T08:05"},
          {"0 0 29 2 *", "2028-02-29T00:00"},
          {"0 9 * * 1-5", "2027-01-01T09:00"},
          {"0 9 * * 7", "2027-01-03T09:00"},
          {"0 0 13 * 5", "2027-01-08T00:00"},
          {"0 0 31 12 *", "2027-12-31T00:00"}
        ] do
      assert Job.cron(cron, now) == at.(want), cron
    end

    for bad <- [
          "",
          "* * * *",
          "60 * * * *",
          "* * 0 * *",
          "*/0 * * * *",
          "5-1 * * * *",
          "a * * * *",
          "0 0 31 2 *",
          "1, * * * *"
        ],
        do: assert(Job.cron(bad, now) == nil, bad)
  end
end
