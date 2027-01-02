package net.aiuo.background

import android.content.Context
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class BackgroundSessionModule : Module() {
  private fun contextOrNull(): Context? = appContext.reactContext?.applicationContext

  override fun definition() = ModuleDefinition {
    Name("AiuoBackgroundSession")

    Events("onBackgroundExpiring")

    OnCreate {
      LocalSessionForegroundService.onTimeoutCallback = {
        sendEvent("onBackgroundExpiring", mapOf("reason" to "timeout"))
      }
    }

    OnDestroy {
      LocalSessionForegroundService.onTimeoutCallback = null
      contextOrNull()?.let { LocalSessionForegroundService.stop(it) }
    }

    AsyncFunction("begin") { title: String?, body: String? ->
      val context = contextOrNull()
        ?: return@AsyncFunction mapOf("ok" to false, "error" to "unavailable")
      val ok = LocalSessionForegroundService.startOrUpdate(context, title, body)
      mapOf("ok" to ok)
    }

    AsyncFunction("update") { title: String?, body: String? ->
      val context = contextOrNull()
        ?: return@AsyncFunction mapOf("ok" to false, "error" to "unavailable")
      val ok = LocalSessionForegroundService.startOrUpdate(context, title, body)
      mapOf("ok" to ok)
    }

    AsyncFunction("end") {
      val context = contextOrNull()
      if (context != null) {
        LocalSessionForegroundService.stop(context)
      }
      mapOf("ok" to true)
    }

    AsyncFunction("getStatus") {
      mapOf(
        "platform" to "android",
        "active" to LocalSessionForegroundService.isRunning,
      )
    }
  }
}
