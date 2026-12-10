package org.ummahalihsan.erp.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
data class User(
    val id: String,
    val name: String,
    val username: String,
    val role: String,
    val active: Boolean
)

@Serializable
data class Session(
    val user: User,
    val csrf: String,
    val demo: Boolean,
    val quickLogin: Boolean,
    val token: String? = null
)

@Serializable
data class DemoAccount(val id: String, val name: String, val label: String)

@Serializable
data class DemoAccounts(val accounts: List<DemoAccount>)

@Serializable
data class CaseItem(
    val id: String,
    val code: String,
    val title: String,
    val status: String,
    val createdAt: String? = null,
    val region: String? = null,
    val nextStep: String? = null
) {
    val number get() = code
    val fullName get() = title
    val category get() = region
}

@Serializable
data class NamedItem(val name: String)

@Serializable
data class ReceiptItem(
    val id: String,
    @SerialName("number") val recordNumber: Int,
    val donor: NamedItem? = null,
    val amount: String,
    val currency: String = "EGP",
    val status: String
) {
    val number get() = "R-$recordNumber"
    val donorName get() = donor?.name
}

@Serializable
data class TreasuryItem(val id: String, val name: String, val kind: String, val active: Boolean = true)

@Serializable
data class ExpenseItem(
    val id: String,
    @SerialName("number") val recordNumber: Int,
    @SerialName("purpose") val title: String,
    val amount: String,
    val status: String
) {
    val number get() = "EX-$recordNumber"
}

@Serializable
data class ProjectItem(
    val id: String,
    val name: String,
    @SerialName("code") val projectCode: String? = null,
    @SerialName("state") val status: String? = null
) {
    val code get() = projectCode.orEmpty()
}

@Serializable
data class LeaveItem(
    val id: String,
    val employee: NamedItem? = null,
    @SerialName("start") val startDate: String,
    @SerialName("end") val endDate: String,
    val status: String
) {
    val employeeName get() = employee?.name
    val type get() = "طلب إجازة"
}

@Serializable
data class StaffItem(
    val id: String,
    val name: String,
    @SerialName("department") val team: NamedItem? = null,
    @SerialName("title") val position: String? = null,
    val active: Boolean = true
) {
    val department get() = team?.name
}

@Serializable
data class ListResponse<T>(
    val items: List<T>,
    val page: Int = 1,
    val pageSize: Int = 20,
    val count: Int = 0
)
