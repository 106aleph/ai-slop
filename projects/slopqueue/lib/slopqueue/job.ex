defmodule Slopqueue.Job do
  @moduledoc "あとでやる仕事、1 つぶん。"

  defstruct [
    :id,
    :name,
    :at,
    args: %{},
    tries: 0,
    max: 5,
    every: nil,
    cron: nil,
    priority: 0,
    key: nil,
    after: [],
    error: nil,
    state: :waiting
  ]

  @type t :: %__MODULE__{
          id: pos_integer,
          name: String.t(),
          args: term,
          at: integer,
          tries: non_neg_integer,
          max: pos_integer,
          every: pos_integer | nil,
          cron: String.t() | nil,
          priority: integer,
          key: String.t() | nil,
          after: [pos_integer],
          error: String.t() | nil,
          state: :waiting | :blocked | :running | :dead
        }

  @doc """
  だめだったとき、次にやるまで待つ時間（ミリ秒）。1 秒、2 秒、4 秒…と延ばし、1 時間で止める。

  同時にだめだったものが、また同時に来ないように、少しずらす。
  """
  def wait(tries, base \\ 1000) do
    full = min(base * Integer.pow(2, min(tries - 1, 30)), 3_600_000)
    div(full, 2) + :rand.uniform(div(full, 2) + 1) - 1
  end

  @doc """
  くり返す仕事の、次の時間。決めた間隔の上に、必ず乗る。

  止まっているあいだに何回分も過ぎていたら、まとめて追いつこうとせずに、飛ばす。
  """
  def next(%{cron: cron}, now) when is_binary(cron), do: cron(cron, now)
  def next(%{at: at, every: every}, now), do: at + every * (div(max(now - at, 0), every) + 1)

  @doc "くり返す仕事か。"
  def repeats?(job), do: job.every != nil or job.cron != nil

  # 日本時間で考える。夏時間がないので、足すだけでよい
  @japan 9 * 3_600_000

  @doc """
  cron の書き方（分 時 日 月 曜日）で、`now` より後の、最初の時間。なければ nil。

  日と曜日を両方決めたときは、本物と同じく、どちらかが合えばよい。
  """
  def cron(text, now) do
    with [_, _, _, _, _] = parts <- String.split(text),
         [minutes, hours, days, months, weeks] = all <-
           Enum.zip_with(parts, [0..59, 0..23, 1..31, 1..12, 0..7], &field/2),
         false <- Enum.any?(all, &(&1 == [])) do
      weeks = Enum.map(weeks, &rem(&1, 7))
      [_, _, day, _, week] = parts
      either = not String.starts_with?(day, "*") and not String.starts_with?(week, "*")
      first = DateTime.from_unix!(now + @japan, :millisecond)
      minute = first.hour * 60 + first.minute
      times = for h <- hours, m <- minutes, do: h * 60 + m

      # 2 月 29 日は、8 年来ないことがある
      Enum.find_value(0..3000, fn ahead ->
        date = Date.add(DateTime.to_date(first), ahead)
        {d, w} = {date.day in days, rem(Date.day_of_week(date), 7) in weeks}

        with true <- date.month in months and if(either, do: d or w, else: d and w),
             time when time != nil <- Enum.find(times, &(ahead > 0 or &1 > minute)) do
          DateTime.to_unix(DateTime.new!(date, ~T[00:00:00]), :millisecond) + time * 60_000 - @japan
        else
          _ -> nil
        end
      end)
    else
      _ -> nil
    end
  end

  # 「*」「5」「1-5」「*/15」「0,30」。読めなければ空
  defp field(text, low..high//_) do
    parts =
      for part <- String.split(text, ",") do
        case Regex.run(~r/\A(?:\*|(\d{1,2})(?:-(\d{1,2}))?)(?:\/(\d{1,2}))?\z/, part) do
          nil ->
            []

          [_ | found] ->
            [from, to, step] = for i <- 0..2, do: number(Enum.at(found, i, ""))
            {first, last} = {from || low, to || if(from && !step, do: from, else: high)}

            if first < low or last > high or first > last or step == 0,
              do: [],
              else: Enum.to_list(first..last//(step || 1))
        end
      end

    if [] in parts, do: [], else: parts |> Enum.concat() |> Enum.uniq() |> Enum.sort()
  end

  defp number(""), do: nil
  defp number(text), do: String.to_integer(text)
end
