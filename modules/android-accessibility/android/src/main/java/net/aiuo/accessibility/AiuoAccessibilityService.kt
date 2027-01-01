package net.aiuo.accessibility

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.graphics.Bitmap
import android.graphics.Path
import android.graphics.Rect
import android.os.Build
import android.os.Bundle
import android.util.Base64
import android.view.Display
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import java.io.ByteArrayOutputStream
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

private const val MAX_TREE_DEPTH = 24
private const val DEFAULT_MAX_NODES = 180

class AiuoAccessibilityService : AccessibilityService() {

  companion object {
    @Volatile
    var instance: AiuoAccessibilityService? = null
      private set

    @Volatile
    var currentPackage: String = ""
      private set

    @Volatile
    var currentActivity: String = ""
      private set
  }

  override fun onServiceConnected() {
    super.onServiceConnected()
    instance = this
  }

  override fun onAccessibilityEvent(event: AccessibilityEvent?) {
    if (event == null) return
    if (event.eventType == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
      val pkg = event.packageName?.toString().orEmpty()
      val cls = event.className?.toString().orEmpty()
      if (pkg.isNotBlank()) currentPackage = pkg
      if (cls.isNotBlank()) currentActivity = cls
    }
  }

  override fun onInterrupt() {
    // No persistent audio/feedback stream to cancel.
  }

  override fun onUnbind(intent: android.content.Intent?): Boolean {
    instance = null
    return super.onUnbind(intent)
  }

  override fun onDestroy() {
    instance = null
    super.onDestroy()
  }

  private fun collectInteractiveNodes(root: AccessibilityNodeInfo, maxNodes: Int): List<AccessibilityNodeInfo> {
    val result = ArrayList<AccessibilityNodeInfo>()
    fun walk(node: AccessibilityNodeInfo, depth: Int) {
      if (depth > MAX_TREE_DEPTH || result.size >= maxNodes) return
      if (!node.isVisibleToUser) return
      val hasText = !node.text.isNullOrBlank() || !node.contentDescription.isNullOrBlank()
      val interactive = node.isClickable || node.isEditable || node.isScrollable || node.isCheckable || node.isLongClickable
      if (hasText || interactive) {
        result.add(node)
      }
      val childCount = node.childCount
      for (i in 0 until childCount) {
        if (result.size >= maxNodes) break
        val child = node.getChild(i) ?: continue
        walk(child, depth + 1)
      }
    }
    walk(root, 0)
    return result
  }

  fun dumpUiTree(maxNodes: Int = DEFAULT_MAX_NODES): Map<String, Any> {
    val root = rootInActiveWindow
      ?: return mapOf(
        "ok" to false,
        "error" to "No active window available",
        "packageName" to currentPackage,
        "activity" to currentActivity,
        "nodes" to emptyList<Map<String, Any>>(),
      )
    val metrics = resources.displayMetrics
    val rawNodes = collectInteractiveNodes(root, maxNodes.coerceIn(20, 400))
    val serialized = rawNodes.mapIndexed { index, node ->
      val rect = Rect()
      node.getBoundsInScreen(rect)
      val cls = node.className?.toString().orEmpty()
      val shortCls = cls.substringAfterLast('.')
      val resId = node.viewIdResourceName?.substringAfterLast('/').orEmpty()
      mapOf(
        "index" to index,
        "text" to node.text?.toString().orEmpty().take(200),
        "desc" to node.contentDescription?.toString().orEmpty().take(200),
        "id" to resId,
        "className" to shortCls,
        "clickable" to node.isClickable,
        "editable" to node.isEditable,
        "scrollable" to node.isScrollable,
        "checkable" to node.isCheckable,
        "checked" to node.isChecked,
        "focused" to node.isFocused,
        "bounds" to mapOf(
          "left" to rect.left,
          "top" to rect.top,
          "right" to rect.right,
          "bottom" to rect.bottom,
          "cx" to rect.centerX(),
          "cy" to rect.centerY(),
        ),
      )
    }
    val pkg = root.packageName?.toString()?.takeIf { it.isNotBlank() } ?: currentPackage
    return mapOf(
      "ok" to true,
      "packageName" to pkg,
      "activity" to currentActivity,
      "screenWidth" to metrics.widthPixels,
      "screenHeight" to metrics.heightPixels,
      "nodes" to serialized,
    )
  }

