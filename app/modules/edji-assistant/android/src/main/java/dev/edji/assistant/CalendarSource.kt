package dev.edji.assistant

import android.Manifest
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.provider.CalendarContract
import android.provider.CalendarContract.Attendees
import android.provider.CalendarContract.Calendars
import android.provider.CalendarContract.Events
import android.provider.CalendarContract.Instances
import android.provider.CalendarContract.Reminders
import org.json.JSONArray
import org.json.JSONObject
import java.util.TimeZone

/**
 * The phone's calendar (ADR 0019 and 0020), on the device. Reading needs
 * "Agenda" (`READ_CALENDAR`): only events not declined, of visible calendars;
 * whoever hides a calendar in the calendar app hides it from the Edji too.
 * Writing needs `WRITE_CALENDAR` and goes through the provider, so the
 * account syncs it like any calendar app's change. Account addresses and
 * guest emails never leave this object: JS gets labels and counts.
 */
object CalendarSource {

    private const val MAX_EVENTS = 100
    /** Enough for a search over 90 days. */
    const val MAX_SEARCH_EVENTS = 500

    fun canRead(context: Context) = DevicePermissions.has(context, Manifest.permission.READ_CALENDAR)

    fun canWrite(context: Context) = canRead(context) && DevicePermissions.has(context, Manifest.permission.WRITE_CALENDAR)

    fun read(context: Context, from: Long, to: Long, max: Int = MAX_EVENTS): List<CalendarEvent> {
        if (!canRead(context)) return emptyList()
        val uri = Instances.CONTENT_URI.buildUpon().also {
            ContentUris.appendId(it, from)
            ContentUris.appendId(it, to)
        }.build()
        val columns = arrayOf(
            Instances.EVENT_ID,
            Instances.TITLE,
            Instances.BEGIN,
            Instances.END,
            Instances.ALL_DAY,
            Instances.EVENT_LOCATION,
            Instances.CALENDAR_ID,
            Instances.CALENDAR_DISPLAY_NAME,
            Instances.RRULE,
            Instances.ORGANIZER,
            Instances.OWNER_ACCOUNT,
            Instances.CALENDAR_ACCESS_LEVEL,
        )
        val where = "${Instances.VISIBLE} = 1 AND ${Instances.SELF_ATTENDEE_STATUS} != ${Attendees.ATTENDEE_STATUS_DECLINED}"
        return try {
            val rows = context.contentResolver.query(uri, columns, where, null, "${Instances.BEGIN} ASC")?.use { c ->
                buildList {
                    while (c.moveToNext() && size < max) {
                        add(
                            Row(
                                CalendarEvent(
                                    id = c.getLong(0),
                                    title = c.getString(1)?.take(200).orEmpty().ifBlank { "Evento sem título" },
                                    begin = c.getLong(2),
                                    end = c.getLong(3),
                                    allDay = c.getInt(4) == 1,
                                    location = c.getString(5)?.take(200)?.ifBlank { null },
                                    calendarId = c.getLong(6),
                                    calendarName = c.getString(7).orEmpty().take(100),
                                    recurring = !c.getString(8).isNullOrBlank(),
                                    organizer = CalendarRules.isOrganizer(c.getString(9), c.getString(10)),
                                    writable = c.getInt(11) >= Calendars.CAL_ACCESS_CONTRIBUTOR,
                                ),
                                c.getString(10),
                            ),
                        )
                    }
                }
            }.orEmpty()
            val guests = guestCounts(context, rows)
            rows.map { it.event.copy(guests = guests[it.event.id] ?: 0) }
        } catch (e: Exception) {
            AssistantLog.log("agenda: leitura falhou: ${e.javaClass.simpleName}")
            emptyList()
        }
    }

    private class Row(val event: CalendarEvent, val owner: String?)

