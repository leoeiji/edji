package dev.edji.assistant

import android.Manifest
import android.content.ContentUris
import android.content.Context
import android.provider.CalendarContract

/**
 * The phone's calendar as a source of the event engine (ADR 0019). Read only,
 * on the device, with "Agenda" (`READ_CALENDAR`); without it, no events.
 * Only events not declined, of visible calendars.
 */
object CalendarSource {

    private const val MAX_EVENTS = 100

    fun read(context: Context, from: Long, to: Long): List<CalendarEvent> {
        if (!DevicePermissions.has(context, Manifest.permission.READ_CALENDAR)) return emptyList()
        val uri = CalendarContract.Instances.CONTENT_URI.buildUpon().also {
            ContentUris.appendId(it, from)
            ContentUris.appendId(it, to)
        }.build()
        val columns = arrayOf(
            CalendarContract.Instances.EVENT_ID,
            CalendarContract.Instances.TITLE,
            CalendarContract.Instances.BEGIN,
            CalendarContract.Instances.END,
            CalendarContract.Instances.ALL_DAY,
            CalendarContract.Instances.EVENT_LOCATION,
        )
        val where = "${CalendarContract.Instances.VISIBLE} = 1 AND ${CalendarContract.Instances.SELF_ATTENDEE_STATUS} != ${CalendarContract.Attendees.ATTENDEE_STATUS_DECLINED}"
        return try {
            context.contentResolver.query(uri, columns, where, null, "${CalendarContract.Instances.BEGIN} ASC")?.use { c ->
                buildList {
                    while (c.moveToNext() && size < MAX_EVENTS) {
                        add(
                            CalendarEvent(
                                id = c.getLong(0),
                                title = c.getString(1)?.take(200).orEmpty().ifBlank { "Evento sem título" },
                                begin = c.getLong(2),
                                end = c.getLong(3),
                                allDay = c.getInt(4) == 1,
                                location = c.getString(5)?.take(200)?.ifBlank { null },
                            ),
                        )
                    }
                }
            }.orEmpty()
        } catch (e: Exception) {
            AssistantLog.log("agenda: leitura falhou: ${e.javaClass.simpleName}")
            emptyList()
        }
    }

    fun toMap(e: CalendarEvent): Map<String, Any?> =
        mapOf("id" to e.id.toDouble(), "title" to e.title, "begin" to e.begin.toDouble(), "end" to e.end.toDouble(), "allDay" to e.allDay, "location" to e.location)
}
