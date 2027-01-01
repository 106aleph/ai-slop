package slopirc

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
    val recent = ArrayDeque<String>()

    fun isOp(client: Client) = members[client]?.op == true
    fun isBanned(client: Client) = bans.any { matches(it, client.mask) }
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
