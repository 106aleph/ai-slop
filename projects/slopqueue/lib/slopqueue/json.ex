defmodule Slopqueue.Json do
  @moduledoc "JSON を読み書きする。何も入れずに動くように、自前。"

  def encode(nil), do: "null"
  def encode(value) when is_boolean(value), do: to_string(value)
  def encode(value) when is_atom(value), do: encode(to_string(value))
  def encode(value) when is_number(value), do: to_string(value)
  def encode(value) when is_binary(value), do: ["\"", for(<<c::utf8 <- value>>, do: char(c)), "\""]
  def encode(value) when is_list(value), do: ["[", value |> Enum.map(&encode/1) |> Enum.intersperse(","), "]"]

  def encode(value) when is_map(value) do
    ["{", value |> Enum.map(fn {k, v} -> [encode(to_string(k)), ":", encode(v)] end) |> Enum.intersperse(","), "}"]
  end

  defp char(?"), do: "\\\""
  defp char(?\\), do: "\\\\"
  defp char(c) when c < 0x20, do: ["\\u", c |> Integer.to_string(16) |> String.pad_leading(4, "0")]
  defp char(c), do: <<c::utf8>>

  @doc "読めたら `{:ok, 値}`、読めなければ `:error`。"
  def decode(text) do
    with true <- String.valid?(text), {value, rest} <- value(space(text), 0), "" <- space(rest) do
      {:ok, value}
    else
      _ -> :error
    end
  catch
    :bad -> :error
  end

  defp space(<<c, rest::binary>>) when c in [?\s, ?\t, ?\r, ?\n], do: space(rest)
  defp space(text), do: text

  defp value(_, depth) when depth > 100, do: throw(:bad)
  defp value("null" <> rest, _), do: {nil, rest}
  defp value("true" <> rest, _), do: {true, rest}
  defp value("false" <> rest, _), do: {false, rest}
  defp value("\"" <> rest, _), do: string(rest, [])

  defp value("[" <> rest, depth) do
    case space(rest) do
      "]" <> rest -> {[], rest}
      rest -> items(rest, depth, [])
    end
  end

  defp value("{" <> rest, depth) do
    case space(rest) do
      "}" <> rest -> {%{}, rest}
      rest -> pairs(rest, depth, %{})
    end
  end

  defp value(text, _) do
    case Regex.run(~r/\A-?(?:0|[1-9]\d{0,300})(\.\d+)?([eE][+-]?\d{1,3})?/, text) do
      [found] -> {String.to_integer(found), rest(text, found)}
      [found, _ | _] = parts -> {float(found, parts), rest(text, found)}
      nil -> throw(:bad)
    end
  end

  # Elixir の小数は、1e5 のような書き方を読めないので、1.0e5 にする
  defp float(found, parts) do
    text = if Enum.at(parts, 1) == "", do: String.replace(found, ~r/[eE]/, ".0e"), else: found

    case Float.parse(text) do
      {number, ""} -> number
      _ -> throw(:bad)
    end
  rescue
    ArgumentError -> throw(:bad)
  end

  defp rest(text, found), do: binary_part(text, byte_size(found), byte_size(text) - byte_size(found))

  defp items(text, depth, found) do
    {item, rest} = value(space(text), depth + 1)

    case space(rest) do
      "," <> rest -> items(rest, depth, [item | found])
      "]" <> rest -> {Enum.reverse([item | found]), rest}
      _ -> throw(:bad)
    end
  end

  defp pairs(text, depth, found) do
    with "\"" <> rest <- space(text), {key, rest} <- string(rest, []), ":" <> rest <- space(rest) do
      {item, rest} = value(space(rest), depth + 1)
      found = Map.put(found, key, item)

      case space(rest) do
        "," <> rest -> pairs(rest, depth, found)
        "}" <> rest -> {found, rest}
        _ -> throw(:bad)
      end
    else
      _ -> throw(:bad)
    end
  end

  defp string("\"" <> rest, out), do: {out |> Enum.reverse() |> IO.iodata_to_binary(), rest}

  defp string("\\u" <> <<hex::binary-size(4), rest::binary>>, out) do
    case {hex(hex), rest} do
      {high, "\\u" <> <<low::binary-size(4), rest::binary>>} when high in 0xD800..0xDBFF ->
        low = hex(low)
        if low not in 0xDC00..0xDFFF, do: throw(:bad)
        string(rest, [<<0x10000 + (high - 0xD800) * 0x400 + low - 0xDC00::utf8>> | out])

      {code, _} when code in 0xD800..0xDFFF ->
        throw(:bad)

      {code, rest} ->
        string(rest, [<<code::utf8>> | out])
    end
  end

  defp string(<<"\\", c, rest::binary>>, out) do
    case %{?" => "\"", ?\\ => "\\", ?/ => "/", ?b => "\b", ?f => "\f", ?n => "\n", ?r => "\r", ?t => "\t"} do
      %{^c => text} -> string(rest, [text | out])
      _ -> throw(:bad)
    end
  end

  defp string(<<c::utf8, rest::binary>>, out) when c >= 0x20 and c != ?\\, do: string(rest, [<<c::utf8>> | out])
  defp string(_, _), do: throw(:bad)

  defp hex(text), do: if(text =~ ~r/\A[0-9a-fA-F]{4}\z/, do: String.to_integer(text, 16), else: throw(:bad))
end
