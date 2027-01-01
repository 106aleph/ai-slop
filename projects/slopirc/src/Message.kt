package slopirc

/** 1 行分。「:誰から 命令 引数 :最後の引数」の形 */
data class Message(val command: String, val args: List<String> = emptyList(), val from: String? = null) {
    override fun toString(): String {
        val head = if (from == null) command else ":$from $command"
        if (args.isEmpty()) return head
        val last = args.last()
        val rest = args.dropLast(1).joinToString("") { " $it" }
        // 空だったり、空白や先頭の : があるものは、最後にだけ : を付けて置ける
        return head + rest + if (last.isEmpty() || ' ' in last || last.startsWith(":")) " :$last" else " $last"
    }

    companion object {
        /** 読めなければ null */
        fun parse(line: String): Message? {
            var rest = line.trimEnd('\r', '\n').trimStart(' ')
            if (rest.startsWith("@")) rest = rest.substringAfter(' ', "").trimStart(' ')
            var from: String? = null
            if (rest.startsWith(":")) {
                from = rest.drop(1).substringBefore(' ')
                rest = rest.substringAfter(' ', "").trimStart(' ')
            }
            val args = mutableListOf<String>()
            while (rest.isNotEmpty()) {
                if (args.isNotEmpty() && rest.startsWith(":")) {
                    args += rest.drop(1)
                    break
                }
                args += rest.substringBefore(' ')
                rest = rest.substringAfter(' ', "").trimStart(' ')
            }
            val command = args.removeFirstOrNull()?.takeIf { it.isNotEmpty() } ?: return null
            return Message(command.uppercase(), args, from)
        }
    }
}

/** 名前の大文字と小文字は区別しない。昔の北欧のキーボードの名残で、{}|^ は []\~ の小文字ということになっている */
fun fold(name: String): String = name.lowercase().map { c -> when (c) { '[' -> '{'; ']' -> '}'; '\\' -> '|'; '~' -> '^'; else -> c } }.joinToString("")

/** * は何文字でも、? は 1 文字 */
fun matches(pattern: String, text: String): Boolean {
    val (p, t) = fold(pattern) to fold(text)
    var (i, j) = 0 to 0
    var (star, mark) = -1 to 0
    while (j < t.length) {
        when {
            i < p.length && p[i] == '*' -> { star = i++; mark = j }
            i < p.length && (p[i] == '?' || p[i] == t[j]) -> { i++; j++ }
            star >= 0 -> { i = star + 1; j = ++mark }
            else -> return false
        }
    }
    return p.drop(i).all { it == '*' }
}
