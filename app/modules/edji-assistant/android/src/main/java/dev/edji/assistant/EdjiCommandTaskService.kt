package dev.edji.assistant

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/**
 * Runs the JS task `EdjiCommand` without UI. Started twice per voice session:
 * once with `warmup` when the session opens (so the JS runtime boots while the
 * user speaks) and once after the transcript is in the inbox. A routine firing
 * that writes a Feed post (ADR 0031) starts it as a `dataSync` foreground
 * service with a quiet notification and minutes instead of 60 s, because a
 * deep search reads many pages; `long` tells the JS it has that time.
 */
class EdjiCommandTaskService : HeadlessJsTaskService() {

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.getBooleanExtra(EXTRA_LONG, false) == true && !goForeground()) intent.putExtra(EXTRA_LONG, false)
        return super.onStartCommand(intent, flags, startId)
    }

    override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig {
        val extras = intent?.extras
        val long = intent?.getBooleanExtra(EXTRA_LONG, false) == true
        return HeadlessJsTaskConfig(
            TASK_NAME,
            if (extras != null) Arguments.fromBundle(extras) else Arguments.createMap(),
            TaskRules.timeoutMs(long),
            true, // also allowed while the app is in the foreground
        )
    }

    /** Android 15+ ends a `dataSync` service after 6 h a day; stopping is all it asks. */
    override fun onTimeout(startId: Int, fgsType: Int) {
        AssistantLog.log("js: serviço em primeiro plano chegou ao limite do Android; parando")
        stopSelf()
    }

    override fun onDestroy() {
        if (Build.VERSION.SDK_INT >= 24) stopForeground(Service.STOP_FOREGROUND_REMOVE)
        super.onDestroy()
    }

    /** Becomes a foreground service with the "preparing a post" notification. False if Android refuses. */
    private fun goForeground(): Boolean = try {
        val nm = getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(WORK_CHANNEL_ID) == null) {
            nm.createNotificationChannel(NotificationChannel(WORK_CHANNEL_ID, "Trabalhando", NotificationManager.IMPORTANCE_MIN))
        }
        val notification = Notification.Builder(this, WORK_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_edji_status)
            .setColor(EdjiColors.PINE)
            .setContentTitle("Preparando um post")
            .setContentText("O Edji está pesquisando para o Feed.")
            .setOngoing(true)
            .build()
        if (Build.VERSION.SDK_INT >= 29) startForeground(WORK_NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        else startForeground(WORK_NOTIFICATION_ID, notification)
        true
    } catch (e: Exception) {
        AssistantLog.log("js: sem primeiro plano: ${e.javaClass.simpleName} ${e.message}")
        false
    }

    companion object {
        const val TASK_NAME = "EdjiCommand"
        private const val EXTRA_LONG = "long"
        private const val WORK_CHANNEL_ID = "edji_work"
        private const val WORK_NOTIFICATION_ID = 7031

        /**
         * Starts the JS task. [long]: as a foreground service, for a Feed firing;
         * if Android refuses (app in the background without an exemption), it
         * falls back to the plain 60 s task. Returns false (and logs) if Android
         * refuses to start the service at all.
         */
        fun start(context: Context, reason: String, commandId: Long? = null, long: Boolean = false): Boolean {
            val intent = Intent(context, EdjiCommandTaskService::class.java).apply {
                putExtra("reason", reason)
                putExtra("requestedAt", System.currentTimeMillis().toDouble())
                if (commandId != null) putExtra("commandId", commandId.toDouble())
                if (long) putExtra(EXTRA_LONG, true)
            }
            if (long && Build.VERSION.SDK_INT >= 26) {
                try {
                    context.startForegroundService(intent)
                    HeadlessJsTaskService.acquireWakeLockNow(context)
                    return true
                } catch (e: Exception) {
                    AssistantLog.log("js: primeiro plano recusado ($reason): ${e.javaClass.simpleName}; tarefa comum")
                    intent.removeExtra(EXTRA_LONG)
                }
            }
            return try {
                context.startService(intent)
                HeadlessJsTaskService.acquireWakeLockNow(context)
                true
            } catch (e: Exception) {
                AssistantLog.log("js: não consegui iniciar o serviço ($reason): ${e.javaClass.simpleName} ${e.message}")
                false
            }
        }
    }
}
