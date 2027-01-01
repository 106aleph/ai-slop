package slopirc

import java.net.InetAddress
import java.net.ServerSocket
import java.time.Instant
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** 全員の状態は、この 1 つの鍵で守る。送るのは列に入れるだけなので、鍵を持ったまま待つことはない */
class Server(private val name: String, port: Int, address: String, private val password: String? = null, private val patience: Long = 120) {
    private val socket = ServerSocket(port, 50, InetAddress.getByName(address))
    val port: Int get() = socket.localPort
    private val started = Instant.now()
    private val clients = linkedSetOf<Client>()
    private val nicks = mutableMapOf<String, Client>()
    private val channels = mutableMapOf<String, Channel>()
    private val passed = mutableSetOf<Client>()
    private val clock = Executors.newSingleThreadScheduledExecutor { Thread(it, "時計").apply { isDaemon = true } }
    private val sloppy = setOf("スロップ", "たぶん", "念のため", "基本的に", "おそらく")
    private val slopCounts = mutableMapOf<String, Int>()

    fun run() {
        clock.scheduleAtFixedRate({ sweep() }, 1, 1, TimeUnit.SECONDS)
        try {
            while (true) {
                val connection = socket.accept()
                connection.tcpNoDelay = true
                val client = Client(connection, ::leave)
                synchronized(this) { clients += client }
                client.start { from, message -> synchronized(this) { handle(from, message) } }
            }
        } catch (_: java.net.SocketException) {
            // stop で閉じた
        }
    }

    fun stop() {
        socket.close()
        clock.shutdownNow()
        synchronized(this) { clients.toList() }.forEach { it.drop("サーバーを止めます") }
    }

    /** 黙っている人には声をかけ、それでも黙っていたら切る */
    private fun sweep() {
        val now = System.nanoTime()
        for (client in synchronized(this) { clients.toList() }) {
            val quiet = (now - client.lastHeard) / 1_000_000_000
            if (quiet > patience * 2 || (!client.registered && quiet > 30)) client.drop("返事がありません")
            else if (quiet > patience && !client.pinged) { client.pinged = true; client.send(Message("PING", listOf(name))) }
        }
    }

    private fun leave(client: Client, why: String) = synchronized(this) {
        if (!clients.remove(client)) return@synchronized
        passed -= client
        client.nick?.let { if (nicks[fold(it)] === client) nicks -= fold(it) }
        if (client.registered) neighbors(client).forEach { it.send(Message("QUIT", listOf(why), client.mask)) }
        for (channel in client.channels) remove(client, channel)
        client.channels.clear()
    }

    private fun remove(client: Client, channel: Channel) {
        channel.members -= client
        if (channel.members.isEmpty()) channels -= fold(channel.name)
    }

    private fun neighbors(client: Client) = client.channels.flatMapTo(linkedSetOf()) { it.members.keys }.apply { remove(client) }

    private fun Client.reply(code: Int, vararg args: String) = send(Message("%03d".format(code), listOf(nick ?: "*") + args, name))

    private val needs = mapOf("JOIN" to 1, "PART" to 1, "PRIVMSG" to 0, "NOTICE" to 0, "TOPIC" to 1, "KICK" to 2, "INVITE" to 2, "MODE" to 1, "WHOIS" to 1, "WHO" to 0, "USER" to 4, "PASS" to 1, "CAP" to 1, "USERHOST" to 1, "ISON" to 1)