    /** Guests per event, in one query; emails are compared here and dropped. */
    private fun guestCounts(context: Context, rows: List<Row>): Map<Long, Int> {
        if (rows.isEmpty()) return emptyMap()
        val owners = rows.associate { it.event.id to it.owner }
        val ids = owners.keys.joinToString(",")
        val attendees = mutableMapOf<Long, MutableList<Pair<String?, Boolean>>>()
        context.contentResolver.query(
            Attendees.CONTENT_URI,
            arrayOf(Attendees.EVENT_ID, Attendees.ATTENDEE_EMAIL, Attendees.ATTENDEE_RELATIONSHIP),
            "${Attendees.EVENT_ID} IN ($ids)",
            null,
            null,
        )?.use { c ->
            while (c.moveToNext()) {
                attendees.getOrPut(c.getLong(0)) { mutableListOf() }.add(c.getString(1) to (c.getInt(2) == Attendees.RELATIONSHIP_ORGANIZER))
            }
        }
        return attendees.mapValues { (id, list) -> CalendarRules.guestCount(list, owners[id]) }
    }

    /** One instance by its event id and begin, or null when it is gone (or hidden). */
    fun instance(context: Context, eventId: Long, begin: Long): CalendarEvent? =
        read(context, begin - 1, begin + 1, MAX_SEARCH_EVENTS).firstOrNull { it.id == eventId && it.begin == begin }

    /** The visible calendars, without account addresses. */
    fun calendars(context: Context): List<DeviceCalendar> {
        if (!canRead(context)) return emptyList()
        val columns = arrayOf(Calendars._ID, Calendars.CALENDAR_DISPLAY_NAME, Calendars.ACCOUNT_TYPE, Calendars.CALENDAR_ACCESS_LEVEL, Calendars.IS_PRIMARY)
        return try {
            context.contentResolver.query(Calendars.CONTENT_URI, columns, "${Calendars.VISIBLE} = 1", null, "${Calendars._ID} ASC")?.use { c ->
                buildList {
                    while (c.moveToNext()) {
                        add(
                            DeviceCalendar(
                                id = c.getLong(0),
                                name = c.getString(1).orEmpty().take(100).ifBlank { "Agenda" },
                                account = CalendarRules.accountLabel(c.getString(2)),
                                writable = c.getInt(3) >= Calendars.CAL_ACCESS_CONTRIBUTOR,
                                primary = c.getInt(4) == 1,
                            ),
                        )
                    }
                }
            }.orEmpty()
        } catch (e: Exception) {
            AssistantLog.log("agenda: leitura das agendas falhou: ${e.javaClass.simpleName}")
            emptyList()
        }
    }

    // --- Writing (ADR 0020) ---

    /**
     * A new event in [calendarId] (or the default calendar). All-day events
     * come at UTC midnight ([CalendarRules.allDayBounds]). Returns its id.
     */
    fun insert(context: Context, calendarId: Long?, title: String, begin: Long, end: Long, allDay: Boolean, location: String?, rrule: String? = null): Long {
        requireWrite(context)
        val calendar = calendarId ?: CalendarRules.defaultCalendar(calendars(context))?.id ?: error("Nenhuma agenda aceita eventos novos.")
        val values = ContentValues().apply {
            put(Events.CALENDAR_ID, calendar)
            put(Events.TITLE, title)
            put(Events.DTSTART, begin)
            // A repeating event takes RRULE + DURATION and no DTEND (provider rule).
            if (rrule.isNullOrBlank()) put(Events.DTEND, end) else {
                put(Events.RRULE, rrule)
                put(Events.DURATION, CalendarRules.recurringDuration(end - begin, allDay))
            }
            put(Events.ALL_DAY, if (allDay) 1 else 0)
            put(Events.EVENT_TIMEZONE, if (allDay) "UTC" else TimeZone.getDefault().id)
            if (!location.isNullOrBlank()) put(Events.EVENT_LOCATION, location)
        }
        val uri = context.contentResolver.insert(Events.CONTENT_URI, values) ?: error("A agenda não aceitou o evento.")
        return ContentUris.parseId(uri)
    }

    private val SNAPSHOT_COLUMNS = arrayOf(
        Events.CALENDAR_ID, Events.TITLE, Events.DTSTART, Events.DTEND, Events.DURATION, Events.EVENT_TIMEZONE, Events.EVENT_END_TIMEZONE,
        Events.ALL_DAY, Events.EVENT_LOCATION, Events.DESCRIPTION, Events.RRULE, Events.RDATE, Events.EXRULE, Events.EXDATE,
        Events.AVAILABILITY, Events.ACCESS_LEVEL, Events.HAS_ALARM, Events.STATUS,
    )

