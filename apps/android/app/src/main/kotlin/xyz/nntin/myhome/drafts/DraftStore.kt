package xyz.nntin.myhome.drafts

import java.io.File

data class Frozen(
    val meta: String,
    val inputSha256: String,
    val metadataSha256: String,
)

sealed interface Draft {
    val captureId: String
    val principal: String
    val kind: DraftState
    val meta: String
    val bytes: Long
    val sha256: String
    val lastFailure: String?
    val createdAtMs: Long
    val frozen: Frozen?

    val state: String
        get() = kind.wire

    data class Local(
        override val captureId: String,
        override val principal: String,
        override val kind: DraftState,
        override val meta: String,
        override val bytes: Long,
        override val sha256: String,
        override val lastFailure: String? = null,
        override val createdAtMs: Long = 0,
    ) : Draft {
        init {
            require(!kind.isFrozen) { "a ${kind.wire} draft carries its frozen upload" }
        }

        override val frozen: Frozen?
            get() = null
    }

    data class Outgoing(
        override val captureId: String,
        override val principal: String,
        override val kind: DraftState,
        override val meta: String,
        override val bytes: Long,
        override val sha256: String,
        override val lastFailure: String?,
        override val createdAtMs: Long,
        override val frozen: Frozen,
    ) : Draft {
        init {
            require(kind.isFrozen) { "a ${kind.wire} draft is not being uploaded" }
        }
    }

    companion object {
        operator fun invoke(
            captureId: String,
            principal: String,
            state: String,
            meta: String,
            bytes: Long,
            sha256: String,
            frozenMeta: String? = null,
            inputSha256: String? = null,
            metadataSha256: String? = null,
            lastFailure: String? = null,
            createdAtMs: Long = 0,
        ): Draft {
            val kind = requireNotNull(DraftState.of(state)) { "no draft is \"$state\"" }
            val frozen =
                if (frozenMeta != null && inputSha256 != null && metadataSha256 != null) {
                    Frozen(frozenMeta, inputSha256, metadataSha256)
                } else {
                    null
                }
            return of(captureId, principal, kind, meta, bytes, sha256, lastFailure, createdAtMs, frozen)
        }

        fun of(
            captureId: String,
            principal: String,
            kind: DraftState,
            meta: String,
            bytes: Long,
            sha256: String,
            lastFailure: String?,
            createdAtMs: Long,
            frozen: Frozen?,
        ): Draft {
            if (!kind.isFrozen) return Local(captureId, principal, kind, meta, bytes, sha256, lastFailure, createdAtMs)
            val upload = requireNotNull(frozen) { "a ${kind.wire} draft needs its frozen upload" }
            return Outgoing(captureId, principal, kind, meta, bytes, sha256, lastFailure, createdAtMs, upload)
        }
    }
}

fun Draft.moved(
    to: DraftState,
    lastFailure: String? = this.lastFailure,
    meta: String = this.meta,
    bytes: Long = this.bytes,
    sha256: String = this.sha256,
): Draft = Draft.of(captureId, principal, to, meta, bytes, sha256, lastFailure, createdAtMs, frozen)

fun Draft.sending(
    frozen: Frozen,
    lastFailure: String? = this.lastFailure,
): Draft.Outgoing =
    Draft.Outgoing(captureId, principal, DraftState.UPLOADING, meta, bytes, sha256, lastFailure, createdAtMs, frozen)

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
