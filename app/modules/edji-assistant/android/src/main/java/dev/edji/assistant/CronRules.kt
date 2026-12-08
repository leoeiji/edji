package dev.edji.assistant

import java.time.ZonedDateTime

/**
 * Cron schedules of `time` routines, the native twin of `cron.ts`: the engine
 * has to plan the next alarm with the JS runtime closed. Five fields
 * (`min hour day-of-month month day-of-week`), local time, lists, ranges,
 * steps and month/weekday names. Day-of-month and day-of-week follow Vixie
 * cron: when both are restricted, either one matches. Pure, so it is tested
 * on the JVM.
 */
object CronRules {
    /** A schedule that fires more often than this a day is refused. */
    const val MAX_RUNS_PER_DAY = 24

    private val ALIASES = mapOf(
        "@hourly" to "0 * * * *", "@daily" to "0 0 * * *", "@midnight" to "0 0 * * *",
        "@weekly" to "0 0 * * 0", "@monthly" to "0 0 1 * *", "@yearly" to "0 0 1 1 *", "@annually" to "0 0 1 1 *",
    )
    private val MONTHS = listOf("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec")
    private val WEEKDAYS = listOf("sun", "mon", "tue", "wed", "thu", "fri", "sat")

    class Spec(
        val minutes: List<Int>,
        val hours: List<Int>,
        val days: Set<Int>,
        val months: Set<Int>,
        /** 0-6, Sunday = 0. */
        val weekdays: Set<Int>,
        val daysAny: Boolean,
        val weekdaysAny: Boolean,
    )

    /** The normalized expression (single spaces, no alias) or an error message in Portuguese. */
    fun normalize(input: String): String {
        val raw = input.trim().replace(Regex("\\s+"), " ")
        return ALIASES[raw.lowercase()] ?: raw
    }

    /** Throws [IllegalArgumentException] with a message for the person when the expression is wrong. */
    fun parse(input: String): Spec {
        val parts = normalize(input).split(" ")
        require(parts.size == 5 && parts[0].isNotEmpty()) { "A expressão cron precisa de 5 campos: minuto hora dia-do-mês mês dia-da-semana." }
        val minutes = field(parts[0], 0, 59, "minuto")
        val hours = field(parts[1], 0, 23, "hora")
        val days = field(parts[2], 1, 31, "dia do mês")
        val months = field(parts[3], 1, 12, "mês", MONTHS, 1)
        val weekdays = field(parts[4], 0, 7, "dia da semana", WEEKDAYS, 0, wildcardMax = 6).map { it % 7 }.toSet()
        require(minutes.size * hours.size <= MAX_RUNS_PER_DAY) { "Esse horário dispara mais de $MAX_RUNS_PER_DAY vezes por dia." }
        val spec = Spec(minutes, hours, days.toSet(), months.toSet(), weekdays, isAny(parts[2]), isAny(parts[4]))
        require(next(spec, ZonedDateTime.now()) != null) { "Essa expressão nunca chega a disparar." }
        return spec
    }

    private fun isAny(part: String) = part == "*" || part == "?" || part.startsWith("*/")

    private fun field(part: String, min: Int, max: Int, label: String, names: List<String> = emptyList(), nameBase: Int = 0, wildcardMax: Int = max): List<Int> {
        fun bad(what: String): Nothing = throw IllegalArgumentException("Campo $label inválido: $what")
        fun value(text: String?): Int {
            if (text.isNullOrEmpty()) bad("valor vazio")
            if (text.all { it.isDigit() }) return text.toInt()
            val i = if (text.length >= 3) names.indexOf(text.lowercase().take(3)) else -1
            if (i < 0) bad(text)
            return i + nameBase
        }
        val out = sortedSetOf<Int>()
        for (item in part.split(",")) {
            if (item.isEmpty()) bad("item vazio")
            val bits = item.split("/")
            if (bits.size > 2) bad(item)
            val step = if (bits.size == 2) (bits[1].takeIf { s -> s.isNotEmpty() && s.all { it.isDigit() } }?.toInt()?.takeIf { it >= 1 } ?: bad(item)) else 1
            val range = bits[0]
            val from: Int
            val to: Int
            if (range == "*" || range == "?") {
                from = min; to = wildcardMax
            } else {
                val ends = range.split("-")
                if (ends.size > 2) bad(item)
                from = value(ends[0])
                to = if (ends.size == 2) value(ends[1]) else if (bits.size == 2) max else from
                if (ends.size == 2 && from > to) bad(item)
            }
            if (from < min || to > max) bad("$item fora de $min-$max")
            var n = from
            while (n <= to) { out.add(n); n += step }
        }
        return out.toList()
    }

    private fun matchesDay(spec: Spec, day: ZonedDateTime): Boolean {
        if (day.monthValue !in spec.months) return false
        val byDate = day.dayOfMonth in spec.days
        val byWeekday = day.dayOfWeek.value % 7 in spec.weekdays
        if (!spec.daysAny && !spec.weekdaysAny) return byDate || byWeekday
        return (spec.daysAny || byDate) && (spec.weekdaysAny || byWeekday)
    }

    /** The first run strictly after [now], in [now]'s zone; null when none within about 8 years. */
    fun next(spec: Spec, now: ZonedDateTime): ZonedDateTime? {
        for (offset in 0 until 366 * 8) {
            val day = now.toLocalDate().plusDays(offset.toLong())
            val zoned = day.atStartOfDay(now.zone)
            if (!matchesDay(spec, zoned)) continue
            for (h in spec.hours) for (m in spec.minutes) {
                val candidate = day.atTime(h, m).atZone(now.zone)
                if (candidate.isAfter(now)) return candidate
            }
        }
        return null
    }

    fun next(expression: String, now: ZonedDateTime): ZonedDateTime? = next(parse(expression), now)
}