    /**
     * Everything needed to put an event back as it was: its fields and
     * reminders, as JSON. Kept only on the device, 24 h, for the undo.
     */
    fun snapshot(context: Context, eventId: Long): String {
        requireWrite(context)
        val out = JSONObject()
        context.contentResolver.query(ContentUris.withAppendedId(Events.CONTENT_URI, eventId), SNAPSHOT_COLUMNS, null, null, null)?.use { c ->
            if (!c.moveToFirst()) error("Evento não encontrado.")
            for ((i, name) in SNAPSHOT_COLUMNS.withIndex()) {
                when {
                    c.isNull(i) -> Unit
                    c.getType(i) == android.database.Cursor.FIELD_TYPE_INTEGER -> out.put(name, c.getLong(i))
                    else -> out.put(name, c.getString(i))
                }
            }
        } ?: error("Evento não encontrado.")
        val reminders = JSONArray()
        context.contentResolver.query(Reminders.CONTENT_URI, arrayOf(Reminders.MINUTES, Reminders.METHOD), "${Reminders.EVENT_ID} = ?", arrayOf(eventId.toString()), null)?.use { c ->
            while (c.moveToNext()) reminders.put(JSONObject().put("minutes", c.getInt(0)).put("method", c.getInt(1)))
        }
        return out.put("reminders", reminders).toString()
    }

    /** Puts a deleted event back from its [snapshot]; a new id, the same event. */
    fun restore(context: Context, snapshot: String): Long {
        requireWrite(context)
        val json = JSONObject(snapshot)
        val values = ContentValues()
        for (name in SNAPSHOT_COLUMNS) {
            if (!json.has(name) || name == Events.STATUS) continue
            when (val v = json.get(name)) {
                is Number -> values.put(name, v.toLong())
                else -> values.put(name, v.toString())
            }
        }
        // A series is stored with a duration, a single event with an end; the provider refuses both.
        if (values.containsKey(Events.RRULE)) values.remove(Events.DTEND) else values.remove(Events.DURATION)
        val uri = context.contentResolver.insert(Events.CONTENT_URI, values) ?: error("A agenda não aceitou o evento de volta.")
        val id = ContentUris.parseId(uri)
        val reminders = json.optJSONArray("reminders") ?: JSONArray()
        for (i in 0 until reminders.length()) {
            val r = reminders.getJSONObject(i)
            context.contentResolver.insert(
                Reminders.CONTENT_URI,
                ContentValues().apply {
                    put(Reminders.EVENT_ID, id)
                    put(Reminders.MINUTES, r.getInt("minutes"))
                    put(Reminders.METHOD, r.getInt("method"))
                },
            )
        }
        return id
    }

    /**
     * Moves an event. A single event gets the new times. A series: `all`
     * shifts the whole series by the same amount and takes the new length;
     * `this` adds an exception for that instance. Returns the exception's id,
     * or null when the event itself changed.
     */
    fun move(context: Context, eventId: Long, instanceBegin: Long, newBegin: Long, newEnd: Long, onlyThis: Boolean): Long? {
        requireWrite(context)
        val series = seriesStart(context, eventId)
        val uri = ContentUris.withAppendedId(Events.CONTENT_URI, eventId)
        return when {
            series == null -> {
                update(context, uri, ContentValues().apply {
                    put(Events.DTSTART, newBegin)
                    put(Events.DTEND, newEnd)
                })
                null
            }
            onlyThis -> exception(context, eventId, instanceBegin, ContentValues().apply {
                put(Events.DTSTART, newBegin)
                put(Events.DTEND, newEnd)
                put(Events.STATUS, Events.STATUS_CONFIRMED)
            })
            else -> {
                update(context, uri, ContentValues().apply {
                    put(Events.DTSTART, series + (newBegin - instanceBegin))
                    put(Events.DURATION, CalendarRules.duration(newEnd - newBegin))
                })
                null
            }
        }
    }

