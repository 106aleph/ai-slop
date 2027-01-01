defmodule Slopqueue.Queue do
  @moduledoc """
  仕事を預かり、時間が来たら係に渡す。

  - 預かったことは、ファイルに書いてから返事をする
  - 仕事をしている間にこのプログラムごと止まったら、次に始めたときにもう一度やる。
    だから、同じ仕事を 2 回やることはある。1 回もやらないことはない
  - 仕事は別のプロセスでやる。そこで何が起きても、ほかの仕事には関係ない
  """
  use GenServer
  require Logger
  alias Slopqueue.{Job, Log}

  defstruct [
    :log,
    :work,
    :limit,
    :base,
    :timeout,
    :tasks,
    :timer,
    jobs: %{},
    due: :gb_sets.new(),
    ready: :gb_sets.new(),
    keys: %{},
    followers: %{},
    paused: false,
    recent: [],
    running: %{},
    next: 1,
    done: 0,
    written: 0
  ]

  # ---- 使う側 ----

  def start_link(options), do: GenServer.start_link(__MODULE__, options, name: Keyword.get(options, :name, __MODULE__))

  @doc """
  仕事を預ける。

  - `in:` 何ミリ秒あとか
  - `max:` 何回までやってみるか
  - `every:` 何ミリ秒ごとにくり返すか。`cron:` なら、その時間に
  - `priority:` 大きいほど先
  - `key:` 同じ合言葉の仕事がまだあれば、ふやさずに `{:same, 番号}` を返す
  - `after:` この番号の仕事が、全部できてから
  """
  def add(queue \\ __MODULE__, name, args, options \\ []), do: GenServer.call(queue, {:add, name, args, options})

  @doc "待っている仕事を、やめる。"
  def cancel(queue \\ __MODULE__, id), do: GenServer.call(queue, {:cancel, id})

  @doc "あきらめた仕事を、もう一度やる。"
  def retry(queue \\ __MODULE__, id), do: GenServer.call(queue, {:retry, id})

  def jobs(queue \\ __MODULE__), do: GenServer.call(queue, :jobs)
  @doc "休む。やっている途中の仕事は、最後までやる。"
  def pause(queue \\ __MODULE__, paused), do: GenServer.call(queue, {:pause, paused})

  @doc "最近やった 50 回分。新しいものから。"
  def recent(queue \\ __MODULE__), do: GenServer.call(queue, :recent)
  def counts(queue \\ __MODULE__), do: GenServer.call(queue, :counts)

  @doc "cron の書き方で、次に来る時間。読めなければ nil。"
  def time(cron), do: Job.cron(cron, now())

  # ---- 中身 ----

  @impl true
  def init(options) do
    Process.flag(:trap_exit, true)
    {log, events, lost} = Log.open(Keyword.fetch!(options, :path))
    if lost > 0, do: Logger.warning("ファイルの終わり #{lost} バイトが壊れていたので、切り捨てました")
    {:ok, tasks} = Task.Supervisor.start_link()

    state = %__MODULE__{
      log: log,
      tasks: tasks,
      work: Keyword.fetch!(options, :work),
      limit: Keyword.get(options, :limit, 4),
      base: Keyword.get(options, :base, 1000),
      timeout: Keyword.get(options, :timeout, 60_000)
    }

    state = events |> Enum.reduce(state, &apply_event/2) |> compact()
    {:ok, state, {:continue, :work}}
  end

  # ファイルから読むときも、動いているときも、変えるのはここだけ
  defp apply_event({:add, job}, s), do: %{put(s, job) | next: max(s.next, job.id + 1)}
  defp apply_event({:change, job}, s), do: put(s, job)
  defp apply_event({:pause, paused}, s), do: %{s | paused: paused}

  defp apply_event({:cancel, id}, s) do
    follow(drop(s, id), id, &%{&1 | state: :dead, after: [], error: "先にやるはずの #{id} 番が、やめになりました"})
  end

  defp apply_event({:again, job}, s), do: %{put(s, job) | done: s.done + 1} |> release(job.id)
  defp apply_event({:done, id}, s), do: %{drop(s, id) | done: s.done + 1} |> release(id)
  defp apply_event({:counter, next, done}, s), do: %{s | next: next, done: done}

  # 待っていた仕事から、終わった番号を消す。全部消えたら、待つのをやめる
  defp release(s, id) do
    follow(s, id, fn job ->
      left = List.delete(job.after, id)
      %{job | after: left, state: if(left == [], do: :waiting, else: :blocked)}
    end)
  end

  defp follow(s, id, change) do
    {ids, followers} = Map.pop(s.followers, id, [])

    for(follower <- ids, job = s.jobs[follower], id in job.after, do: change.(job))
    |> Enum.reduce(%{s | followers: followers}, &put(&2, &1))
  end

  defp put(s, job) do
    # 前の版が書いた記録には、あとから足した項目がない
    job = struct(Job, Map.from_struct(job))
    s = drop(s, job.id)
    due = if job.state == :waiting, do: :gb_sets.add({job.at, job.id}, s.due), else: s.due
    keys = if job.key && job.state != :dead, do: Map.put(s.keys, job.key, job.id), else: s.keys

    followers =
      Enum.reduce(job.after, s.followers, fn id, all -> Map.update(all, id, [job.id], &Enum.uniq([job.id | &1])) end)

    %{s | jobs: Map.put(s.jobs, job.id, job), due: due, keys: keys, followers: followers}
  end

  defp drop(s, id) do
    case s.jobs do
      %{^id => old} ->
        %{
          s
          | jobs: Map.delete(s.jobs, id),
            due: :gb_sets.del_element({old.at, id}, s.due),
            ready: :gb_sets.del_element(turn(old), s.ready),
            keys: if(s.keys[old.key] == id, do: Map.delete(s.keys, old.key), else: s.keys)
        }

      _ ->
        s
    end
  end

  # 時間の来たものの中での順番
  defp turn(job), do: {-job.priority, job.at, job.id}

  defp commit(s, event) do
    Log.write(s.log, [event])
    s = apply_event(event, %{s | written: s.written + 1})
    # いらなくなった記録がたまったら、書き直す
    if s.written > 1000 + 2 * map_size(s.jobs), do: compact(s), else: s
  end

  defp compact(s) do
    jobs = s.jobs |> Map.values() |> Enum.sort_by(& &1.id) |> Enum.map(&{:change, stored(&1)})
    %{s | log: Log.rewrite(s.log, [{:counter, s.next, s.done}, {:pause, s.paused} | jobs]), written: 0}
  end

  # やっている最中だったことは、残さない。残っていれば、もう一度やる
  defp stored(%Job{state: :running} = job), do: %{job | state: :waiting}
  defp stored(job), do: job

  @impl true
  def handle_call({:add, name, args, options}, _, s) do
    key = Keyword.get(options, :key)
    waits = options |> Keyword.get(:after, []) |> Enum.uniq()
    cron = Keyword.get(options, :cron)

    cond do
      same = key && s.keys[key] ->
        {:reply, {:same, same}, s}

      Enum.any?(waits, &(&1 >= s.next)) ->
        {:reply, {:error, :missing}, s}

      true ->
        # もう終わっているものは、待たない
        waits = Enum.filter(waits, &is_map_key(s.jobs, &1))

        job = %Job{
          id: s.next,
          name: name,
          args: args,
          at: if(cron, do: Job.cron(cron, now()), else: now() + Keyword.get(options, :in, 0)),
          max: Keyword.get(options, :max, 5),
          every: Keyword.get(options, :every),
          cron: cron,
          priority: Keyword.get(options, :priority, 0),
          key: key,
          after: waits,
          state: if(waits == [], do: :waiting, else: :blocked)
        }

        {:reply, {:ok, job.id}, commit(s, {:add, job}), {:continue, :work}}
    end
  end

  def handle_call({:cancel, id}, _, s) do
    case s.jobs[id] do
      nil -> {:reply, {:error, :missing}, s}
      %{state: :running} -> {:reply, {:error, :running}, s}
      _ -> {:reply, :ok, commit(s, {:cancel, id})}
    end
  end

  def handle_call({:retry, id}, _, s) do
    case s.jobs[id] do
      nil ->
        {:reply, {:error, :missing}, s}

      %{state: :dead} = job ->
        {:reply, :ok, commit(s, {:change, %{job | state: :waiting, tries: 0, at: now()}}), {:continue, :work}}

      _ ->
        {:reply, {:error, :alive}, s}
    end
  end

  def handle_call({:pause, paused}, _, s), do: {:reply, :ok, commit(s, {:pause, paused}), {:continue, :work}}
  def handle_call(:recent, _, s), do: {:reply, s.recent, s}
  def handle_call(:jobs, _, s), do: {:reply, s.jobs |> Map.values() |> Enum.sort_by(& &1.id), s}

  def handle_call(:counts, _, s) do
    counts = Enum.frequencies_by(Map.values(s.jobs), & &1.state)
    counts = if s.paused, do: Map.put(counts, :paused, true), else: counts
    {:reply, Map.merge(%{waiting: 0, running: 0, dead: 0, done: s.done}, counts), s}
  end

  # 時間の来た仕事を、手の空いている分だけ始める。まだなら、次の時間に目覚ましをかける
  @impl true
  def handle_continue(:work, s) do
    if s.timer, do: Process.cancel_timer(s.timer)
    {:noreply, begin(%{s | timer: nil})}
  end

  defp begin(s) do
    s = ripen(s)

    cond do
      s.paused or map_size(s.running) >= s.limit ->
        s

      :gb_sets.is_empty(s.ready) and :gb_sets.is_empty(s.due) ->
        s

      :gb_sets.is_empty(s.ready) ->
        wait = elem(:gb_sets.smallest(s.due), 0) - now()
        # 時計が直されることもあるので、長くは待たずに見直す
        %{s | timer: Process.send_after(self(), :wake, wait |> max(0) |> min(60_000))}

      true ->
        {_, _, id} = :gb_sets.smallest(s.ready)
        job = %{s.jobs[id] | state: :running}
        task = Task.Supervisor.async_nolink(s.tasks, fn -> s.work.(job.name, job.args) end)
        clock = Process.send_after(self(), {:late, task.ref}, s.timeout)
        begin(%{put(s, job) | running: Map.put(s.running, task.ref, {id, task.pid, clock, now()})})
    end
  end

  # 時間の来たものを、順番を待つ列に移す
  defp ripen(s) do
    with false <- :gb_sets.is_empty(s.due),
         {{at, id}, due} <- :gb_sets.take_smallest(s.due),
         true <- at <= now() do
      ripen(%{s | due: due, ready: :gb_sets.add(turn(s.jobs[id]), s.ready)})
    else
      _ -> s
    end
  end

  @impl true
  def handle_info(:wake, s), do: {:noreply, s, {:continue, :work}}

  def handle_info({ref, result}, s) when is_map_key(s.running, ref) do
    Process.demonitor(ref, [:flush])

    case result do
      {:error, why} -> finish(s, ref, {:error, describe(why)})
      :error -> finish(s, ref, {:error, "だめでした"})
      _ -> finish(s, ref, :ok)
    end
  end

  def handle_info({:DOWN, ref, _, _, why}, s) when is_map_key(s.running, ref), do: finish(s, ref, {:error, crash(why)})

  def handle_info({:late, ref}, s) when is_map_key(s.running, ref) do
    {_, pid, _, _} = s.running[ref]
    Process.demonitor(ref, [:flush])
    Process.exit(pid, :kill)
    finish(s, ref, {:error, "#{s.timeout} ミリ秒たっても終わりませんでした"})
  end

  def handle_info(_, s), do: {:noreply, s}

  defp finish(s, ref, result) do
    {{id, _, clock, began}, running} = Map.pop!(s.running, ref)
    Process.cancel_timer(clock)
    job = s.jobs[id]
    error = if result == :ok, do: nil, else: elem(result, 1)
    past = %{id: id, name: job.name, at: began, took: now() - began, error: error}
    s = %{s | running: running, recent: Enum.take([past | s.recent], 50)}
    repeats = Job.repeats?(job)

    event =
      case result do
        # くり返すものは、やり直しの回数を忘れて、次を待つ
        :ok when repeats ->
          {:again, %{job | state: :waiting, tries: 0, error: nil, at: Job.next(job, now())}}

        :ok ->
          {:done, id}

        # くり返すものは、あきらめても、次の回はまたやる
        {:error, why} when job.tries + 1 >= job.max and repeats ->
          {:change, %{job | state: :waiting, tries: 0, error: why, at: Job.next(job, now())}}

        {:error, why} when job.tries + 1 >= job.max ->
          {:change, %{job | state: :dead, tries: job.tries + 1, error: why}}

        {:error, why} ->
          tries = job.tries + 1
          {:change, %{job | state: :waiting, tries: tries, error: why, at: now() + Job.wait(tries, s.base)}}
      end

    {:noreply, commit(s, event), {:continue, :work}}
  end

  @impl true
  def terminate(_, s), do: Log.close(s.log)

  defp now, do: System.system_time(:millisecond)
  defp describe(why) when is_binary(why), do: String.slice(why, 0, 500)
  defp describe(why), do: why |> inspect() |> String.slice(0, 500)
  defp crash({%{__exception__: true} = e, _}), do: describe(Exception.message(e))
  defp crash(why), do: describe(why)
end
