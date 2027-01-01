package net.aiuo.accessibility

import android.content.Intent
import android.os.Build
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class AndroidAccessibilityModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("AiuoAndroidAccessibility")

    AsyncFunction("getStatus") {
      val svc = AiuoAccessibilityService.instance
      mapOf(
        "connected" to (svc != null),
        "apiLevel" to Build.VERSION.SDK_INT,
        "canTakeScreenshot" to (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R),
        "currentPackage" to AiuoAccessibilityService.currentPackage,
        "currentActivity" to AiuoAccessibilityService.currentActivity,
      )
    }

    AsyncFunction("openSettings") {
      val ctx = appContext.reactContext ?: return@AsyncFunction false
      val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      ctx.startActivity(intent)
      true
    }

    AsyncFunction("listApps") { query: String? ->
      val ctx = appContext.reactContext ?: return@AsyncFunction emptyList<Map<String, String>>()
      val pm = ctx.packageManager
      val intent = Intent(Intent.ACTION_MAIN, null).apply {
        addCategory(Intent.CATEGORY_LAUNCHER)
      }
      val needle = query?.trim()?.lowercase().orEmpty()
      pm.queryIntentActivities(intent, 0)
        .mapNotNull { info ->
          val pkg = info.activityInfo?.packageName ?: return@mapNotNull null
          val label = info.loadLabel(pm)?.toString().orEmpty()
          if (needle.isNotEmpty() && !pkg.lowercase().contains(needle) && !label.lowercase().contains(needle)) {
            return@mapNotNull null
          }
          mapOf("packageName" to pkg, "label" to label)
        }
        .distinctBy { it["packageName"] }
        .sortedBy { it["label"]?.lowercase() }
        .take(120)
    }

    AsyncFunction("getScreenTree") { maxNodes: Int? ->
      val svc = AiuoAccessibilityService.instance
        ?: return@AsyncFunction mapOf("ok" to false, "error" to "Accessibility service is not enabled", "nodes" to emptyList<Any>())
      svc.dumpUiTree(maxNodes ?: 180)
    }

    AsyncFunction("takeScreenshot") { maxWidth: Int?, quality: Int? ->
      val svc = AiuoAccessibilityService.instance
        ?: return@AsyncFunction mapOf("ok" to false, "error" to "Accessibility service is not enabled")
      svc.takeScreenshotBase64(maxWidth ?: 720, quality ?: 65)
    }

    AsyncFunction("performAction") { action: Map<String, Any?> ->
      val kind = (action["action"] as? String)?.lowercase()?.trim().orEmpty()
      if (kind == "launch_app") {
        val pkg = (action["packageName"] as? String)?.trim().orEmpty()
        if (pkg.isEmpty()) return@AsyncFunction mapOf("ok" to false, "error" to "packageName is required")
        val ctx = appContext.reactContext ?: return@AsyncFunction mapOf("ok" to false, "error" to "ReactContext unavailable")
        val launchIntent = ctx.packageManager.getLaunchIntentForPackage(pkg)
          ?: return@AsyncFunction mapOf("ok" to false, "error" to "App not found: $pkg")
        launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        ctx.startActivity(launchIntent)
        return@AsyncFunction mapOf("ok" to true, "detail" to "Launched $pkg")
      }

      val svc = AiuoAccessibilityService.instance
        ?: return@AsyncFunction mapOf("ok" to false, "error" to "Accessibility service is not enabled")

      when (kind) {
        "tap", "long_press" -> svc.tap(
          index = (action["index"] as? Number)?.toInt(),
          text = action["text"] as? String,
          id = action["id"] as? String,
          x = (action["x"] as? Number)?.toFloat(),
          y = (action["y"] as? Number)?.toFloat(),
          longPress = kind == "long_press",
        )
        "swipe" -> {
          val x1 = (action["x1"] as? Number)?.toFloat()
          val y1 = (action["y1"] as? Number)?.toFloat()
          val x2 = (action["x2"] as? Number)?.toFloat()
          val y2 = (action["y2"] as? Number)?.toFloat()
          if (x1 == null || y1 == null || x2 == null || y2 == null) {
            mapOf("ok" to false, "error" to "swipe requires x1, y1, x2, y2")
          } else {
            val dur = (action["durationMs"] as? Number)?.toLong() ?: 320L
            svc.swipe(x1, y1, x2, y2, dur)
          }
        }
        "input_text" -> {
          val text = action["text"] as? String ?: ""
          svc.inputText(
            text = text,
            index = (action["index"] as? Number)?.toInt(),
            id = action["id"] as? String,
          )
        }
        "global" -> svc.performGlobal((action["globalAction"] as? String).orEmpty())
        else -> mapOf("ok" to false, "error" to "Unknown action: $kind")
      }
    }
  }
}
