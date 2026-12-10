package org.ummahalihsan.erp.data

import android.content.Context
import android.util.AtomicFile
import android.util.Log
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.*
import org.ummahalihsan.erp.BuildConfig
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

internal fun apiUrl(origin: String, route: String): String = origin.trimEnd('/') + "/api/v1/" + route.trimStart('/')

private class ApiFailure(val status: Int, message: String) : Exception(message)

object ApiClient {
    private val json = Json { ignoreUnknownKeys = true }
    private lateinit var store: AtomicFile
    private var token: String? = null
    private var csrf: String? = null

    fun initialize(context: Context) {
        if (::store.isInitialized) return
        store = AtomicFile(File(context.noBackupFilesDir, "mobile-session-v2"))
        val parts = runCatching { store.readFully().decodeToString().split('\n') }.getOrNull()
        if (parts?.size == 2 && parts[0] == BuildConfig.API_ORIGIN &&
            Regex("[A-Za-z0-9_-]{43}").matches(parts[1])) token = parts[1]
    }

    private fun clearSession() {
        token = null
        csrf = null
        store.delete()
    }

    private suspend fun request(operation: String, method: String, path: String, body: JsonObject? = null): String =
        withContext(Dispatchers.IO) {
            val url = URL(apiUrl(BuildConfig.API_ORIGIN, path))
            val connection = url.openConnection() as HttpURLConnection
            val diagnostic = "$operation $method ${url.host} ${url.path}"
            try {
                connection.requestMethod = method
                connection.instanceFollowRedirects = false
                connection.connectTimeout = 15000
                connection.readTimeout = 15000
                token?.let { connection.setRequestProperty("Authorization", "Bearer $it") }
                if (method != "GET") csrf?.let { connection.setRequestProperty("X-CSRF-Token", it) }
                if (body != null) {
                    connection.doOutput = true
                    connection.setRequestProperty("Content-Type", "application/json")
                    connection.outputStream.use { it.write(body.toString().encodeToByteArray()) }
                }
                val status = connection.responseCode
                if (BuildConfig.DEBUG) {
                    val redirect = if (status in 300..399) runCatching {
                        URL(url, connection.getHeaderField("Location") ?: "").let { " -> ${it.host} ${it.path}" }
                    }.getOrDefault("") else ""
                    Log.d("IhsanHttp", "$diagnostic $status$redirect")
                }
                if (status in 200..299) return@withContext connection.inputStream.bufferedReader().use { it.readText() }
                val code = connection.errorStream?.bufferedReader()?.use { reader ->
                    runCatching { json.parseToJsonElement(reader.readText()).jsonObject["error"]?.jsonObject?.get("code")?.jsonPrimitive?.content }.getOrNull()
                }
                if (code == "LOGIN_REQUIRED") clearSession()
                throw ApiFailure(status, when {
                    code == "INVALID_LOGIN" -> "اسم المستخدم أو كلمة المرور غير صحيحة."
                    status == 401 -> "انتهت الجلسة. سجّل الدخول من جديد."
                    code == "BAD_ORIGIN" || code == "CSRF" -> "رفض الخادم التحقق من الطلب."
                    status == 403 -> "لا توجد صلاحية لهذا الإجراء."
                    status == 404 -> "مسار الخدمة غير متاح على الخادم (404)."
                    status in 300..399 -> "عنوان الخادم يحاول إعادة التوجيه. راجع إعداد الاتصال."
                    status == 429 -> "محاولات دخول كثيرة. حاول مرة أخرى لاحقًا."
                    status >= 500 -> "الخادم غير متاح حاليًا (${status})."
                    else -> "تعذّر إكمال الطلب (${status})."
                })
            } catch (_: IOException) {
                if (BuildConfig.DEBUG) Log.d("IhsanHttp", "$diagnostic NETWORK")
                throw IllegalStateException("تعذّر الاتصال بالخادم. تحقّق من الإنترنت وحاول مرة أخرى.")
            } finally {
                connection.disconnect()
            }
        }