  private fun findNode(index: Int?, text: String?, id: String?): AccessibilityNodeInfo? {
    val root = rootInActiveWindow ?: return null
    val nodes = collectInteractiveNodes(root, 400)
    if (index != null && index in nodes.indices) return nodes[index]
    if (!id.isNullOrBlank()) {
      val needle = id.trim()
      val byId = nodes.firstOrNull {
        val full = it.viewIdResourceName.orEmpty()
        full == needle || full.substringAfterLast('/') == needle
      }
      if (byId != null) return byId
    }
    if (!text.isNullOrBlank()) {
      val needle = text.trim()
      val exact = nodes.firstOrNull {
        it.text?.toString()?.equals(needle, ignoreCase = true) == true ||
          it.contentDescription?.toString()?.equals(needle, ignoreCase = true) == true
      }
      if (exact != null) return exact
      return nodes.firstOrNull {
        it.text?.toString()?.contains(needle, ignoreCase = true) == true ||
          it.contentDescription?.toString()?.contains(needle, ignoreCase = true) == true
      }
    }
    return null
  }

  private fun dispatchPathGesture(path: Path, durationMs: Long): Boolean {
    val gesture = GestureDescription.Builder()
      .addStroke(GestureDescription.StrokeDescription(path, 0L, durationMs.coerceIn(20L, 4000L)))
      .build()
    val latch = CountDownLatch(1)
    val completed = AtomicReference(false)
    val dispatched = dispatchGesture(
      gesture,
      object : GestureResultCallback() {
        override fun onCompleted(gestureDescription: GestureDescription?) {
          completed.set(true)
          latch.countDown()
        }

        override fun onCancelled(gestureDescription: GestureDescription?) {
          completed.set(false)
          latch.countDown()
        }
      },
      null,
    )
    if (!dispatched) return false
    latch.await(durationMs + 2500L, TimeUnit.MILLISECONDS)
    return completed.get()
  }

  fun tap(index: Int?, text: String?, id: String?, x: Float?, y: Float?, longPress: Boolean): Map<String, Any> {
    if (x != null && y != null) {
      val path = Path().apply { moveTo(x, y) }
      val ok = dispatchPathGesture(path, if (longPress) 650L else 60L)
      return mapOf("ok" to ok, "detail" to if (ok) "Tapped (${x.toInt()}, ${y.toInt()})" else "Gesture dispatch failed")
    }
    val node = findNode(index, text, id)
      ?: return mapOf("ok" to false, "error" to "Target UI node not found")
    // Walk up to nearest clickable parent when performing direct Accessibility action.
    var target: AccessibilityNodeInfo? = node
    val actionId = if (longPress) AccessibilityNodeInfo.ACTION_LONG_CLICK else AccessibilityNodeInfo.ACTION_CLICK
    while (target != null) {
      val canDo = if (longPress) target.isLongClickable else target.isClickable
      if (canDo && target.performAction(actionId)) {
        return mapOf("ok" to true, "detail" to "Performed ${if (longPress) "long press" else "click"} on node")
      }
      target = target.parent
    }
    // Fallback to gesture tap at the node's screen center.
    val rect = Rect()
    node.getBoundsInScreen(rect)
    val path = Path().apply { moveTo(rect.centerX().toFloat(), rect.centerY().toFloat()) }
    val ok = dispatchPathGesture(path, if (longPress) 650L else 60L)
    return mapOf(
      "ok" to ok,
      "detail" to if (ok) "Gesture tapped (${rect.centerX()}, ${rect.centerY()})" else "Failed to tap node",
    )
  }

  fun swipe(x1: Float, y1: Float, x2: Float, y2: Float, durationMs: Long): Map<String, Any> {
    val path = Path().apply {
      moveTo(x1, y1)
      lineTo(x2, y2)
    }
    val ok = dispatchPathGesture(path, durationMs.coerceIn(100L, 2500L))
    return mapOf(
      "ok" to ok,
      "detail" to if (ok) "Swiped (${x1.toInt()},${y1.toInt()}) -> (${x2.toInt()},${y2.toInt()})" else "Swipe failed",
    )
  }

