package slopirc

import java.time.Instant

class Channel(val name: String) {
    class Seat(var op: Boolean = false, var voice: Boolean = false) {
        val mark get() = if (op) "@" else if (voice) "+" else ""
    }

    val members = linkedMapOf<Client, Seat>()
    var topic: String? = null
    var topicBy = ""
    var topicAt = 0L
    var key: String? = null
    var limit: Int? = null
    var inviteOnly = false
    var moderated = false
    var topicLocked = true
    var closedToOutside = true
    var secret = false
    val bans = mutableListOf<String>()
    /** さっきの話。最後の 20 個だけ覚えておく */
    val recent = ArrayDeque<Said>()
    var vote: Vote? = null
    var shiritori: Shiritori? = null

    fun isOp(client: Client) = members[client]?.op == true
    fun isBanned(client: Client) = bans.any { matches(it, client.mask) }
    /** 鍵も招待も要らず、秘密でもない部屋か。そうでない部屋のことは、覚えない */
    val open get() = !secret && !inviteOnly && key == null
    fun send(message: Message, except: Client? = null) = members.keys.forEach { if (it !== except) it.send(message) }

    fun canSpeak(client: Client): Boolean {
        val seat = members[client]
        if (seat?.op == true || seat?.voice == true) return true
        return !(moderated || (seat == null && closedToOutside) || isBanned(client))
    }

    fun modes(showKey: Boolean): List<String> {
        val flags = buildString {
            append('+')
            if (inviteOnly) append('i')
            if (moderated) append('m')
            if (closedToOutside) append('n')
            if (secret) append('s')
            if (topicLocked) append('t')
            if (key != null) append('k')
            if (limit != null) append('l')
        }
        return listOfNotNull(flags, key?.let { if (showKey) it else "*" }, limit?.toString())
    }
}

/** 部屋でだれかが言ったこと */
class Said(val at: Instant, val mask: String, val text: String)

/** 1 人 1 票。入れ直せる */
class Vote(val title: String, val choices: List<String>) {
    val votes = mutableMapOf<String, Int>()

    fun result(): List<String> = listOf("投票「$title」 ${votes.size} 票") + choices.mapIndexed { i, choice ->
        val count = votes.values.count { it == i }
        "!${i + 1} $choice ${"■".repeat(minOf(count, 20))} $count"
    }
}

/** しりとり。かなだけの言葉を、審判が見る */
class Shiritori {
    private val used = linkedSetOf<String>()
    private var last = 'り'
    var over = false
        private set

    /** 言われたことへの、審判のことば。しりとりではなさそうなら null */
    fun play(who: String, text: String): String? {
        if (!Regex("[ぁ-ゖァ-ヶー]{2,20}").matches(text)) return null
        val word = text.map { if (it in 'ァ'..'ヶ') it - 0x60 else it }.joinToString("")
        val (first, end) = big(word[0]) to big(word.trimEnd('ー').lastOrNull() ?: return null)
        return when {
            first != last -> "「$last」から始めてください"
            word in used -> "「$text」は、もう出ました"
            end == 'ん' -> { over = true; "「ん」が付きました。${who}さんの負けです。${used.size} 個続きました" }
            else -> { used += word; last = end; "${used.size} 個目「$text」。次は「$end」" }
        }
    }

    /** 小さい字は、大きい字として受ける */
    private fun big(c: Char): Char = "ぁぃぅぇぉっゃゅょゎ".indexOf(c).let { if (it < 0) c else "あいうえおつやゆよわ"[it] }
}
