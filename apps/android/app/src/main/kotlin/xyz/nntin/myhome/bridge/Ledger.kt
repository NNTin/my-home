package xyz.nntin.myhome.bridge

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import org.json.JSONArray
import org.json.JSONObject
import java.security.SecureRandom
import java.util.UUID

class Ledger(
    context: Context,
) : SQLiteOpenHelper(context, "ledger.db", null, 3) {
    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE operations (
              id TEXT PRIMARY KEY NOT NULL,
              nonce TEXT NOT NULL UNIQUE,
              state TEXT NOT NULL,
              prepared_at INTEGER NOT NULL,
              image TEXT,
              vision TEXT,
              thermal TEXT,
              failure TEXT,
              principal TEXT
            )
            """.trimIndent(),
        )
        db.execSQL(DRAFTS)
    }

    override fun onUpgrade(
        db: SQLiteDatabase,
        oldVersion: Int,
        newVersion: Int,
    ) {
        if (oldVersion < 2) db.execSQL(DRAFTS)
        if (oldVersion < 3) db.execSQL("ALTER TABLE operations ADD COLUMN principal TEXT")
    }

    fun prepare(
        nowMs: Long,
        principal: String?,
    ): Pair<String, String> {
        val id = UUID.randomUUID().toString()
        val nonce = Bridge.hex(ByteArray(16).also { SecureRandom().nextBytes(it) })
        val row =
            ContentValues().apply {
                put("id", id)
                put("nonce", nonce)
                put("state", "prepared")
                put("prepared_at", nowMs)
                put("principal", principal)
            }
        writableDatabase.insertOrThrow("operations", null, row)
        return id to nonce
    }

    fun consume(
        nonce: String?,
        nowMs: Long,
    ): Pair<String, String?>? {
        if (!Rules.nonceShaped(nonce)) return null
        val db = writableDatabase
        db.beginTransaction()
        try {
            val query = "SELECT id, state, prepared_at, principal FROM operations WHERE nonce = ?"
            val found =
                db.rawQuery(query, arrayOf(nonce)).use { rows ->
                    if (!rows.moveToFirst()) return null
                    if (!Rules.launchable(rows.getString(1), rows.getLong(2), nowMs)) return null
                    rows.getString(0) to rows.getString(3)
                }
            setState(db, found.first, "capturing")
            db.setTransactionSuccessful()
            return found
        } finally {
            db.endTransaction()
        }
    }

    fun cancel(id: String) = setState(writableDatabase, id, "cancelled", onlyFrom = "capturing")

    fun fail(
        id: String,
        code: String,
    ) {
        val row =
            ContentValues().apply {
                put("state", "failed")
                put("failure", code)
            }
        writableDatabase.update("operations", row, "id = ?", arrayOf(id))
    }

    fun complete(
        id: String,
        image: JSONObject,
        vision: JSONObject?,
        thermal: JSONObject,
    ) {
        val row =
            ContentValues().apply {
                put("state", "ready")
                put("image", image.toString())
                put("vision", vision?.toString())
                put("thermal", thermal.toString())
            }
        writableDatabase.update("operations", row, "id = ?", arrayOf(id))
    }

    fun list(nowMs: Long): JSONArray {
        val out = JSONArray()
        val query =
            "SELECT id, state, prepared_at, image, vision, thermal, failure FROM operations " +
                "ORDER BY prepared_at DESC LIMIT 20"
        readableDatabase.rawQuery(query, null).use { rows ->
            while (rows.moveToNext()) {
                out.put(
                    JSONObject()
                        .put("operationId", rows.getString(0))
                        .put("state", rows.getString(1))
                        .put("ageMs", (nowMs - rows.getLong(2)).coerceAtLeast(0))
                        .put("image", parsed(rows.getString(3)))
                        .put("vision", parsed(rows.getString(4)))
                        .put("thermal", parsed(rows.getString(5)))
                        .put("failure", rows.getString(6) ?: JSONObject.NULL),
                )
            }
        }
        return out
    }

    private fun parsed(text: String?): Any = if (text == null) JSONObject.NULL else JSONObject(text)

    private fun setState(
        db: SQLiteDatabase,
        id: String,
        state: String,
        onlyFrom: String? = null,
    ) {
        val row = ContentValues().apply { put("state", state) }
        if (onlyFrom == null) {
            db.update("operations", row, "id = ?", arrayOf(id))
        } else {
            db.update("operations", row, "id = ? AND state = ?", arrayOf(id, onlyFrom))
        }
    }

    companion object {
        private val DRAFTS =
            """
            CREATE TABLE IF NOT EXISTS drafts (
              capture_id TEXT PRIMARY KEY NOT NULL,
              principal TEXT NOT NULL,
              state TEXT NOT NULL,
              meta TEXT NOT NULL,
              bytes INTEGER NOT NULL,
              sha256 TEXT NOT NULL,
              frozen_meta TEXT,
              input_sha256 TEXT,
              metadata_sha256 TEXT,
              last_failure TEXT,
              created_at INTEGER NOT NULL
            )
            """.trimIndent()
    }
}
