package dev.edji.assistant

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper

/**
 * The signal log (`edji-signals.db`, ADR 0018): what the phone noticed, with
 * no notification text. Native-only like [RoutineStore], because signals
 * arrive while JS is dead. Keeps [MAX_AGE_MS] and at most [MAX_ROWS] rows.
 */
class SignalStore private constructor(context: Context) :
    SQLiteOpenHelper(context.applicationContext, "edji-signals.db", null, DB_VERSION) {

    override fun onConfigure(db: SQLiteDatabase) {
        db.enableWriteAheadLogging()
    }

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE signals (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                at INTEGER NOT NULL,
                kind TEXT NOT NULL,
                subject TEXT NOT NULL,
                label TEXT NOT NULL
            )
            """.trimIndent(),
        )
        db.execSQL("CREATE INDEX signals_at ON signals(at)")
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        // Version 1 only. Future versions add tables or columns, never drop.
    }

    fun insert(kind: String, subject: String, label: String, at: Long) {
        require(kind in SignalState.KINDS) { "Unknown signal $kind" }
        val db = writableDatabase
        db.insert(
            "signals",
            null,
            ContentValues().apply {
                put("at", at)
                put("kind", kind)
                put("subject", subject.take(MAX_TEXT))
                put("label", label.take(MAX_TEXT))
            },
        )
        prune(db, System.currentTimeMillis())
    }

    /** Signals since [since], newest first; only [kinds] when not empty. */
    fun recent(since: Long, limit: Int, kinds: List<String> = emptyList()): List<Signal> {
        val where = StringBuilder("at >= ?")
        val args = mutableListOf(since.toString())
        if (kinds.isNotEmpty()) {
            where.append(" AND kind IN (${kinds.joinToString(",") { "?" }})")
            args.addAll(kinds)
        }
        readableDatabase.query("signals", null, where.toString(), args.toTypedArray(), null, null, "at DESC, id DESC", limit.toString()).use { c ->
            val out = mutableListOf<Signal>()
            while (c.moveToNext()) {
                out.add(
                    Signal(
                        id = c.getLong(c.getColumnIndexOrThrow("id")),
                        at = c.getLong(c.getColumnIndexOrThrow("at")),
                        kind = c.getString(c.getColumnIndexOrThrow("kind")),
                        subject = c.getString(c.getColumnIndexOrThrow("subject")),
                        label = c.getString(c.getColumnIndexOrThrow("label")),
                    ),
                )
            }
            return out
        }
    }

    /** Deletes every signal ("Apagar sinais"). Returns how many. */
    fun clear(): Int = writableDatabase.delete("signals", null, null)

    private fun prune(db: SQLiteDatabase, now: Long) {
        db.delete("signals", "at < ?", arrayOf((now - MAX_AGE_MS).toString()))
        db.execSQL("DELETE FROM signals WHERE id <= (SELECT MAX(id) FROM signals) - $MAX_ROWS")
    }

    companion object {
        private const val DB_VERSION = 1
        const val MAX_AGE_MS = 60L * 24 * 60 * 60 * 1000
        const val MAX_ROWS = 20_000
        private const val MAX_TEXT = 200

        @Volatile private var instance: SignalStore? = null

        fun get(context: Context): SignalStore =
            instance ?: synchronized(this) { instance ?: SignalStore(context).also { instance = it } }
    }
}
