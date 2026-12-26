package xyz.nntin.myhome

import android.app.Application
import android.os.StrictMode
import java.util.concurrent.Executor

class MyHomeApp : Application() {
    override fun onCreate() {
        super.onCreate()
        ChannelHost.start(this)
        val watched =
            StrictMode.ThreadPolicy
                .Builder()
                .detectDiskReads()
                .detectDiskWrites()
                .detectNetwork()
        val policy =
            if (BuildConfig.DEBUG) {
                watched.penaltyLog().penaltyDeath()
            } else {
                watched.penaltyListener(Executor(Runnable::run)) { seen ->
                    ChannelHost.log.count(MainThread.violation(seen.javaClass.simpleName, seen.stackTrace.toList()))
                }
            }
        StrictMode.setThreadPolicy(policy.build())
    }
}