    /** Cancels an event: deletes it (or the whole series), or, with [onlyThis] on a series, cancels that instance. Returns the exception's id, if any. */
    fun cancel(context: Context, eventId: Long, instanceBegin: Long, onlyThis: Boolean): Long? {
        requireWrite(context)
        if (onlyThis && seriesStart(context, eventId) != null) {
            return exception(context, eventId, instanceBegin, ContentValues().apply { put(Events.STATUS, Events.STATUS_CANCELED) })
        }
        delete(context, eventId)
        return null
    }

    fun delete(context: Context, eventId: Long) {
        requireWrite(context)
        if (context.contentResolver.delete(ContentUris.withAppendedId(Events.CONTENT_URI, eventId), null, null) == 0) error("Evento não encontrado.")
    }

    /** Undo of a move: the event's times, length, zone and repetition as in [snapshot]. */
    fun revert(context: Context, eventId: Long, snapshot: String) {
        requireWrite(context)
        val json = JSONObject(snapshot)
        val values = ContentValues().apply {
            put(Events.DTSTART, json.getLong(Events.DTSTART))
            if (json.has(Events.RRULE) && json.has(Events.DURATION)) put(Events.DURATION, json.getString(Events.DURATION)) else if (json.has(Events.DTEND)) put(Events.DTEND, json.getLong(Events.DTEND))
            if (json.has(Events.EVENT_TIMEZONE)) put(Events.EVENT_TIMEZONE, json.getString(Events.EVENT_TIMEZONE))
        }
        update(context, ContentUris.withAppendedId(Events.CONTENT_URI, eventId), values)
    }

    /** Undo of an "only this" change: the exception back to the instance's own times, or back to confirmed. */
    fun revertException(context: Context, exceptionId: Long, begin: Long, end: Long) {
        requireWrite(context)
        update(context, ContentUris.withAppendedId(Events.CONTENT_URI, exceptionId), ContentValues().apply {
            put(Events.DTSTART, begin)
            put(Events.DTEND, end)
            put(Events.STATUS, Events.STATUS_CONFIRMED)
        })
    }

    private fun exception(context: Context, eventId: Long, instanceBegin: Long, values: ContentValues): Long {
        values.put(Events.ORIGINAL_INSTANCE_TIME, instanceBegin)
        val uri = context.contentResolver.insert(ContentUris.withAppendedId(Events.CONTENT_EXCEPTION_URI, eventId), values)
            ?: error("A agenda não aceitou a mudança nessa data.")
        return ContentUris.parseId(uri)
    }

    /** DTSTART of a series, or null for a single event. */
    private fun seriesStart(context: Context, eventId: Long): Long? =
        context.contentResolver.query(ContentUris.withAppendedId(Events.CONTENT_URI, eventId), arrayOf(Events.DTSTART, Events.RRULE), null, null, null)?.use { c ->
            if (!c.moveToFirst()) error("Evento não encontrado.")
            if (c.getString(1).isNullOrBlank()) null else c.getLong(0)
        } ?: error("Evento não encontrado.")

    private fun update(context: Context, uri: android.net.Uri, values: ContentValues) {
        if (context.contentResolver.update(uri, values, null, null) == 0) error("Evento não encontrado.")
    }

    private fun requireWrite(context: Context) {
        if (!canWrite(context)) error("Falta permitir editar a Agenda.")
    }

    fun toMap(e: CalendarEvent): Map<String, Any?> = mapOf(
        "id" to e.id.toDouble(),
        "title" to e.title,
        "begin" to e.begin.toDouble(),
        "end" to e.end.toDouble(),
        "allDay" to e.allDay,
        "location" to e.location,
        "calendarId" to e.calendarId.toDouble(),
        "calendarName" to e.calendarName,
        "recurring" to e.recurring,
        "organizer" to e.organizer,
        "guests" to e.guests,
        "writable" to e.writable,
    )

    fun toMap(c: DeviceCalendar): Map<String, Any?> =
        mapOf("id" to c.id.toDouble(), "name" to c.name, "account" to c.account, "writable" to c.writable, "primary" to c.primary)
}