    private fun handle(client: Client, message: Message) {
        val (command, args) = message
        if (client !in clients) return
        if (args.size < (needs[command] ?: 0)) return client.reply(461, command, "引数が足りません")
        when (command) {
            "CAP" -> return cap(client, args)
            "PASS" -> { if (client.registered) client.reply(462, "もう入っています") else if (args[0] == password) passed += client; return }
            "NICK" -> return nick(client, args.firstOrNull() ?: return client.reply(431, "名前がありません"))
            "USER" -> {
                if (client.registered) return client.reply(462, "もう入っています")
                client.user = args[0].filter { it > ' ' && it !in "@!*?:" }.take(10).ifEmpty { "slop" }
                client.realName = args[3]
                return register(client)
            }
            "PING" -> return client.send(Message("PONG", listOf(name) + args.take(1), name))
            "PONG" -> return
            "QUIT" -> { val why = "終了: " + (args.firstOrNull() ?: ""); client.drop(why); return }
        }
        if (!client.registered) return client.reply(451, "先に NICK と USER を送ってください")
        when (command) {
            "JOIN" -> if (args[0] == "0") client.channels.toList().forEach { part(client, it, "") } else args[0].split(',').zip(args.getOrElse(1) { "" }.split(',') + List(50) { "" }).forEach { (channel, key) -> join(client, channel, key) }
            "PART" -> args[0].split(',').forEach { name -> channel(client, name, member = true)?.let { part(client, it, args.getOrElse(1) { "" }) } }
            "PRIVMSG", "NOTICE" -> talk(client, command, args)
            "TOPIC" -> topic(client, args)
            "NAMES" -> args.firstOrNull()?.split(',')?.forEach { channels[fold(it)]?.let { channel -> names(client, channel) } ?: client.reply(366, it, "終わり") } ?: client.reply(366, "*", "終わり")
            "LIST" -> {
                channels.values.filter { !it.secret || client in it.members }.forEach { client.reply(322, it.name, it.members.size.toString(), it.topic ?: "") }
                client.reply(323, "終わり")
            }
            "KICK" -> kick(client, args)
            "INVITE" -> invite(client, args)
            "MODE" -> if (args[0].startsWith("#")) channelMode(client, args) else userMode(client, args)
            "WHO" -> who(client, args.firstOrNull() ?: "*")
            "WHOIS" -> whois(client, args.last())
            "AWAY" -> { client.away = args.firstOrNull()?.ifEmpty { null }; if (client.away == null) client.reply(305, "おかえりなさい") else client.reply(306, "席を外しました") }
            "USERHOST" -> client.reply(302, args.take(5).mapNotNull { nicks[fold(it)] }.joinToString(" ") { "${it.nick}=${if (it.away == null) "+" else "-"}${it.user}@${it.host}" })
            "ISON" -> client.reply(303, args.flatMap { it.split(' ') }.mapNotNull { nicks[fold(it)]?.nick }.joinToString(" "))
            "MOTD" -> motd(client)
            "VERSION" -> client.reply(351, "slopirc-1.0", name, "たぶん動きます")
            "TIME" -> client.reply(391, name, Instant.now().toString())
            else -> client.reply(421, command, "知らない命令です")
        }
    }

    private fun cap(client: Client, args: List<String>) {
        when (args[0].uppercase()) {
            "LS", "LIST" -> { client.negotiating = !client.registered; client.send(Message("CAP", listOf(client.nick ?: "*", args[0].uppercase(), ""), name)) }
            "REQ" -> { client.negotiating = !client.registered; client.send(Message("CAP", listOf(client.nick ?: "*", "NAK", args.getOrElse(1) { "" }), name)) }
            "END" -> { client.negotiating = false; register(client) }
        }
    }

    private fun nick(client: Client, wanted: String) {
        if (!Regex("[A-Za-z\\[\\]\\\\`_^{|}\\p{IsHan}\\p{IsHiragana}\\p{IsKatakana}ー][A-Za-z0-9\\[\\]\\\\`_^{|}\\-\\p{IsHan}\\p{IsHiragana}\\p{IsKatakana}ー]{0,29}").matches(wanted)) return client.reply(432, wanted.ifEmpty { "*" }, "その名前は使えません")
        val owner = nicks[fold(wanted)]
        if (owner != null && owner !== client) return client.reply(433, wanted, "その名前は、もう使われています")
        val before = client.mask
        client.nick?.let { nicks -= fold(it) }
        nicks[fold(wanted)] = client
        client.nick = wanted
        if (!client.registered) return register(client)
        (neighbors(client) + client).forEach { it.send(Message("NICK", listOf(wanted), before)) }
    }

    private fun register(client: Client) {
        if (client.registered || client.negotiating || client.nick == null || client.user == null) return
        if (password != null && client !in passed) { client.reply(464, "合言葉が違います"); return client.drop("合言葉が違います") }
        client.registered = true
        client.reply(1, "ようこそ、${client.mask}")
        client.reply(2, "ここは $name です")
        client.reply(3, "$started から動いています")
        client.reply(4, name, "slopirc-1.0", "i", "biklmnostv")
        client.reply(5, "CHANTYPES=#", "PREFIX=(ov)@+", "CHANMODES=b,k,l,imnst", "CASEMAPPING=rfc1459", "NICKLEN=30", "CHANNELLEN=50", "TOPICLEN=300", "NETWORK=slop", "使えるもの")
        client.reply(251, "${clients.count { it.registered }} 人、部屋は ${channels.size} つ")
        motd(client)
    }

