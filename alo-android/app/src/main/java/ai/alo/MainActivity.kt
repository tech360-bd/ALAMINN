package ai.alo

import android.app.Activity
import android.os.Bundle
import android.widget.*
import org.json.JSONObject
import java.net.CookieHandler
import java.net.CookieManager
import java.net.HttpURLConnection
import java.net.URI

// ALO AI Android — independent client for the ALO AI backend (same API as web/desktop).
// Build: JDK 17 + Android SDK 35, then ./gradlew assembleDebug (see README in alo-platform/).
class MainActivity : Activity() {
    private val base = resolveBaseUrl()
    private val cookies = CookieManager()
    @Volatile private var conversationId: String? = null

    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        CookieHandler.setDefault(cookies)

        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(32, 48, 32, 32) }
        val email = EditText(this).apply { hint = "Email" }
        val pass = EditText(this).apply {
            hint = "Password"
            inputType = android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD
        }
        val login = Button(this).apply { text = "Sign In" }
        val chat = EditText(this).apply { hint = "Ask ALO AI…" }
        val send = Button(this).apply { text = "Send" }
        val log = TextView(this)
        listOf(email, pass, login, chat, send, log).forEach { root.addView(it) }
        setContentView(root)

        login.setOnClickListener {
            Thread {
                val r = call(
                    "/api/auth/login",
                    JSONObject()
                        .put("email", email.text.toString())
                        .put("password", pass.text.toString())
                        .toString(),
                    allowCredentials = true,
                )
                val identity = r.optString("account").ifEmpty { r.optString("user") }
                runOnUiThread { log.text = identity.ifEmpty { r.optString("error", "Sign-in response received") } }
            }.start()
        }

        send.setOnClickListener {
            Thread {
                val payload = JSONObject().put("message", chat.text.toString())
                conversationId?.let { payload.put("conversationId", it) }
                val r = call("/api/alamin-ai/chat", payload.toString(), allowCredentials = false)
                val cid = r.optString("conversationId")
                if (cid.isNotEmpty()) conversationId = cid
                runOnUiThread { log.text = r.optString("reply").ifEmpty { r.optString("error", "No reply") } }
            }.start()
        }
    }

    /**
     * Resolve and validate the API base URL from BuildConfig.
     * Release builds require HTTPS. Debug builds may use HTTP only for
     * the explicit emulator loopback hosts in the debug network security config.
     */
    private fun resolveBaseUrl(): String {
        val configured = BuildConfig.ALO_API_BASE_URL.trim().trimEnd('/')
        val uri = try {
            URI(configured)
        } catch (_: Exception) {
            throw IllegalStateException("Invalid ALO_API_BASE_URL configuration")
        }
        val scheme = (uri.scheme ?: "").lowercase()
        val host = (uri.host ?: "").lowercase()
        val isHttps = scheme == "https"
        val isDebugLoopbackHttp = BuildConfig.ALLOW_CLEARTEXT_DEV_ENDPOINT &&
            scheme == "http" &&
            (host == "10.0.2.2" || host == "localhost" || host == "127.0.0.1")

        if (!isHttps && !isDebugLoopbackHttp) {
            throw IllegalStateException(
                "Refusing insecure API base URL. Release builds require HTTPS; debug cleartext is limited to emulator loopback."
            )
        }
        return configured
    }

    private fun call(path: String, json: String, allowCredentials: Boolean): JSONObject {
        if (!path.startsWith("/") || path.startsWith("//")) {
            return JSONObject().put("error", "Invalid API path.")
        }
        return try {
            val endpoint = URI(base + path)
            val scheme = (endpoint.scheme ?: "").lowercase()
            val host = (endpoint.host ?: "").lowercase()
            val isHttps = scheme == "https"
            val isDebugLoopbackHttp = BuildConfig.ALLOW_CLEARTEXT_DEV_ENDPOINT &&
                scheme == "http" &&
                (host == "10.0.2.2" || host == "localhost" || host == "127.0.0.1")

            if (!isHttps && !isDebugLoopbackHttp) {
                return JSONObject().put("error", "Blocked insecure endpoint (HTTPS required).")
            }
            if (allowCredentials && !isHttps) {
                return JSONObject().put("error", "Blocked credential transmission over insecure transport.")
            }

            val c = endpoint.toURL().openConnection() as HttpURLConnection
            c.instanceFollowRedirects = false
            c.connectTimeout = 15_000
            c.readTimeout = 30_000
            c.requestMethod = "POST"
            c.setRequestProperty("Content-Type", "application/json")
            c.setRequestProperty("Origin", base)
            c.doOutput = true
            c.outputStream.use { it.write(json.toByteArray(Charsets.UTF_8)) }
            if (c.responseCode in 300..399) {
                return JSONObject().put("error", "Unexpected redirect (${c.responseCode}); refusing to follow.")
            }
            val stream = if (c.responseCode < 400) c.inputStream else c.errorStream
            val text = stream?.use { input ->
                val maxBytes = 2 * 1024 * 1024
                val buf = ByteArray(maxBytes)
                var total = 0
                while (total < maxBytes) {
                    val n = input.read(buf, total, maxBytes - total)
                    if (n <= 0) break
                    total += n
                }
                String(buf, 0, total, Charsets.UTF_8)
            } ?: "{}"
            JSONObject(text.ifBlank { "{}" })
        } catch (e: Exception) {
            JSONObject().put("error", e.message ?: "network error")
        }
    }
}
