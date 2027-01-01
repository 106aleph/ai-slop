package slopirc

import kotlin.system.exitProcess

private const val USAGE = """使い方: slopirc [--port 6667] [--address 127.0.0.1] [--name irc.slop.test] [--password 合言葉]

  --address 0.0.0.0 にすると、ほかのマシンからも入れます。
  合言葉は、環境変数 SLOPIRC_PASSWORD でも渡せます。"""

fun main(args: Array<String>) {
    val options = mutableMapOf("port" to "6667", "address" to "127.0.0.1", "name" to "irc.slop.test", "password" to (System.getenv("SLOPIRC_PASSWORD") ?: ""), "patience" to "120")
    for (pair in args.toList().chunked(2)) {
        val name = pair[0].removePrefix("--")
        if (pair.size < 2 || name !in options || !pair[0].startsWith("--")) { System.err.println(USAGE); exitProcess(2) }
        options[name] = pair[1]
    }
    val port = options["port"]!!.toIntOrNull()?.takeIf { it in 0..65535 }
    val patience = options["patience"]!!.toLongOrNull()?.takeIf { it > 0 }
    if (port == null || patience == null) { System.err.println(USAGE); exitProcess(2) }
    val server = try {
        Server(options["name"]!!, port, options["address"]!!, options["password"]!!.ifEmpty { null }, patience)
    } catch (e: java.io.IOException) {
        System.err.println("始められません: ${e.message}")
        exitProcess(1)
    }
    Runtime.getRuntime().addShutdownHook(Thread { server.stop(); Thread.sleep(200) })
    System.err.println("${options["address"]}:${server.port} で待っています")
    server.run()
}
