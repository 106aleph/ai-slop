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
    running: %{},
    next: 1,
    done: 0,
    written: 0
  ]

  # ---- 使う側 ----

  def start_link(options), do: GenServer.start_link(__MODULE__, options, name: Keyword.get(options, :name, __MODULE__))

  @doc "仕事を預ける。`in:` は何ミリ秒あとか、`max:` は何回までやってみるか、`every:` は何ミリ秒ごとにくり返すか。"
  def add(queue \\ __MODULE__, name, args, options \\ []), do: GenServer.call(queue, {:add, name, args, options})

  @doc "待っている仕事を、やめる。"
  def cancel(queue \\ __MODULE__, id), do: GenServer.call(queue, {:cancel, id})

  @doc "あきらめた仕事を、もう一度やる。"
  def retry(queue \\ __MODULE__, id), do: GenServer.call(queue, {:retry, id})

  def jobs(queue \\ __MODULE__), do: GenServer.call(queue, :jobs)
  def counts(queue \\ __MODULE__), do: GenServer.call(queue, :counts)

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
  defp apply_event({:cancel, id}, s), do: drop(s, id)
  defp apply_event({:again, job}, s), do: %{put(s, job) | done: s.done + 1}
  defp apply_event({:done, id}, s), do: %{drop(s, id) | done: s.done + 1}
  defp apply_event({:counter, next, done}, s), do: %{s | next: next, done: done}

  defp put(s, job) do
    s = drop(s, job.id)
    due = if job.state == :waiting, do: :gb_sets.add({job.at, job.id}, s.due), else: s.due
    %{s | jobs: Map.put(s.jobs, job.id, job), due: due}
  end

  defp drop(s, id) do
    case s.jobs do
      %{^id => old} -> %{s | jobs: Map.delete(s.jobs, id), due: :gb_sets.del_element({old.at, id}, s.due)}
      _ -> s
    end
  end

  defp commit(s, event) do
    Log.write(s.log, [event])
    s = apply_event(event, %{s | written: s.written + 1})
    # いらなくなった記録がたまったら、書き直す
    if s.written > 1000 + 2 * map_size(s.jobs), do: compact(s), else: s
  end

  defp compact(s) do
    jobs = s.jobs |> Map.values() |> Enum.sort_by(& &1.id) |> Enum.map(&{:change, stored(&1)})
    %{s | log: Log.rewrite(s.log, [{:counter, s.next, s.done} | jobs]), written: 0}
  end

  # やっている最中だったことは、残さない。残っていれば、もう一度やる
  defp stored(%Job{state: :running} = job), do: %{job | state: :waiting}
  defp stored(job), do: job

  @impl true
  def handle_call({:add, name, args, options}, _, s) do
    job = %Job{
      id: s.next,
      name: name,
      args: args,
      at: now() + Keyword.get(options, :in, 0),
      max: Keyword.get(options, :max, 5),
      every: Keyword.get(options, :every)
    }

    {:reply, {:ok, job.id}, commit(s, {:add, job}), {:continue, :work}}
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

  def handle_call(:jobs, _, s), do: {:reply, s.jobs |> Map.values() |> Enum.sort_by(& &1.id), s}

  def handle_call(:counts, _, s) do
    counts = Enum.frequencies_by(Map.values(s.jobs), & &1.state)
    {:reply, Map.merge(%{waiting: 0, running: 0, dead: 0, done: s.done}, counts), s}
  end

  # 時間の来た仕事を、手の空いている分だけ始める。まだなら、次の時間に目覚ましをかける
  @impl true
  def handle_continue(:work, s) do
    if s.timer, do: Process.cancel_timer(s.timer)
    {:noreply, begin(%{s | timer: nil})}
  end

  defp begin(s) do
    cond do
      :gb_sets.is_empty(s.due) or map_size(s.running) >= s.limit ->
        s

      (wait = elem(:gb_sets.smallest(s.due), 0) - now()) > 0 ->
        # 時計が直されることもあるので、長くは待たずに見直す
        %{s | timer: Process.send_after(self(), :wake, min(wait, 60_000))}

      true ->
        {_, id} = :gb_sets.smallest(s.due)
        job = %{s.jobs[id] | state: :running}
        task = Task.Supervisor.async_nolink(s.tasks, fn -> s.work.(job.name, job.args) end)
        clock = Process.send_after(self(), {:late, task.ref}, s.timeout)
        begin(%{put(s, job) | running: Map.put(s.running, task.ref, {id, task.pid, clock})})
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
    {_, pid, _} = s.running[ref]
    Process.demonitor(ref, [:flush])
    Process.exit(pid, :kill)
    finish(s, ref, {:error, "#{s.timeout} ミリ秒たっても終わりませんでした"})
  end

  def handle_info(_, s), do: {:noreply, s}

  defp finish(s, ref, result) do
    {{id, _, clock}, running} = Map.pop!(s.running, ref)
    Process.cancel_timer(clock)
    s = %{s | running: running}
    job = s.jobs[id]

    event =
      case result do
        # くり返すものは、やり直しの回数を忘れて、次を待つ
        :ok when is_integer(job.every) ->
          {:again, %{job | state: :waiting, tries: 0, error: nil, at: Job.next(job, now())}}

        :ok ->
          {:done, id}

        # くり返すものは、あきらめても、次の回はまたやる
        {:error, why} when job.tries + 1 >= job.max and is_integer(job.every) ->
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
