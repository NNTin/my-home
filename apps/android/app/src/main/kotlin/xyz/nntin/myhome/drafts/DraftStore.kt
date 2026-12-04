package xyz.nntin.myhome.drafts

import java.io.File

data class Draft(
    val captureId: String,
    val principal: String,
    val state: String,
    val meta: String,
    val bytes: Long,
    val sha256: String,
    val frozenMeta: String? = null,
    val inputSha256: String? = null,
    val metadataSha256: String? = null,
    val lastFailure: String? = null,
    val createdAtMs: Long = 0,
)

class Analysable(
    val image: File,
    val sha256: String,
    val analysis: File,
)

interface DraftStore {
    fun find(captureId: String): Draft?

    fun save(draft: Draft)

    fun of(principal: String): List<Draft>

    fun all(): List<Draft>
}
