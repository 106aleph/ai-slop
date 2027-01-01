defmodule Slopqueue.Application do
  @moduledoc false
  use Application

  @impl true
  def start(_, _) do
    # テストでは、テストが自分で始める
    children =
      case System.get_env("SLOPQUEUE_PORT") do
        nil ->
          []

        port ->
          [
            {Slopqueue.Queue, path: System.get_env("SLOPQUEUE_FILE", "data/queue.log"), work: &Slopqueue.Work.run/2},
            {Slopqueue.Web, port: String.to_integer(port)}
          ]
      end

    Supervisor.start_link(children, strategy: :rest_for_one, name: Slopqueue.Supervisor)
  end
end
