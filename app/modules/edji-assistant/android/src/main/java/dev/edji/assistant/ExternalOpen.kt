package dev.edji.assistant

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri

/**
 * Opens a link or a route in another app for the `open.*` tools (ADR 0035).
 * Where the intent starts depends on who is on screen: the voice session
 * starts it as the assistant and gives way; the Edji's own chat starts it from
 * its activity; with neither, a start from the background only works with the
 * "abrir apps" permission, and without it the result says so, so the agent
 * never claims something opened that did not.
 */
object ExternalOpen {
    const val OPENED = "opened"
    const val NO_APP = "no_app"
    const val BLOCKED = "blocked"

    /** Only these schemes leave the app; `intent:`, `file:`, `content:` and the like never do. */
    private val SCHEMES = setOf("https", "http", "geo", "google.navigation")

    fun allowed(uri: Uri): Boolean = uri.scheme?.lowercase() in SCHEMES

    /** [pkg] is preferred (Maps for a route); if it is not installed, any app that handles [uri] gets it. */
    fun open(context: Context, activity: Activity?, uri: String, pkg: String?): String {
        val parsed = Uri.parse(uri)
        if (!allowed(parsed)) return NO_APP
        val preferred = pkg?.let { Intent(Intent.ACTION_VIEW, parsed).setPackage(it) }
        val generic = Intent(Intent.ACTION_VIEW, parsed)
        for (intent in listOfNotNull(preferred, generic)) {
            val outcome = start(context, activity, intent)
            if (outcome != NO_APP) return outcome
        }
        return NO_APP
    }

    private fun start(context: Context, activity: Activity?, intent: Intent): String {
        if (EdjiSession.openThroughSession(intent)) return OPENED
        return try {
            when {
                activity != null -> {
                    activity.startActivity(intent)
                    OPENED
                }
                DevicePermissions.canStartActivitiesInBackground(context) -> {
                    context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    OPENED
                }
                else -> BLOCKED
            }
        } catch (e: ActivityNotFoundException) {
            NO_APP
        }
    }
}
