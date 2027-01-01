package slopirc

import java.io.InputStream
import java.net.Socket
import java.nio.charset.StandardCharsets
import java.time.Instant
import java.time.temporal.ChronoUnit
import java.util.concurrent.LinkedBlockingQueue
import javax.net.ssl.SSLSocket

/** つながっている 1 人。送る分は列にためて、別の係が順に送る。受け取りの遅い人がいても、ほかの人は待たない */
class Client(private val socket: Socket, private val gone: (Client, String) -> Unit) {
    var nick: String? = null
    var user: String? = null
    var realName = ""
    var registered = false
    var away: String? = null
    var invisible = false
    var negotiating = false
    val host: String = socket.inetAddress.hostAddress.replace(':', '-').let { if (it.startsWith("-")) "0$it" else it }
    val channels = linkedSetOf<Channel>()
    val invited = mutableSetOf<String>()
    /** 相談して決めた、付け足し */
    @Volatile var extras = setOf<String>()

    @Volatile var lastHeard: Long = System.nanoTime()
    @Volatile var pinged = false

    private val queue = LinkedBlockingQueue<String>(1000)
    private var closed = false

    val mask get() = "$nick!${user ?: "?"}@$host"

    fun send(message: Message, at: Instant = Instant.now()) {
        synchronized(this) { if (closed) return }
        val time = if ("server-time" in extras) "@time=${at.truncatedTo(ChronoUnit.MILLIS)} " else ""
        if (!queue.offer(time + clip(message.toString()))) drop("受け取りが遅すぎます")
    }

    /** 1 行は 510 バイトまで。文字の途中では切らない */
    private fun clip(line: String): String {
        val bytes = line.toByteArray()
        if (bytes.size <= 510) return line
        var end = 510
        while (bytes[end].toInt() and 0xC0 == 0x80) end--
        return String(bytes, 0, end, StandardCharsets.UTF_8)
    }

    fun start(handle: (Client, Message) -> Unit) {
        Thread({ if (shake()) { Thread({ write() }, "書く係").apply { isDaemon = true }.start(); read(handle) } else gone(this, "暗号の相談がまとまりませんでした") }, "読む係").apply { isDaemon = true }.start()
    }

    /** TLS なら、先に相手と相談する。黙っている人を、いつまでも待たない */
    private fun shake(): Boolean {
        if (socket !is SSLSocket) return true
        try {
            socket.soTimeout = 10_000
            socket.startHandshake()
            socket.soTimeout = 0
            return true
        } catch (_: java.io.IOException) {
            synchronized(this) { closed = true }
            socket.close()
            return false
        }
    }

    private fun write() {
        try {
            val out = socket.getOutputStream().buffered()
            while (true) {
                val line = queue.take()
                if (line.isEmpty()) break
                out.write("$line\r\n".toByteArray())
                if (queue.isEmpty()) out.flush()
            }
            out.flush()
        } catch (_: java.io.IOException) {
            // 読む係のほうが気づく
        } finally {
            socket.close()
        }
    }

    private fun read(handle: (Client, Message) -> Unit) {
        var why = "切れました"
        try {
            val input = socket.getInputStream().buffered()
            // まとめて 20 行までは急いでよい。そのあとは 1 秒に 2 行まで
            var allowance = 20.0
            var before = System.nanoTime()
            while (true) {
                val line = readLine(input) ?: break
                val now = System.nanoTime()
                allowance = minOf(20.0, allowance + (now - before) / 5e8)
                before = now
                if (allowance < 1) { why = "話すのが速すぎます"; drop(why); break }
                allowance--
                lastHeard = now
                pinged = false
                Message.parse(line)?.let { handle(this, it) }
            }
        } catch (_: java.io.IOException) {
            // 相手が急にいなくなった
        }
        close()
        gone(this, why)
    }

    /** 長すぎる行は、余りを捨てる */
    private fun readLine(input: InputStream): String? {
        val bytes = java.io.ByteArrayOutputStream()
        while (true) {
            val b = input.read()
            if (b < 0) return null
            if (b == '\n'.code) return bytes.toString(StandardCharsets.UTF_8).filter { it != '\u0000' && it != '\r' }
            if (bytes.size() < 8192) bytes.write(b)
        }
    }

    fun drop(why: String) {
        queue.offer(clip("ERROR :$why"))
        close()
        gone(this, why)
    }

    /** 残りを送り終えたら閉じる */
    fun close() {
        synchronized(this) { if (closed) return; closed = true }
        if (!queue.offer("")) socket.close()
    }
}
