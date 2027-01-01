package slopirc

import java.nio.file.Files
import java.nio.file.Path
import java.security.KeyStore
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext
import kotlin.system.exitProcess

private const val USAGE = """使い方: slopirc [--port 6667] [--address 127.0.0.1] [--name irc.slop.test] [--password 合言葉]
               [--data 覚えておくファイル] [--tls 証明書.p12]

  --address 0.0.0.0 にすると、ほかのマシンからも入れます。
  合言葉は、環境変数 SLOPIRC_PASSWORD でも渡せます。
  --data があると、話題、伝言、スロップの数を、止めても忘れません。
  --tls の証明書の合言葉は、環境変数 SLOPIRC_TLS_PASSWORD で渡してください。"""

private fun certificate(file: Path): SSLContext {
    val password = (System.getenv("SLOPIRC_TLS_PASSWORD") ?: "").toCharArray()
    val store = KeyStore.getInstance("PKCS12").apply { Files.newInputStream(file).use { load(it, password) } }
    val keys = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm()).apply { init(store, password) }
    return SSLContext.getInstance("TLS").apply { init(keys.keyManagers, null, null) }
}

fun main(args: Array<String>) {
    val options = mutableMapOf("port" to "6667", "address" to "127.0.0.1", "name" to "irc.slop.test", "password" to (System.getenv("SLOPIRC_PASSWORD") ?: ""), "patience" to "120", "data" to "", "tls" to "")
    for (pair in args.toList().chunked(2)) {
        val name = pair[0].removePrefix("--")
        if (pair.size < 2 || name !in options || !pair[0].startsWith("--")) { System.err.println(USAGE); exitProcess(2) }
        options[name] = pair[1]
    }
    val port = options["port"]!!.toIntOrNull()?.takeIf { it in 0..65535 }
    val patience = options["patience"]!!.toLongOrNull()?.takeIf { it > 0 }
    if (port == null || patience == null) { System.err.println(USAGE); exitProcess(2) }
    val server = try {
        val tls = options["tls"]!!.ifEmpty { null }?.let { certificate(Path.of(it)) }
        Server(options["name"]!!, port, options["address"]!!, options["password"]!!.ifEmpty { null }, patience, options["data"]!!.ifEmpty { null }?.let(Path::of), tls)
    } catch (e: java.security.GeneralSecurityException) {
        System.err.println("証明書が使えません: ${e.message}")
        exitProcess(1)
    } catch (e: java.io.IOException) {
        System.err.println("始められません: ${e.message}")
        exitProcess(1)
    }
    Runtime.getRuntime().addShutdownHook(Thread { server.stop(); Thread.sleep(200) })
    System.err.println("${options["address"]}:${server.port} で待っています")
    server.run()
}