    private fun motd(client: Client) {
        client.reply(375, "- $name からのお知らせ")
        listOf("スロップを話す場所です。", "#slop で「!slop」と言うと、誰がいちばんスロップか教えます。", "あとから来た人は「!さっき」と言うと、その前の話が読めます。").forEach { client.reply(372, "- $it") }
        client.reply(376, "おわり")
    }

    private fun channel(client: Client, wanted: String, member: Boolean = false, op: Boolean = false): Channel? {
        val channel = channels[fold(wanted)]
        when {
            channel == null -> client.reply(403, wanted, "その部屋はありません")
            member && client !in channel.members -> client.reply(442, channel.name, "その部屋にいません")
            op && !channel.isOp(client) -> client.reply(482, channel.name, "部屋の管理人ではありません")
            else -> return channel
        }
        return null
    }

    private fun join(client: Client, wanted: String, key: String) {
        if (!wanted.startsWith("#") || wanted.length !in 2..50 || wanted.any { it <= ' ' || it == '\u0007' }) return client.reply(403, wanted.ifEmpty { "*" }, "その名前の部屋は作れません")
        if (client.channels.size >= 50) return client.reply(405, wanted, "部屋に入りすぎです")
        val channel = channels[fold(wanted)]
        if (channel != null) {
            val invited = fold(channel.name) in client.invited
            when {
                client in channel.members -> return
                channel.isBanned(client) && !invited -> return client.reply(474, channel.name, "入室を断られています（+b）")
                channel.inviteOnly && !invited -> return client.reply(473, channel.name, "招待が要ります（+i）")
                channel.key != null && channel.key != key -> return client.reply(475, channel.name, "鍵が違います（+k）")
                channel.limit?.let { channel.members.size >= it } == true -> return client.reply(471, channel.name, "満員です（+l）")
            }
        }
        val room = channel ?: Channel(wanted).also { channels[fold(wanted)] = it }
        client.invited -= fold(room.name)
        room.members[client] = Channel.Seat(op = channel == null)
        client.channels += room
        room.send(Message("JOIN", listOf(room.name), client.mask))
        if (room.topic != null) showTopic(client, room)
        names(client, room)
    }

    private fun names(client: Client, channel: Channel) {
        val inside = client in channel.members
        if (inside || !channel.secret) channel.members.entries.filter { inside || !it.key.invisible }.map { it.value.mark + it.key.nick }.chunked(12).forEach { client.reply(353, if (channel.secret) "@" else "=", channel.name, it.joinToString(" ")) }
        client.reply(366, channel.name, "終わり")
    }

    private fun part(client: Client, channel: Channel, why: String) {
        channel.send(Message("PART", listOfNotNull(channel.name, why.ifEmpty { null }), client.mask))
        client.channels -= channel
        remove(client, channel)
    }

    private fun talk(client: Client, command: String, args: List<String>) {
        // NOTICE には、間違いの返事をしない決まり。返事どうしが永遠に続かないように
        val complain = { code: Int, rest: Array<String> -> if (command == "PRIVMSG") client.reply(code, *rest) }
        val target = args.getOrNull(0) ?: return complain(411, arrayOf("相手がありません"))
        val text = args.getOrNull(1)?.ifEmpty { null } ?: return complain(412, arrayOf("言うことがありません"))
        for (to in target.split(',').distinct().take(4)) {
            if (to.startsWith("#")) {
                val channel = channels[fold(to)]
                if (channel == null) { complain(403, arrayOf(to, "その部屋はありません")); continue }
                if (!channel.canSpeak(client)) { complain(404, arrayOf(channel.name, "ここでは話せません")); continue }
                channel.send(Message(command, listOf(channel.name, text), client.mask), except = client)
                if (command == "PRIVMSG") { slop(client, channel, text); before(client, channel, text) }
            } else {
                val person = nicks[fold(to)]?.takeIf { it.registered }
                if (person == null) { complain(401, arrayOf(to, "その人はいません")); continue }
                person.send(Message(command, listOf(person.nick!!, text), client.mask))
                person.away?.let { if (command == "PRIVMSG") client.reply(301, person.nick!!, it) }
            }
        }
    }

