package com.plainsy.app

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.OpenableColumns
import android.util.Log
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.File
import java.util.Locale
import java.util.concurrent.Executors

/**
 * Receives photos and text shared to Plainsy (Share, Open with) and opens a
 * photo's location in a maps app. Shared files are copied into the app's
 * cache, so the Dart side reads plain files.
 */
class MainActivity : FlutterActivity() {
    private var channel: MethodChannel? = null
    private var pending: Intent? = null
    private val io = Executors.newSingleThreadExecutor()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) {
            pending = intent
            // Copies from an earlier run are no longer in the app's list.
            io.execute { File(cacheDir, INCOMING).deleteRecursively() }
        }
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        val ch = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, CHANNEL)
        channel = ch
        ch.setMethodCallHandler { call, result ->
            when (call.method) {
                // Asked once by the Dart side when it is ready.
                "initial" -> {
                    val start = pending
                    pending = null
                    if (start == null) {
                        result.success(null)
                    } else {
                        read(start) { result.success(it) }
                    }
                }
                "openMap" -> {
                    val lat = call.argument<Double>("lat")
                    val lon = call.argument<Double>("lon")
                    if (lat == null || lon == null) {
                        result.success(false)
                    } else {
                        result.success(openMap(lat, lon))
                    }
                }
                else -> result.notImplemented()
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val ch = channel
        if (ch == null) {
            pending = intent
            return
        }
        read(intent) { shared -> if (shared != null) ch.invokeMethod("shared", shared) }
    }

    private fun openMap(lat: Double, lon: Double): Boolean {
        val point = String.format(Locale.US, "%.6f,%.6f", lat, lon)
        val uri = Uri.parse("geo:$point?q=$point")
        return try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
            true
        } catch (e: ActivityNotFoundException) {
            false
        }
    }

    /** Reads a share or open intent off the main thread, answers on it. */
    private fun read(intent: Intent, done: (Map<String, Any>?) -> Unit) {
        io.execute {
            val shared = try {
                collect(intent)
            } catch (e: Exception) {
                Log.w(TAG, "Could not read what was shared", e)
                null
            }
            runOnUiThread { done(shared) }
        }
    }

    private fun collect(intent: Intent): Map<String, Any>? {
        val uris = mutableListOf<Uri>()
        var text: String? = null
        when (intent.action) {
            Intent.ACTION_SEND -> {
                streamOf(intent)?.let { uris.add(it) }
                if (uris.isEmpty()) text = intent.getStringExtra(Intent.EXTRA_TEXT)
            }
            Intent.ACTION_SEND_MULTIPLE -> uris.addAll(streamsOf(intent))
            Intent.ACTION_VIEW -> intent.data?.let { uris.add(it) }
            else -> return null
        }
        // One file that cannot be read does not stop the others.
        val files = uris.filter { isForeign(it) }.take(MAX_FILES).mapNotNull { uri ->
            try {
                copy(uri)
            } catch (e: Exception) {
                Log.w(TAG, "Could not read a shared file", e)
                null
            }
        }
        if (files.isEmpty() && text.isNullOrBlank()) return null
        val out = mutableMapOf<String, Any>("files" to files)
        if (!text.isNullOrBlank()) out["text"] = text
        return out
    }

    @Suppress("DEPRECATION")
    private fun streamOf(intent: Intent): Uri? =
        if (Build.VERSION.SDK_INT >= 33) {
            intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
        } else {
            intent.getParcelableExtra(Intent.EXTRA_STREAM)
        }

    @Suppress("DEPRECATION")
    private fun streamsOf(intent: Intent): List<Uri> =
        (if (Build.VERSION.SDK_INT >= 33) {
            intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
        } else {
            intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)
        }) ?: emptyList()

    /**
     * Only files another app hands over through a content provider. A file://
     * address, or one served by Plainsy's own providers, could point at the
     * app's private files.
     */
    private fun isForeign(uri: Uri): Boolean {
        if (uri.scheme != "content") return false
        val authority = uri.authority ?: return false
        return authority != packageName && !authority.startsWith("$packageName.")
    }

    /** Copies one shared file into the cache. Returns its path and name. */
    private fun copy(uri: Uri): Map<String, String>? {
        val name = safeName(displayName(uri) ?: uri.lastPathSegment ?: "photo")
        val dir = File(cacheDir, "$INCOMING/${System.nanoTime()}")
        if (!dir.mkdirs() && !dir.isDirectory) return null
        val file = File(dir, name)
        val input = contentResolver.openInputStream(uri) ?: return null
        var tooBig = false
        input.use { src ->
            file.outputStream().use { dst ->
                val buf = ByteArray(64 * 1024)
                var total = 0L
                while (true) {
                    val n = src.read(buf)
                    if (n < 0) break
                    total += n
                    if (total > MAX_BYTES) {
                        tooBig = true
                        break
                    }
                    dst.write(buf, 0, n)
                }
            }
        }
        if (tooBig) {
            file.delete()
            return null
        }
        return mapOf("path" to file.absolutePath, "name" to name)
    }

    private fun displayName(uri: Uri): String? {
        return try {
            contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
                ?.use { c -> if (c.moveToFirst()) c.getString(0) else null }
        } catch (e: Exception) {
            null
        }
    }

    private fun safeName(raw: String): String {
        val cleaned = raw.substringAfterLast('/')
            .replace(Regex("[^\\p{L}\\p{N}._\\- ]"), "_")
            .trim()
        if (cleaned.isEmpty() || cleaned.startsWith(".")) return "photo$cleaned"
        return cleaned.take(120)
    }

    companion object {
        private const val TAG = "Plainsy"
        private const val CHANNEL = "plainsy/incoming"
        private const val INCOMING = "incoming"
        private const val MAX_FILES = 100
        private const val MAX_BYTES = 200L * 1024 * 1024
    }
}
