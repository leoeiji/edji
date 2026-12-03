package dev.edji.assistant

/** A device signal with a stable source ID and an occurrence time, not a processing time. */
internal data class DepartureSignal(
    val id: String,
    val occurredAtMs: Long,
    val kind: Kind,
    val entityId: String,
) {
    enum class Kind { PLACE_EXIT, PLACE_ENTER, BLUETOOTH_CONNECTED }
}

/** The pair of source IDs is the identity of the episode across replays. */
internal data class CarDeparture(val homeExit: DepartureSignal, val carConnection: DepartureSignal)

/**
 * Correlates a bounded local snapshot. Input can arrive out of order; replaying the
 * same snapshot produces the same episodes. The caller owns capture and persistence.
 */
internal class CarDepartureCorrelator(
    private val homeId: String,
    private val carAddress: String,
    private val windowMs: Long = 5 * 60_000L,
) {
    init {
        require(windowMs > 0)
    }

    fun correlate(signals: Iterable<DepartureSignal>): List<CarDeparture> {
        val relevant = signals.asSequence()
            .filter { signal ->
                when (signal.kind) {
                    DepartureSignal.Kind.BLUETOOTH_CONNECTED -> signal.entityId.equals(carAddress, ignoreCase = true)
                    DepartureSignal.Kind.PLACE_ENTER, DepartureSignal.Kind.PLACE_EXIT -> signal.entityId == homeId
                }
            }
            // On a tie, a home entry cancels a home exit before a connection can match it.
            .sortedWith(compareBy({ it.occurredAtMs }, { it.kind }, { it.id }))
            .distinctBy { it.id }

        val episodes = mutableListOf<CarDeparture>()
        var exit: DepartureSignal? = null
        var matchedSinceHomeEntry = false
        for (signal in relevant) {
            when (signal.kind) {
                DepartureSignal.Kind.PLACE_EXIT -> {
                    val pending = exit
                    if (!matchedSinceHomeEntry &&
                        (pending == null || signal.occurredAtMs - pending.occurredAtMs > windowMs)
                    ) {
                        exit = signal
                    }
                }
                DepartureSignal.Kind.PLACE_ENTER -> {
                    exit = null
                    matchedSinceHomeEntry = false
                }
                DepartureSignal.Kind.BLUETOOTH_CONNECTED -> {
                    val pending = exit ?: continue
                    if (signal.occurredAtMs - pending.occurredAtMs in 1..windowMs) {
                        episodes += CarDeparture(pending, signal)
                        exit = null
                        matchedSinceHomeEntry = true
                    }
                }
            }
        }
        return episodes
    }
}
