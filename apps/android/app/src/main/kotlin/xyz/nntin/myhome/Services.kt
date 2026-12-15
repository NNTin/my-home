package xyz.nntin.myhome

import android.content.Context
import android.os.SystemClock
import xyz.nntin.myhome.bridge.Bridge
import xyz.nntin.myhome.bridge.FileTransfers
import xyz.nntin.myhome.bridge.Ledger
import xyz.nntin.myhome.bridge.Session
import xyz.nntin.myhome.bridge.SurfaceBundles
import xyz.nntin.myhome.drafts.Drafts
import xyz.nntin.myhome.drafts.SqliteDraftStore
import xyz.nntin.myhome.vision.LiveDetections
import xyz.nntin.myhome.vision.MlKitAnalyser
import xyz.nntin.myhome.vision.MlKitLiveDetector
import xyz.nntin.myhome.vision.VisionAnalyses
import java.io.File
import java.security.SecureRandom
import java.util.UUID

class Services private constructor(
    context: Context,
) {
    val ledger = Ledger(context)
    val transfers = FileTransfers(File(context.filesDir, "transfers")) { UUID.randomUUID().toString() }
    val surfaces = SurfaceBundles(File(context.filesDir, "surfaces"))
    val drafts =
        Drafts(
            SqliteDraftStore(ledger),
            File(context.filesDir, "drafts"),
            transfers,
            BuildConfig.ENVIRONMENT,
            System::currentTimeMillis,
        )
    val vision = VisionAnalyses(drafts, MlKitAnalyser())
    val live = LiveDetections(MlKitLiveDetector())
    val acceptedKeys = Session.keysOf(BuildConfig.ACCEPTED_CONTEXT_KEYS)
    val session =
        Session(
            BuildConfig.ENVIRONMENT,
            acceptedKeys,
            SystemClock::elapsedRealtime,
        ) { Bridge.hex(ByteArray(16).also { SecureRandom().nextBytes(it) }) }

    companion object {
        @Volatile private var held: Services? = null

        fun of(context: Context): Services = held ?: created(context.applicationContext)

        @Synchronized
        private fun created(context: Context): Services {
            val existing = held
            if (existing != null) return existing
            val made = Services(context)
            held = made
            return made
        }
    }
}