  fun inputText(text: String, index: Int?, id: String?): Map<String, Any> {
    val target = findNode(index, null, id)
      ?: rootInActiveWindow?.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)
      ?: return mapOf("ok" to false, "error" to "No editable input node found or focused")
    target.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
    val args = Bundle().apply {
      putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text)
    }
    val ok = target.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
    return mapOf("ok" to ok, "detail" to if (ok) "Entered ${text.length} chars" else "ACTION_SET_TEXT failed")
  }

  fun performGlobal(actionName: String): Map<String, Any> {
    val action = when (actionName.lowercase().trim()) {
      "back" -> GLOBAL_ACTION_BACK
      "home" -> GLOBAL_ACTION_HOME
      "recents", "overview" -> GLOBAL_ACTION_RECENTS
      "notifications" -> GLOBAL_ACTION_NOTIFICATIONS
      "quick_settings" -> GLOBAL_ACTION_QUICK_SETTINGS
      "power_dialog" -> GLOBAL_ACTION_POWER_DIALOG
      "lock_screen" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) GLOBAL_ACTION_LOCK_SCREEN else -1
      else -> -1
    }
    if (action < 0) return mapOf("ok" to false, "error" to "Unsupported global action: $actionName")
    val ok = performGlobalAction(action)
    return mapOf("ok" to ok, "detail" to if (ok) "Global action: $actionName" else "Global action failed")
  }

  fun takeScreenshotBase64(maxWidth: Int = 720, quality: Int = 65): Map<String, Any> {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
      return mapOf("ok" to false, "error" to "Accessibility screenshot requires Android 11 (API 30) or higher")
    }
    val latch = CountDownLatch(1)
    val resultRef = AtomicReference<Map<String, Any>>(mapOf("ok" to false, "error" to "Screenshot timed out"))

    takeScreenshot(
      Display.DEFAULT_DISPLAY,
      mainExecutor,
      object : TakeScreenshotCallback {
        override fun onSuccess(screenshot: ScreenshotResult) {
          try {
            val hardwareBuffer = screenshot.hardwareBuffer
            val colorSpace = screenshot.colorSpace
            val hwBitmap = Bitmap.wrapHardwareBuffer(hardwareBuffer, colorSpace)
            hardwareBuffer.close()
            if (hwBitmap == null) {
              resultRef.set(mapOf("ok" to false, "error" to "Failed to decode screenshot buffer"))
              latch.countDown()
              return
            }
            val soft = hwBitmap.copy(Bitmap.Config.ARGB_8888, false)
            hwBitmap.recycle()
            val targetW = maxWidth.coerceIn(240, 1440)
            val scaled = if (soft.width > targetW) {
              val targetH = ((soft.height.toFloat() / soft.width.toFloat()) * targetW).toInt().coerceAtLeast(1)
              Bitmap.createScaledBitmap(soft, targetW, targetH, true).also { soft.recycle() }
            } else {
              soft
            }
            val bytesOut = ByteArrayOutputStream()
            scaled.compress(Bitmap.CompressFormat.JPEG, quality.coerceIn(30, 90), bytesOut)
            val width = scaled.width
            val height = scaled.height
            scaled.recycle()
            val b64 = Base64.encodeToString(bytesOut.toByteArray(), Base64.NO_WRAP)
            resultRef.set(
              mapOf(
                "ok" to true,
                "mimeType" to "image/jpeg",
                "width" to width,
                "height" to height,
                "data" to b64,
              ),
            )
          } catch (e: Throwable) {
            resultRef.set(mapOf("ok" to false, "error" to (e.message ?: "Screenshot processing failed")))
          } finally {
            latch.countDown()
          }
        }

        override fun onFailure(errorCode: Int) {
          resultRef.set(mapOf("ok" to false, "error" to "Screenshot failed (code $errorCode)"))
          latch.countDown()
        }
      },
    )

    latch.await(8_000L, TimeUnit.MILLISECONDS)
    return resultRef.get()
  }
}
