package xyz.nntin.myhome.drafts

import android.content.ContentValues
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper

class SqliteDraftStore(
    private val ledger: SQLiteOpenHelper,
) : DraftStore {
    override fun find(captureId: String): Draft? = query("WHERE capture_id = ?", arrayOf(captureId)).firstOrNull()

    override fun of(principal: String): List<Draft> = query("WHERE principal = ?", arrayOf(principal))

    override fun all(): List<Draft> = query("", emptyArray())

    override fun save(draft: Draft) {
        val row =
            ContentValues().apply {
                put("capture_id", draft.captureId)
                put("principal", draft.principal)
                put("state", draft.state)
                put("meta", draft.meta)
                put("bytes", draft.bytes)
                put("sha256", draft.sha256)
                put("frozen_meta", draft.frozen?.meta)
                put("input_sha256", draft.frozen?.inputSha256)
                put("metadata_sha256", draft.frozen?.metadataSha256)
                put("last_failure", draft.lastFailure)
                put("created_at", draft.createdAtMs)
            }
        ledger.writableDatabase.insertWithOnConflict("drafts", null, row, SQLiteDatabase.CONFLICT_REPLACE)
    }

    private fun query(
        where: String,
        arguments: Array<String>,
    ): List<Draft> {
        val found = ArrayList<Draft>()
        ledger.readableDatabase.rawQuery("SELECT $COLUMNS FROM drafts $where", arguments).use { rows ->
            while (rows.moveToNext()) found.add(draftOf(rows))
        }
        return found
    }

    private fun draftOf(rows: Cursor) =
        Draft(
            captureId = rows.getString(0),
            principal = rows.getString(1),
            state = rows.getString(2),
            meta = rows.getString(3),
            bytes = rows.getLong(4),
            sha256 = rows.getString(5),
            frozenMeta = rows.getString(6),
            inputSha256 = rows.getString(7),
            metadataSha256 = rows.getString(8),
            lastFailure = rows.getString(9),
            createdAtMs = rows.getLong(10),
        )

    companion object {
        private const val COLUMNS =
            "capture_id, principal, state, meta, bytes, sha256, frozen_meta, input_sha256, metadata_sha256, " +
                "last_failure, created_at"
    }
}
