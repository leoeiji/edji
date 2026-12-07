package dev.edji.assistant

import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager

/**
 * The launcher icon follows the theme (ADR 0033). `app.config.ts` gives the app one
 * activity-alias per icon, both pointing at MainActivity; exactly one is enabled.
 * DONT_KILL_APP keeps the app open, but the launcher may redraw once or restart.
 */
object LauncherIcon {
    private const val DEFAULT = "MainActivityDefault"
    private const val CHRISTMAS = "MainActivityChristmas"

    /** The alias (class name suffix) that shows [icon]; anything unknown is the default. */
    fun aliasFor(icon: String): String = if (icon == "christmas") CHRISTMAS else DEFAULT

    fun set(context: Context, icon: String) {
        val wanted = aliasFor(icon)
        val pm = context.packageManager
        // Enable the new one first, so there is never a moment without a launcher entry.
        for (alias in listOf(wanted, if (wanted == DEFAULT) CHRISTMAS else DEFAULT)) {
            val state = if (alias == wanted) PackageManager.COMPONENT_ENABLED_STATE_ENABLED else PackageManager.COMPONENT_ENABLED_STATE_DISABLED
            val name = ComponentName(context.packageName, "${context.packageName}.$alias")
            if (pm.getComponentEnabledSetting(name) != state) pm.setComponentEnabledSetting(name, state, PackageManager.DONT_KILL_APP)
        }
    }
}
