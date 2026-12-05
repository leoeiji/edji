package dev.edji.assistant

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.provider.CalendarContract

/**
 * The calendar watcher (ADR 0020): a content-trigger job on the calendar's
 * events, so a meeting set at 10:00 for 15:00 gets its timer right away, even
 * with the app dead. Content-trigger jobs fire once; [onStartJob] arms the
 * next one before resyncing. Armed only while a routine listens to the
 * calendar (the engine's [RoutineEngine.sync] calls [watch]).
 */
class CalendarWatchJob : JobService() {

    override fun onStartJob(params: JobParameters): Boolean {
        val app = applicationContext
        RoutineEngine.post {
            try {
                // sync() re-arms this job when a routine still listens, and cancels it otherwise.
                RoutineEngine.sync(app)
            } finally {
                jobFinished(params, false)
            }
        }
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean = false

    companion object {
        private const val JOB_ID = 0xED_CA1
        /** Waits for a burst of changes (a sync writes many rows) before one resync. */
        private const val UPDATE_DELAY_MS = 5_000L
        private const val MAX_DELAY_MS = 60_000L

        /** Arms the watcher when [wanted], cancels it otherwise. Never throws. */
        fun watch(context: Context, wanted: Boolean) {
            val jobs = context.getSystemService(JobScheduler::class.java) ?: return
            try {
                if (!wanted || !CalendarSource.canRead(context)) {
                    jobs.cancel(JOB_ID)
                    return
                }
                val job = JobInfo.Builder(JOB_ID, ComponentName(context, CalendarWatchJob::class.java))
                    .addTriggerContentUri(JobInfo.TriggerContentUri(CalendarContract.Events.CONTENT_URI, JobInfo.TriggerContentUri.FLAG_NOTIFY_FOR_DESCENDANTS))
                    .setTriggerContentUpdateDelay(UPDATE_DELAY_MS)
                    .setTriggerContentMaxDelay(MAX_DELAY_MS)
                    .build()
                jobs.schedule(job)
            } catch (e: Exception) {
                AssistantLog.log("agenda: vigia falhou: ${e.javaClass.simpleName}")
            }
        }
    }
}