    /** スロップな言葉を数えておき、「!slop」と言われたら順位を出す */
    private fun slop(client: Client, channel: Channel, text: String) {
        val found = sloppy.sumOf { word -> text.windowed(word.length).count { it == word } }
        if (found > 0) slopCounts.merge(client.nick!!, found, Int::plus)
        if (text.trim() != "!slop") return
        val top = slopCounts.entries.sortedByDescending { it.value }.take(3)
        val words = if (top.isEmpty()) "まだ誰もスロップを言っていません" else top.withIndex().joinToString("、") { (i, entry) -> "${i + 1} 位 ${entry.key}（${entry.value} 回）" }
        channel.send(Message("NOTICE", listOf(channel.name, words), name))
    }

    /** 「!さっき」と言うと、その人にだけ、さっきまでの話を見せる。秘密の部屋と、招待や鍵のいる部屋の話は、覚えない */
    private fun before(client: Client, channel: Channel, text: String) {
        if (text.trim() == "!さっき") {
            if (channel.recent.isEmpty()) client.send(Message("NOTICE", listOf(channel.name, "覚えている話はありません"), name))
            channel.recent.forEach { client.send(Message("NOTICE", listOf(channel.name, it), name)) }
        } else if (channel.secret || channel.inviteOnly || channel.key != null) {
            channel.recent.clear()
        } else {
            channel.recent.addLast("${java.time.LocalTime.now().toString().take(5)} ${client.nick}: $text")
            if (channel.recent.size > 20) channel.recent.removeFirst()
        }
    }

    private fun showTopic(client: Client, channel: Channel) {
        val topic = channel.topic ?: return client.reply(331, channel.name, "話題はありません")
        client.reply(332, channel.name, topic)
        client.reply(333, channel.name, channel.topicBy, channel.topicAt.toString())
    }

    private fun topic(client: Client, args: List<String>) {
        val channel = channel(client, args[0], member = true) ?: return
        val topic = args.getOrNull(1) ?: return showTopic(client, channel)
        if (channel.topicLocked && !channel.isOp(client)) return client.reply(482, channel.name, "部屋の管理人ではありません")
        channel.topic = topic.take(300).ifEmpty { null }
        channel.topicBy = client.nick!!
        channel.topicAt = Instant.now().epochSecond
        channel.send(Message("TOPIC", listOf(channel.name, channel.topic ?: ""), client.mask))
    }

    private fun kick(client: Client, args: List<String>) {
        val channel = channel(client, args[0], member = true, op = true) ?: return
        val person = nicks[fold(args[1])]?.takeIf { it in channel.members } ?: return client.reply(441, args[1], channel.name, "その人は、この部屋にいません")
        channel.send(Message("KICK", listOf(channel.name, person.nick!!, args.getOrElse(2) { client.nick!! }), client.mask))
        person.channels -= channel
        remove(person, channel)
    }

    private fun invite(client: Client, args: List<String>) {
        val person = nicks[fold(args[0])] ?: return client.reply(401, args[0], "その人はいません")
        val channel = channel(client, args[1], member = true) ?: return
        if (channel.inviteOnly && !channel.isOp(client)) return client.reply(482, channel.name, "部屋の管理人ではありません")
        if (person in channel.members) return client.reply(443, person.nick!!, channel.name, "もう部屋にいます")
        person.invited += fold(channel.name)
        client.reply(341, person.nick!!, channel.name)
        person.send(Message("INVITE", listOf(person.nick!!, channel.name), client.mask))
    }

