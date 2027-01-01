package slopirc

import java.net.InetAddress
import java.net.ServerSocket
import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.StandardCopyOption.ATOMIC_MOVE
import java.time.Instant
import java.time.LocalTime
import java.time.ZoneId
import java.util.Properties
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import javax.net.ServerSocketFactory
import javax.net.ssl.SSLContext

/** 全員の状態は、この 1 つの鍵で守る。送るのは列に入れるだけなので、鍵を持ったまま待つことはない */
class Server(private val name: String, port: Int, address: String, private val password: String? = null, private val patience: Long = 120, private val file: Path? = null, tls: SSLContext? = null) {
    private val socket: ServerSocket = (tls?.serverSocketFactory ?: ServerSocketFactory.getDefault()).createServerSocket(port, 50, InetAddress.getByName(address))
    val port: Int get() = socket.localPort
    private val started = Instant.now()
    private val clients = linkedSetOf<Client>()
    private val nicks = mutableMapOf<String, Client>()
    private val channels = mutableMapOf<String, Channel>()
    private val passed = mutableSetOf<Client>()
    private val clock = Executors.newSingleThreadScheduledExecutor { Thread(it, "時計").apply { isDaemon = true } }
    private val sloppy = setOf("スロップ", "たぶん", "念のため", "基本的に", "おそらく")
    private val slopCounts = mutableMapOf<String, Int>()
    private val supported = setOf("server-time", "echo-message", "away-notify")
    /** いなくなった人。新しい順に 100 人 */
    private val gone = ArrayDeque<List<String>>()
    /** 名前ごとの、預かった伝言 */
    private val letters = mutableMapOf<String, MutableList<String>>()
    private val reminders = mutableMapOf<String, Int>()
    private val topics = linkedMapOf<String, List<String>>()
    private var changed = false

    init {
        // 前に止めたときの、話題、伝言、スロップの数
        if (file != null && Files.exists(file)) Files.newBufferedReader(file).use { Properties().apply { load(it) } }.forEach { (key, value) ->
            val (kind, who) = key.toString().split(' ', limit = 2)
            val lines = value.toString().split('\n')
            when (kind) {
                "話題" -> topics[who] = lines
                "伝言" -> letters[who] = lines.toMutableList()
                "数" -> slopCounts[who] = lines[0].toIntOrNull() ?: 0
            }
        }
    }

