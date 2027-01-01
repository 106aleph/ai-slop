package slopreversi;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Executors;
import java.util.stream.Collectors;

/** ブラウザーで遊ぶためのサーバー。対局は、置いた手の並びとして、ブラウザーが覚えておく。 */
public final class Server {
    private Server() {}

    /** 手の並び（例: d3c3c4）を最初からたどった、今の盤。 */
    record Game(Board board, boolean black, List<Integer> moves) {
        static Game of(String text) {
            if (text.length() % 2 != 0 || text.length() > 120) {
                throw new IllegalArgumentException("手の並びが読めません");
            }
            Game game = new Game(Board.START, true, List.of());
            for (int i = 0; i < text.length(); i += 2) {
                game = game.play(Board.parse(text.substring(i, i + 2)));
            }
            return game;
        }

        Game play(int at) {
            Board next = board.play(at);
            List<Integer> all = new ArrayList<>(moves);
            all.add(at);
            // 相手が置けなければ、番は戻ってくる
            boolean skip = next.moves() == 0 && next.pass().moves() != 0;
            return new Game(skip ? next.pass() : next, black == skip, List.copyOf(all));
        }

        String json(String more) {
            long dark = black ? board.mine() : board.yours();
            long light = black ? board.yours() : board.mine();
            StringBuilder cells = new StringBuilder();
            for (int i = 0; i < 64; i++) {
                cells.append((dark >>> i & 1) != 0 ? 'x' : (light >>> i & 1) != 0 ? 'o' : (board.moves() >>> i & 1) != 0 ? '*' : '.');
            }
            StringBuilder names = new StringBuilder();
            moves.forEach(at -> names.append(Board.name(at)));
            return "{\"cells\":\"%s\",\"black\":%b,\"over\":%b,\"moves\":\"%s\"%s}".formatted(cells, black, board.over(), names, more);
        }
    }

    public static HttpServer start(int port, Path page) throws IOException {
        byte[] html = Files.readAllBytes(page);
        // 外からは見えないように、自分のマシンの中だけで待つ
        HttpServer server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), port), 0);
        server.createContext("/", exchange -> {
            boolean home = exchange.getRequestURI().getPath().equals("/");
            send(exchange, home ? 200 : 404, "text/html", home ? html : "ありません".getBytes(StandardCharsets.UTF_8));
        });
        server.createContext("/api/", exchange -> {
            try {
                send(exchange, 200, "application/json", answer(exchange).getBytes(StandardCharsets.UTF_8));
            } catch (IllegalArgumentException wrong) {
                send(exchange, 400, "text/plain", wrong.getMessage().getBytes(StandardCharsets.UTF_8));
            }
        });
        server.setExecutor(Executors.newVirtualThreadPerTaskExecutor());
        server.start();
        return server;
    }

    private static String answer(HttpExchange exchange) {
        String query = exchange.getRequestURI().getRawQuery() == null ? "" : exchange.getRequestURI().getRawQuery();
        String moves = "";
        String at = "";
        int level = 6;
        for (String pair : query.split("&")) {
            String[] parts = pair.split("=", 2);
            switch (parts.length == 2 ? parts[0] : "") {
                case "moves" -> moves = parts[1];
                case "at" -> at = parts[1];
                case "level" -> level = Math.clamp(Integer.parseInt(parts[1]), 0, 60);
                default -> { }
            }
        }
        Game game = Game.of(moves);
        return switch (exchange.getRequestURI().getPath()) {
            case "/api/game" -> game.json("");
            case "/api/play" -> game.play(Board.parse(at)).json("");
            case "/api/rate" -> {
                Brain.Rates all = new Brain().rate(game.board(), Math.max(level, 1), 200);
                String rates = all.rates().stream().map(r -> "\"%s\":%d".formatted(Board.name(r.move()), r.value())).collect(Collectors.joining(","));
                yield game.json(",\"rates\":{%s},\"depth\":%d,\"exact\":%b".formatted(rates, all.depth(), all.exact()));
            }
            case "/api/think" -> {
                if (level == 0 && !game.board().over()) {
                    int at0 = new Brain().please(game.board());
                    yield game.play(at0).json(",\"at\":\"%s\"".formatted(Board.name(at0)));
                }
                Brain.Answer a = new Brain().think(game.board(), level, 2000);
                if (a.move() < 0) {
                    throw new IllegalArgumentException("もう終わっています");
                }
                yield game.play(a.move()).json(",\"at\":\"%s\",\"value\":%d,\"depth\":%d,\"exact\":%b,\"looked\":%d".formatted(Board.name(a.move()), a.value(), a.depth(), a.exact(), a.looked()));
            }
            default -> throw new IllegalArgumentException("ありません");
        };
    }

    private static void send(HttpExchange exchange, int status, String type, byte[] body) throws IOException {
        exchange.getResponseHeaders().set("Content-Type", type + "; charset=utf-8");
        exchange.getResponseHeaders().set("X-Content-Type-Options", "nosniff");
        exchange.sendResponseHeaders(status, body.length);
        try (var out = exchange.getResponseBody()) {
            out.write(body);
        }
    }
}