    private fun channelMode(client: Client, args: List<String>) {
        val channel = channel(client, args[0]) ?: return
        val modes = args.getOrNull(1) ?: return client.reply(324, channel.name, *channel.modes(client in channel.members).toTypedArray())
        val rest = ArrayDeque(args.drop(2))
        if (modes.trimStart('+') == "b" && rest.isEmpty()) {
            channel.bans.forEach { client.reply(367, channel.name, it) }
            return client.reply(368, channel.name, "終わり")
        }
        if (!channel.isOp(client)) return client.reply(482, channel.name, "部屋の管理人ではありません")
        var on = true
        val (done, values) = StringBuilder() to mutableListOf<String>()
        var sign = ' '
        fun note(mode: Char, value: String? = null) {
            val now = if (on) '+' else '-'
            if (now != sign) { done.append(now); sign = now }
            done.append(mode)
            value?.let { values += it }
        }
        for (mode in modes) when (mode) {
            '+' -> on = true
            '-' -> on = false
            'i' -> if (channel.inviteOnly != on) { channel.inviteOnly = on; note(mode) }
            'm' -> if (channel.moderated != on) { channel.moderated = on; note(mode) }
            'n' -> if (channel.closedToOutside != on) { channel.closedToOutside = on; note(mode) }
            's' -> if (channel.secret != on) { channel.secret = on; note(mode) }
            't' -> if (channel.topicLocked != on) { channel.topicLocked = on; note(mode) }
            'k' -> if (on) rest.removeFirstOrNull()?.filter { it > ' ' && it != ',' }?.ifEmpty { null }?.let { channel.key = it.take(23); note(mode, channel.key) } else if (channel.key != null) { rest.removeFirstOrNull(); channel.key = null; note(mode, "*") }
            'l' -> if (on) rest.removeFirstOrNull()?.toIntOrNull()?.takeIf { it > 0 }?.let { channel.limit = it; note(mode, it.toString()) } else if (channel.limit != null) { channel.limit = null; note(mode) }
            'o', 'v' -> {
                val who = rest.removeFirstOrNull() ?: continue
                val (person, seat) = channel.members.entries.find { fold(it.key.nick!!) == fold(who) } ?: run { client.reply(441, who, channel.name, "その人は、この部屋にいません"); null } ?: continue
                if (mode == 'o' && seat.op != on) { seat.op = on; note(mode, person.nick) }
                if (mode == 'v' && seat.voice != on) { seat.voice = on; note(mode, person.nick) }
            }
            'b' -> {
                val given = rest.removeFirstOrNull() ?: continue
                val mask = if ('!' in given || '@' in given) given else "$given!*@*"
                if (on && channel.bans.size < 50 && mask !in channel.bans) { channel.bans += mask; note(mode, mask) }
                if (!on && channel.bans.remove(mask)) note(mode, mask)
            }
            else -> client.reply(472, mode.toString(), "知らない設定です")
        }
        if (done.isNotEmpty()) channel.send(Message("MODE", listOf(channel.name, done.toString()) + values, client.mask))
    }

    private fun userMode(client: Client, args: List<String>) {
        if (fold(args[0]) != fold(client.nick!!)) return client.reply(502, "ほかの人の設定は変えられません")
        val modes = args.getOrNull(1) ?: return client.reply(221, if (client.invisible) "+i" else "+")
        val on = !modes.startsWith("-")
        if ('i' in modes && client.invisible != on) { client.invisible = on; client.send(Message("MODE", listOf(client.nick!!, if (on) "+i" else "-i"), client.mask)) }
    }

    private fun who(client: Client, mask: String) {
        val line = { person: Client, channel: String, mark: String -> client.reply(352, channel, person.user!!, person.host, name, person.nick!!, (if (person.away == null) "H" else "G") + mark, "0 ${person.realName}") }
        val channel = channels[fold(mask)]
        if (channel != null) { if (client in channel.members || !channel.secret) channel.members.forEach { (person, seat) -> line(person, channel.name, seat.mark) } } else {
            clients.filter { it.registered && (!it.invisible || it === client || fold(it.nick!!) == fold(mask)) && matches(mask, it.nick!!) }.forEach { line(it, "*", "") }
        }
        client.reply(315, mask, "終わり")
    }

    private fun whois(client: Client, wanted: String) {
        val person = nicks[fold(wanted)]?.takeIf { it.registered }
        if (person == null) client.reply(401, wanted, "その人はいません") else {
            val nick = person.nick!!
            client.reply(311, nick, person.user!!, person.host, "*", person.realName)
            person.channels.filter { !it.secret || client in it.members }.joinToString(" ") { it.members[person]!!.mark + it.name }.let { if (it.isNotEmpty()) client.reply(319, nick, it) }
            client.reply(312, nick, name, "slopirc")
            person.away?.let { client.reply(301, nick, it) }
        }
        client.reply(318, wanted, "終わり")
    }
}