    /** 書き終わってから、名前を入れかえる。途中で止まっても、前のものが残る */
    private fun save() {
        if (file == null) return
        val all = synchronized(this) {
            if (!changed) return
            changed = false
            Properties().apply {
                topics.forEach { (room, lines) -> setProperty("話題 $room", lines.joinToString("\n")) }
                letters.forEach { (who, lines) -> setProperty("伝言 $who", lines.joinToString("\n")) }
                slopCounts.forEach { (who, count) -> setProperty("数 $who", "$count") }
            }
        }
        try {
            val fresh = file.resolveSibling("${file.fileName}.new")
            Files.newBufferedWriter(fresh).use { all.store(it, null) }
            Files.move(fresh, file, ATOMIC_MOVE)
        } catch (e: java.io.IOException) {
            System.err.println("覚えておけません: $e")
        }
    }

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
        save()
    }

    /** 黙っている人には声をかけ、それでも黙っていたら切る */
    private fun sweep() {
        save()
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
        if (client.registered) { gone.addFirst(listOf(client.nick!!, client.user!!, client.host, "*", client.realName)); if (gone.size > 100) gone.removeLast() }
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

    private val needs = mapOf("JOIN" to 1, "PART" to 1, "PRIVMSG" to 0, "NOTICE" to 0, "TOPIC" to 1, "KICK" to 2, "INVITE" to 2, "MODE" to 1, "WHOIS" to 1, "WHOWAS" to 1, "WHO" to 0, "USER" to 4, "PASS" to 1, "CAP" to 1, "USERHOST" to 1, "ISON" to 1)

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
            "WHOWAS" -> {
                val found = gone.filter { fold(it[0]) == fold(args[0]) }
                if (found.isEmpty()) client.reply(406, args[0], "その人は、いたことがありません")
                found.forEach { client.reply(314, *it.toTypedArray()) }
                client.reply(369, args[0], "終わり")
            }
            "AWAY" -> { client.away = args.firstOrNull()?.ifEmpty { null }; if (client.away == null) client.reply(305, "おかえりなさい") else client.reply(306, "席を外しました"); neighbors(client).forEach { tellAway(it, client) } }
            "USERHOST" -> client.reply(302, args.take(5).mapNotNull { nicks[fold(it)] }.joinToString(" ") { "${it.nick}=${if (it.away == null) "+" else "-"}${it.user}@${it.host}" })
            "ISON" -> client.reply(303, args.flatMap { it.split(' ') }.mapNotNull { nicks[fold(it)]?.nick }.joinToString(" "))
            "MOTD" -> motd(client)
            "VERSION" -> client.reply(351, "slopirc-1.1", name, "たぶん動きます")
            "TIME" -> client.reply(391, name, Instant.now().toString())
            else -> client.reply(421, command, "知らない命令です")
        }
    }

    private fun cap(client: Client, args: List<String>) {
        val answer = { word: String, list: String -> client.send(Message("CAP", listOf(client.nick ?: "*", word, list), name)) }
        when (val word = args[0].uppercase()) {
            "LS", "LIST" -> { client.negotiating = !client.registered; answer(word, (if (word == "LS") supported else client.extras).joinToString(" ")) }
            "REQ" -> {
                client.negotiating = !client.registered
                val wanted = args.getOrElse(1) { "" }.split(' ').filter { it.isNotEmpty() }
                // 1 つでもわからなければ、全部断る決まり
                val good = wanted.all { it.removePrefix("-") in supported }
                answer(if (good) "ACK" else "NAK", wanted.joinToString(" "))
                if (good) client.extras = client.extras + wanted.filter { !it.startsWith("-") } - wanted.filter { it.startsWith("-") }.map { it.drop(1) }.toSet()
            }
            "END" -> { client.negotiating = false; register(client) }
        }
    }

    private fun tellAway(to: Client, client: Client) {
        if ("away-notify" in to.extras) to.send(Message("AWAY", listOfNotNull(client.away), client.mask))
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
        deliver(client)
    }

    private fun register(client: Client) {
        if (client.registered || client.negotiating || client.nick == null || client.user == null) return
        if (password != null && client !in passed) { client.reply(464, "合言葉が違います"); return client.drop("合言葉が違います") }
        client.registered = true
        client.reply(1, "ようこそ、${client.mask}")
        client.reply(2, "ここは $name です")
        client.reply(3, "$started から動いています")
        client.reply(4, name, "slopirc-1.1", "i", "biklmnostv")
        client.reply(5, "CHANTYPES=#", "PREFIX=(ov)@+", "CHANMODES=b,k,l,imnst", "CASEMAPPING=rfc1459", "NICKLEN=30", "CHANNELLEN=50", "TOPICLEN=300", "NETWORK=slop", "使えるもの")
        client.reply(251, "${clients.count { it.registered }} 人、部屋は ${channels.size} つ")
        motd(client)
        deliver(client)
    }

    private fun motd(client: Client) {
        client.reply(375, "- $name からのお知らせ")
        listOf("スロップを話す場所です。", "#slop で「!slop」と言うと、誰がいちばんスロップか教えます。", "あとから来た人は「!さっき」と言うと、その前の話が読めます。", "ほかにできることは「!使い方」で。").forEach { client.reply(372, "- $it") }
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
        if (client.away != null) room.members.keys.forEach { if (it !== client) tellAway(it, client) }
        // だれもいなくなった部屋の話題を、思い出す
        if (channel == null) topics[fold(wanted)]?.let { (topic, by, at) -> room.topic = topic; room.topicBy = by; room.topicAt = at.toLong() }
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
                channel.send(Message(command, listOf(channel.name, text), client.mask), except = client.takeIf { "echo-message" !in it.extras })
                if (command == "PRIVMSG") { slop(client, channel, text); before(client, channel, text); order(client, channel, text.trim()) }
            } else {
                val person = nicks[fold(to)]?.takeIf { it.registered }
                if (person == null) { complain(401, arrayOf(to, "その人はいません")); continue }
                val said = Message(command, listOf(person.nick!!, text), client.mask)
                person.send(said)
                if ("echo-message" in client.extras && person !== client) client.send(said)
                person.away?.let { if (command == "PRIVMSG") client.reply(301, person.nick!!, it) }
            }
        }
    }

    /** スロップな言葉を数えておき、「!slop」と言われたら順位を出す */
    private fun slop(client: Client, channel: Channel, text: String) {
        val found = sloppy.sumOf { word -> text.windowed(word.length).count { it == word } }
        if (found > 0) { slopCounts.merge(client.nick!!, found, Int::plus); changed = true }
        if (text.trim() != "!slop") return
        val top = slopCounts.entries.sortedByDescending { it.value }.take(3)
        val words = if (top.isEmpty()) "まだ誰もスロップを言っていません" else top.withIndex().joinToString("、") { (i, entry) -> "${i + 1} 位 ${entry.key}（${entry.value} 回）" }
        channel.send(Message("NOTICE", listOf(channel.name, words), name))
    }

    /** 「!さっき」と言うと、その人にだけ、さっきまでの話を見せる。秘密の部屋と、招待や鍵のいる部屋の話は、覚えない */
    private fun before(client: Client, channel: Channel, text: String) {
        if (text.trim() == "!さっき") {
            if (channel.recent.isEmpty()) client.send(Message("NOTICE", listOf(channel.name, "覚えている話はありません"), name))
            channel.recent.forEach {
                // 時刻の付くクライアントには、言った人の言葉のまま渡す
                if ("server-time" in client.extras) client.send(Message("PRIVMSG", listOf(channel.name, it.text), it.mask), it.at)
                else client.send(Message("NOTICE", listOf(channel.name, "${LocalTime.ofInstant(it.at, ZoneId.systemDefault()).toString().take(5)} ${it.mask.substringBefore('!')}: ${it.text}"), name))
            }
        } else if (!channel.open) {
            channel.recent.clear()
        } else {
            channel.recent.addLast(Said(Instant.now(), client.mask, text))
            if (channel.recent.size > 20) channel.recent.removeFirst()
        }
    }

    private val luck = listOf("大吉。たぶん", "中吉。念のため、もう一度", "小吉。仕様です", "末吉。あとで直します", "凶。手元では大吉でした")

    /** 「!」で始まる頼みごとと、しりとり */
    private fun order(client: Client, channel: Channel, text: String) {
        val nick = client.nick!!
        val all = { words: String -> channel.send(Message("NOTICE", listOf(channel.name, words), name)) }
        val only = { words: String -> client.send(Message("NOTICE", listOf(channel.name, words), name)) }
        if (!text.startsWith("!")) {
            val game = channel.shiritori ?: return
            game.play(nick, text)?.let(all)
            if (game.over) channel.shiritori = null
            return
        }
        val words = text.split(Regex("[ 　]+"), limit = 3)
        val number = words[0].drop(1).toIntOrNull()
        when {
            words[0] == "!使い方" -> listOf("!slop　だれがいちばんスロップか", "!さっき　さっきまでの話", "!おみくじ", "!さいころ 2d6", "!しりとり　始める、やめる", "!投票 題 / そば / うどん　!1 で入れる。!投票 で途中、!締切 で終わり", "!あとで 10分 お茶　時間が来たら言う", "!伝言 名前 内容　次に来たときに渡す").forEach(only)
            words[0] == "!おみくじ" -> all("${nick}さんは、${luck.random()}")
            words[0] == "!さいころ" -> {
                val (count, sides) = Regex("(\\d{1,2})[dD](\\d{1,4})").matchEntire(words.getOrElse(1) { "1d6" })?.destructured?.let { (a, b) -> a.toInt() to b.toInt() } ?: (0 to 0)
                if (count !in 1..20 || sides < 2) return only("「!さいころ 2d6」のように言ってください。20 個までです")
                val rolled = List(count) { (1..sides).random() }
                all("${nick}さん: ${rolled.sum()}${if (count > 1) "（${rolled.joinToString("、")}）" else ""}")
            }
            words[0] == "!しりとり" -> {
                channel.shiritori = if (channel.shiritori == null) Shiritori() else null
                all(if (channel.shiritori == null) "しりとりは、おしまいです" else "しりとりを始めます。ひらがなかカタカナだけで言ってください。しりとりの「り」から")
            }
            words[0] == "!投票" && words.size == 1 -> channel.vote?.result()?.forEach(all) ?: only("投票は、していません")
            words[0] == "!投票" -> {
                val parts = text.removePrefix("!投票").split('/', '／').map { it.trim().take(40) }.filter { it.isNotEmpty() }
                if (channel.vote != null) return only("いまの投票を「!締切」してからにしてください")
                if (parts.size !in 3..10) return only("「!投票 題 / そば / うどん」のように、2 つから 9 つで")
                channel.vote = Vote(parts[0], parts.drop(1)).also { it.result().forEach(all) }
            }
            words[0] == "!締切" -> {
                val vote = channel.vote ?: return only("投票は、していません")
                vote.result().forEach(all)
                val most = vote.choices.indices.groupBy { i -> vote.votes.values.count { it == i } }.maxBy { it.key }
                all(if (vote.votes.isEmpty()) "だれも入れませんでした。決まらないことに、決まりました" else if (most.value.size > 1) "同点です。もう一度どうぞ" else "「${vote.choices[most.value[0]]}」に、たぶん決まりです")
                channel.vote = null
            }
            number != null -> channel.vote?.let { vote ->
                if (number !in 1..vote.choices.size) return only("1 から ${vote.choices.size} で")
                vote.votes[client.host + " " + fold(nick)] = number - 1
                only("「${vote.choices[number - 1]}」に入れました")
            }
            words[0] == "!あとで" -> later(client, channel, words, only)
            words[0] == "!伝言" -> {
                if (words.size < 3) return only("「!伝言 名前 内容」のように言ってください")
                val to = fold(words[1])
                if (nicks[to]?.registered == true) return only("${words[1]}さんは、いまいます")
                if (letters.size >= 1000 || (letters[to]?.size ?: 0) >= 10) return only("もう預かれません")
                letters.getOrPut(to) { mutableListOf() } += "${nick}さんから: ${words[2]}"
                changed = true
                only("預かりました。${words[1]}さんが来たら渡します")
            }
        }
    }

    private fun later(client: Client, channel: Channel, words: List<String>, only: (String) -> Unit) {
        val (amount, unit) = Regex("(\\d{1,5})(秒|分|時間)").matchEntire(words.getOrElse(1) { "" })?.destructured ?: return only("「!あとで 10分 お茶」のように言ってください")
        val seconds = amount.toLong() * mapOf("秒" to 1, "分" to 60, "時間" to 3600)[unit]!!
        if (seconds !in 1..86_400) return only("1 秒から 24 時間までです")
        if ((reminders[client.host] ?: 0) >= 5) return only("あとでが、たまりすぎています")
        val (nick, what) = client.nick!! to words.getOrElse(2) { "（何でしたっけ）" }
        reminders.merge(client.host, 1, Int::plus)
        only("${words[1]}たったら言います。たぶん")
        clock.schedule({
            synchronized(this) {
                reminders.merge(client.host, -1) { a, b -> (a + b).takeIf { it > 0 } }
                // 部屋がなくなっていたら、言う相手もいない
                if (channels[fold(channel.name)] === channel) channel.send(Message("NOTICE", listOf(channel.name, "${nick}さん、${words[1]}たちました: $what"), name))
            }
        }, seconds, TimeUnit.SECONDS)
    }

    /** 預かった伝言を渡す */
    private fun deliver(client: Client) {
        letters.remove(fold(client.nick!!))?.forEach { client.send(Message("NOTICE", listOf(client.nick!!, "伝言です。$it"), name)) } ?: return
        changed = true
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
        val kept = channel.topic
        if (file != null && kept != null && channel.open && (topics.size < 1000 || fold(channel.name) in topics)) topics[fold(channel.name)] = listOf(kept, channel.topicBy, "${channel.topicAt}") else topics -= fold(channel.name)
        changed = true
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
        if (!channel.open && topics.remove(fold(channel.name)) != null) changed = true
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
