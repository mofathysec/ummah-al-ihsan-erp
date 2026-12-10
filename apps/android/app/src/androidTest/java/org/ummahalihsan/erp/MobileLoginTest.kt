package org.ummahalihsan.erp

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.ummahalihsan.erp.data.ApiClient

@RunWith(AndroidJUnit4::class)
class MobileLoginTest {
    @Test
    fun bothLoginMethodsReadProtectedDemoCaseAndRevokeSession() = runBlocking {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        ApiClient.initialize(instrumentation.targetContext)
        val args = InstrumentationRegistry.getArguments()
        val password = requireNotNull(args.getString("demoPassword"))
        val caseAccount = ApiClient.demoAccounts().single { it.name == "ريم حمدي" }
        for (quick in listOf(false, true)) {
            try {
                val session = if (quick) ApiClient.demoLogin(caseAccount.id) else ApiClient.login("cases", password)
                assertEquals(caseAccount.id, session.user.id)
                assertEquals(caseAccount.id, ApiClient.getMe()?.user?.id)
                val record = ApiClient.getCases().single { it.code == "CASE-2026-000001" }
                assertEquals(record.code, ApiClient.getCase(record.id).code)
            } finally {
                ApiClient.logout()
            }
            assertNull(ApiClient.getMe())
        }
    }
}
