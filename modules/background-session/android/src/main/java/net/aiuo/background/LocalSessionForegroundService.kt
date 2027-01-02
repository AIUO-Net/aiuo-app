package net.aiuo.background

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

class LocalSessionForegroundService : Service() {
  private var wakeLock: PowerManager.WakeLock? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      stopForegroundCleanly()
      stopSelf()
      return START_NOT_STICKY
    }

    val title = intent?.getStringExtra(EXTRA_TITLE)?.takeIf { it.isNotBlank() }
      ?: getString(R.string.aiuo_bg_default_title)
    val body = intent?.getStringExtra(EXTRA_BODY)?.takeIf { it.isNotBlank() }
      ?: getString(R.string.aiuo_bg_default_body)

    ensureChannel()
    val notification = buildNotification(title, body)
    try {
      val fgsType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
      } else {
        0
      }
      ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, fgsType)
      isRunning = true
      acquireOrRefreshWakeLock()
    } catch (_: Throwable) {
      isRunning = false
      releaseWakeLock()
      stopSelf()
    }

    return START_NOT_STICKY
  }

  override fun onTimeout(startId: Int, fgsType: Int) {
    onTimeoutCallback?.invoke()
    stopForegroundCleanly()
    stopSelf(startId)
  }

  override fun onTaskRemoved(rootIntent: Intent?) {
    stopForegroundCleanly()
    stopSelf()
    super.onTaskRemoved(rootIntent)
  }

  override fun onDestroy() {
    stopForegroundCleanly()
    super.onDestroy()
  }

  private fun stopForegroundCleanly() {
    isRunning = false
    releaseWakeLock()
    try {
      ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    } catch (_: Throwable) {
    }
  }

  private fun ensureChannel() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = getSystemService(NotificationManager::class.java) ?: return
    val existing = manager.getNotificationChannel(CHANNEL_ID)
    if (existing != null) return
    val channel = NotificationChannel(
      CHANNEL_ID,
      getString(R.string.aiuo_bg_channel_name),
      NotificationManager.IMPORTANCE_LOW,
    ).apply {
      description = getString(R.string.aiuo_bg_channel_desc)
      setShowBadge(false)
      setSound(null, null)
      enableVibration(false)
    }
    manager.createNotificationChannel(channel)
  }

  private fun buildNotification(title: String, body: String): Notification {
    val launchIntent = packageManager.getLaunchIntentForPackage(packageName)?.apply {
      addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    }
    val contentIntent = if (launchIntent != null) {
      PendingIntent.getActivity(
        this,
        0,
        launchIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
    } else {
      null
    }

    val smallIcon = resolveSmallIcon()
    val builder = NotificationCompat.Builder(this, CHANNEL_ID)
      .setContentTitle(title)
      .setContentText(body)
      .setSmallIcon(smallIcon)
      .setOngoing(true)
      .setSilent(true)
      .setOnlyAlertOnce(true)
      .setCategory(NotificationCompat.CATEGORY_SERVICE)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_DEFERRED)

    if (contentIntent != null) {
      builder.setContentIntent(contentIntent)
    }

    return builder.build()
  }

  private fun resolveSmallIcon(): Int {
    val custom = resources.getIdentifier("notification_icon", "drawable", packageName)
    if (custom != 0) return custom
    return android.R.drawable.stat_notify_sync
  }

  private fun acquireOrRefreshWakeLock() {
    try {
      val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return
      val lock = wakeLock ?: pm.newWakeLock(
        PowerManager.PARTIAL_WAKE_LOCK,
        "aiuo:local-session",
      ).apply {
        setReferenceCounted(false)
        wakeLock = this
      }
      lock.acquire(WAKE_LOCK_TIMEOUT_MS)
    } catch (_: Throwable) {
    }
  }

  private fun releaseWakeLock() {
    try {
      wakeLock?.let {
        if (it.isHeld) it.release()
      }
    } catch (_: Throwable) {
    } finally {
      wakeLock = null
    }
  }

  companion object {
    const val CHANNEL_ID = "aiuo_local_tasks"
    const val NOTIFICATION_ID = 42019
    const val ACTION_START = "net.aiuo.background.ACTION_START"
    const val ACTION_STOP = "net.aiuo.background.ACTION_STOP"
    const val EXTRA_TITLE = "title"
    const val EXTRA_BODY = "body"
    private const val WAKE_LOCK_TIMEOUT_MS = 30L * 60L * 1000L

    @Volatile
    var isRunning: Boolean = false
      private set

    @Volatile
    var onTimeoutCallback: (() -> Unit)? = null

    fun startOrUpdate(context: Context, title: String?, body: String?): Boolean {
      val intent = Intent(context, LocalSessionForegroundService::class.java).apply {
        action = ACTION_START
        if (!title.isNullOrBlank()) putExtra(EXTRA_TITLE, title)
        if (!body.isNullOrBlank()) putExtra(EXTRA_BODY, body)
      }
      return try {
        if (isRunning) {
          context.startService(intent)
        } else {
          ContextCompat.startForegroundService(context, intent)
        }
        true
      } catch (_: Throwable) {
        false
      }
    }

    fun stop(context: Context) {
      isRunning = false
      try {
        context.stopService(Intent(context, LocalSessionForegroundService::class.java))
      } catch (_: Throwable) {
      }
    }
  }
}
