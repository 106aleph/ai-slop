defmodule Slopqueue.Job do
  @moduledoc "あとでやる仕事、1 つぶん。"

  defstruct [:id, :name, :at, args: %{}, tries: 0, max: 5, every: nil, error: nil, state: :waiting]

  @type t :: %__MODULE__{
          id: pos_integer,
          name: String.t(),
          args: term,
          at: integer,
          tries: non_neg_integer,
          max: pos_integer,
          every: pos_integer | nil,
          error: String.t() | nil,
          state: :waiting | :running | :dead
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
  def next(%{at: at, every: every}, now), do: at + every * (div(max(now - at, 0), every) + 1)
end
