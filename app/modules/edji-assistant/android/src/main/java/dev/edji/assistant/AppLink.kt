package dev.edji.assistant

import android.content.Context
import android.content.Intent
import android.net.Uri

/**
 * Links `edji://` abertos de fora da activity (acesso rápido, notificações).
 * Um VIEW com só `setPackage` resolve direto para a MainActivity, enquanto o
 * ícone abre o alias de launcher: são identidades diferentes e o Android
 * criava uma segunda tarefa do Edji. Aqui o link vai para o mesmo componente
 * do ícone, e com CLEAR_TOP a tarefa existente é reaproveitada.
 */
object AppLink {
    fun intent(context: Context, link: String): Intent {
        val view = Intent(Intent.ACTION_VIEW, Uri.parse(link)).setPackage(context.packageName)
        val launcher = context.packageManager.getLaunchIntentForPackage(context.packageName)?.component
        if (launcher != null) view.setComponent(launcher)
        return view.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    }
}
