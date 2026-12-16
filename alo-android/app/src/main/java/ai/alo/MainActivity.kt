package ai.alo
import android.app.Activity
import android.os.Bundle
import android.widget.*
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.CookieManager
import java.net.CookieHandler

// ALO AI Android — independent client for the ALO AI backend (same API as web/desktop).
// Build: JDK 17 + Android SDK 35, then ./gradlew assembleDebug (see README in alo-platform/).
class MainActivity : Activity() {
    private val base = "http://10.0.2.2:3000" // DEBUG/emulator only (src/debug cleartext allowance). Release builds MUST use an https:// base URL — enforced by network_security_config.xml + check-cleartext.mjs.
    private val cookies = CookieManager()
    @Volatile private var conversationId: String? = null
    override fun onCreate(b: Bundle?) {
        super.onCreate(b); CookieHandler.setDefault(cookies)
        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(32, 48, 32, 32) }
        val email = EditText(this).apply { hint = "Email" }
        val pass = EditText(this).apply { hint = "Password"; inputType = android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD }
        val login = Button(this).apply { text = "Sign In" }
        val chat = EditText(this).apply { hint = "Ask ALO AI…" }
        val send = Button(this).apply { text = "Send" }
        val log = TextView(this)
        listOf(email, pass, login, chat, send, log).forEach { root.addView(it) }
        setContentView(root)
        login.setOnClickListener {
            Thread {
                val r = call("/api/auth/login", JSONObject().put("email", email.text.toString()).put("password", pass.text.toString()).toString())
                val identity = r.optString("account").ifEmpty { r.optString("user") }
                runOnUiThread { log.text = identity.ifEmpty { r.optString("error", "Sign-in response received") } }
            }.start()
        }
        send.setOnClickListener {
            Thread {
                val payload = JSONObject().put("message", chat.text.toString())
                conversationId?.let { payload.put("conversationId", it) }
                val r = call("/api/alamin-ai/chat", payload.toString())
                val cid = r.optString("conversationId")
                if (cid.isNotEmpty()) conversationId = cid
                runOnUiThread { log.text = r.optString("reply").ifEmpty { r.optString("error", "No reply") } }
            }.start()
        }
    }
    private fun call(path: String, json: String): JSONObject {
        return try {
            val c = URL(base + path).openConnection() as HttpURLConnection
            c.connectTimeout = 15_000
            c.readTimeout = 30_000
            c.requestMethod = "POST"
            c.setRequestProperty("Content-Type", "application/json")
            c.setRequestProperty("Origin", base)
            c.doOutput = true
            c.outputStream.use { it.write(json.toByteArray(Charsets.UTF_8)) }
            val stream = (if (c.responseCode < 400) c.inputStream else c.errorStream)
            val text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: "{}"
            JSONObject(text.ifBlank { "{}" })
        } catch (e: Exception) { JSONObject().put("error", e.message ?: "network error") }
    }
}
