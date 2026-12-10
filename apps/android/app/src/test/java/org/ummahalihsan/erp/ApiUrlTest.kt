package org.ummahalihsan.erp

import org.junit.Assert.assertEquals
import org.junit.Test
import org.ummahalihsan.erp.data.apiUrl

class ApiUrlTest {
    @Test
    fun versionPrefixIsAddedExactlyOnce() {
        assertEquals("https://api.example.org/api/v1/mobile/auth/demo/login",
            apiUrl("https://api.example.org/", "/mobile/auth/demo/login"))
        assertEquals("https://api.example.org/api/v1/cases",
            apiUrl("https://api.example.org", "cases"))
    }
}