    private suspend fun <T> get(path: String, parse: (String) -> T): T =
        parse(request(path, "GET", path))

    suspend fun getMe(): Session? {
        if (token == null) return null
        return json.decodeFromString<Session>(request("current-user", "GET", "/mobile/auth/me")).also { csrf = it.csrf }
    }

    suspend fun demoAccounts(): List<DemoAccount> =
        json.decodeFromString<DemoAccounts>(request("demo-accounts", "GET", "/mobile/auth/demo/accounts")).accounts

    private suspend fun authenticate(path: String, data: JsonObject): Session {
        val signed = json.decodeFromString<Session>(request(path, "POST", "/mobile/auth/$path", data))
        val issued = requireNotNull(signed.token)
        withContext(Dispatchers.IO) {
            val file = store.startWrite()
            try {
                file.write((BuildConfig.API_ORIGIN + "\n" + issued).encodeToByteArray())
                store.finishWrite(file)
            } catch (error: Exception) {
                store.failWrite(file)
                throw error
            }
        }
        token = issued
        csrf = signed.csrf
        return try {
            checkNotNull(getMe()) { "انتهت الجلسة." }
        } catch (error: ApiFailure) {
            throw IllegalStateException("تعذّر استرجاع المستخدم بعد الدخول. " + error.message.orEmpty())
        } catch (error: IllegalStateException) {
            throw IllegalStateException("تعذّر استرجاع المستخدم بعد الدخول. " + error.message.orEmpty())
        }
    }

    suspend fun login(username: String, password: String): Session =
        authenticate("login", buildJsonObject { put("username", username); put("password", password) })

    suspend fun demoLogin(id: String): Session =
        authenticate("demo/login", buildJsonObject { put("id", id) })

    suspend fun logout() {
        try { request("logout", "POST", "/mobile/auth/logout") }
        catch (error: ApiFailure) { if (error.status != 401) throw error }
        clearSession()
    }

    suspend fun getCases(): List<CaseItem> = get("/cases") { json.decodeFromString<ListResponse<CaseItem>>(it).items }

    suspend fun getCase(id: String): CaseItem = get("/cases/" + java.util.UUID.fromString(id)) { json.decodeFromString<CaseItem>(it) }

    suspend fun getReceipts(): List<ReceiptItem> = runCatching {
        get("/receipts") { text ->
            val listResp = json.decodeFromString<ListResponse<ReceiptItem>>(text)
            listResp.items
        }
    }.getOrElse { emptyList() }

    suspend fun getTreasuries(): List<TreasuryItem> = runCatching {
        get("/treasuries") { text ->
            val listResp = json.decodeFromString<List<TreasuryItem>>(text)
            listResp
        }
    }.getOrElse { emptyList() }

    suspend fun getExpenses(): List<ExpenseItem> = runCatching {
        get("/expenses") { text ->
            val listResp = json.decodeFromString<ListResponse<ExpenseItem>>(text)
            listResp.items
        }
    }.getOrElse { emptyList() }

    suspend fun getProjects(): List<ProjectItem> = runCatching {
        get("/project-directory") { text ->
            val listResp = json.decodeFromString<ListResponse<ProjectItem>>(text)
            listResp.items
        }
    }.getOrElse { emptyList() }

    suspend fun getLeaves(): List<LeaveItem> = runCatching {
        get("/leave") { text ->
            val listResp = json.decodeFromString<ListResponse<LeaveItem>>(text)
            listResp.items
        }
    }.getOrElse { emptyList() }

    suspend fun getStaff(): List<StaffItem> = runCatching {
        get("/employees") { text ->
            val listResp = json.decodeFromString<ListResponse<StaffItem>>(text)
            listResp.items
        }
    }.getOrElse { emptyList() }
}
