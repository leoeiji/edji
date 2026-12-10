package dev.edji.assistant

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.location.LocationManager

/**
 * Not exported: only Edji's own PendingIntents reach it (alarms, proximity
 * alerts, network callbacks, the engine timer and the queue wakeup).
 */
class RoutineInternalReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        val app = context.applicationContext
        val pending = goAsync()
        RoutineEngine.post {
            try {
                when (intent.action) {
                    ACTION_TIMER -> RoutineEngine.onTimers(app)
                    // An alarm from before ADR 0019: the timers replace it.
                    ACTION_TIME -> RoutineEngine.onLegacyTime(app)
                    ACTION_PLACE -> {
                        val placeId = intent.data?.lastPathSegment ?: return@post
                        if (!intent.hasExtra(LocationManager.KEY_PROXIMITY_ENTERING)) return@post
                        RoutineEngine.onPlace(app, placeId, intent.getBooleanExtra(LocationManager.KEY_PROXIMITY_ENTERING, false))
                    }
                    ACTION_NETWORK -> RoutineEngine.onNetworkChanged(app)
                    ACTION_ANSWER -> {
                        val run = intent.getLongExtra(EXTRA_RUN, 0L)
                        val answer = intent.getStringExtra(EXTRA_ANSWER).orEmpty()
                        if (run > 0 && RoutineStore.get(app).answer(run, answer)) {
                            ActionRunner.clearQuestion(app, run)
                            if (!EdjiCommandTaskService.start(app, "routine", long = true)) RoutineEngine.scheduleQueueWakeup(app)
                        }
                    }
                    ACTION_QUEUE -> if (!EdjiCommandTaskService.start(app, "routine")) RoutineEngine.scheduleQueueWakeup(app)
                }
            } finally {
                pending.finish()
            }
        }
    }

    companion object {
        const val ACTION_TIME = "dev.edji.assistant.ROUTINE_TIME"
        const val ACTION_TIMER = "dev.edji.assistant.ENGINE_TIMER"
        const val ACTION_PLACE = "dev.edji.assistant.ROUTINE_PLACE"
        const val ACTION_NETWORK = "dev.edji.assistant.ROUTINE_NETWORK"
        const val ACTION_ANSWER = "dev.edji.assistant.ROUTINE_ANSWER"
        const val EXTRA_RUN = "run_id"
        const val EXTRA_ANSWER = "answer"
        const val ACTION_QUEUE = "dev.edji.assistant.ROUTINE_QUEUE"
    }
}
