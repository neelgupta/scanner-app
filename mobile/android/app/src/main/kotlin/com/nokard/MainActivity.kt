package com.nokard

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.CalendarContract
import androidx.core.content.FileProvider
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.File

class MainActivity : FlutterActivity() {
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        // My network: open one person's WhatsApp chat with a note and files attached (lib/whatsapp_share.dart).
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "nokard/whatsapp").setMethodCallHandler { call, result ->
            when (call.method) {
                "send" -> try {
                    result.success(
                        sendToWhatsApp(
                            call.argument<String>("phone") ?: "",
                            call.argument<String>("text"),
                            call.argument<List<String>>("files") ?: emptyList(),
                        )
                    )
                } catch (e: Exception) {
                    result.error("failed", e.message, null)
                }
                else -> result.notImplemented()
            }
        }
        // "Remind me" on a card: add the event to the phone's calendar (lib/reminders.dart).
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "nokard/calendar").setMethodCallHandler { call, result ->
            when (call.method) {
                "insert" -> result.success(
                    insertEvent(
                        call.argument<String>("title") ?: "",
                        call.argument<String>("description") ?: "",
                        call.argument<Number>("start")!!.toLong(),
                        call.argument<Number>("end")!!.toLong(),
                    )
                )
                else -> result.notImplemented()
            }
        }
    }

    /** The calendar app's New event screen, filled in; the user taps Save there. False without a calendar app. */
    private fun insertEvent(title: String, description: String, start: Long, end: Long): Boolean = try {
        startActivity(
            Intent(Intent.ACTION_INSERT).apply {
                data = CalendarContract.Events.CONTENT_URI
                putExtra(CalendarContract.Events.TITLE, title)
                putExtra(CalendarContract.Events.DESCRIPTION, description)
                putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, start)
                putExtra(CalendarContract.EXTRA_EVENT_END_TIME, end)
            }
        )
        true
    } catch (e: ActivityNotFoundException) {
        false
    }

    private fun installed(pkg: String): Boolean = try {
        packageManager.getPackageInfo(pkg, 0)
        true
    } catch (e: PackageManager.NameNotFoundException) {
        false
    }

    /**
     * Opens WhatsApp (or WhatsApp Business) on the chat with `phone` (digits with the country code), with the files
     * attached and the note as their caption; the user taps Send there. False when neither app is installed.
     */
    private fun sendToWhatsApp(phone: String, text: String?, paths: List<String>): Boolean {
        val pkg = listOf("com.whatsapp", "com.whatsapp.w4b").firstOrNull { installed(it) } ?: return false

        // Copied into a folder FileProvider serves (the picker's copies may be anywhere). Each send gets its own
        // folder, since WhatsApp reads the files after we return; older ones are cleared after an hour.
        val root = File(cacheDir, "whatsapp_share")
        root.listFiles()?.filter { it.lastModified() < System.currentTimeMillis() - 3_600_000 }?.forEach { it.deleteRecursively() }
        val dir = File(root, System.currentTimeMillis().toString())
        val uris = paths.mapIndexed { i, path ->
            val src = File(path)
            val dst = File(File(dir, i.toString()).apply { mkdirs() }, src.name)
            src.copyTo(dst, overwrite = true)
            FileProvider.getUriForFile(this, "$packageName.share", dst)
        }

        val intent = Intent(if (uris.size > 1) Intent.ACTION_SEND_MULTIPLE else Intent.ACTION_SEND).apply {
            setPackage(pkg)
            putExtra("jid", "${phone.filter { it.isDigit() }}@s.whatsapp.net")
            if (!text.isNullOrBlank()) putExtra(Intent.EXTRA_TEXT, text)
            when (uris.size) {
                0 -> type = "text/plain"
                1 -> {
                    putExtra(Intent.EXTRA_STREAM, uris[0])
                    type = contentResolver.getType(uris[0]) ?: "*/*"
                }
                else -> {
                    putParcelableArrayListExtra(Intent.EXTRA_STREAM, ArrayList<Uri>(uris))
                    val types = uris.map { contentResolver.getType(it) ?: "*/*" }
                    type = if (types.all { it.startsWith("image/") }) "image/*" else "*/*"
                }
            }
            if (uris.isNotEmpty()) {
                clipData = ClipData.newUri(contentResolver, "files", uris[0]).also { clip ->
                    uris.drop(1).forEach { clip.addItem(ClipData.Item(it)) }
                }
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
        }
        startActivity(intent)
        return true
    }
}
