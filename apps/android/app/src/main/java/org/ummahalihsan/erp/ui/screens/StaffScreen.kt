package org.ummahalihsan.erp.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Face
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import org.ummahalihsan.erp.data.ApiClient
import org.ummahalihsan.erp.data.StaffItem
import org.ummahalihsan.erp.ui.components.*
import org.ummahalihsan.erp.ui.theme.*

@Composable
fun StaffScreen() {
    var staffList by remember { mutableStateOf<List<StaffItem>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    fun loadStaff() {
        error = null
        loading = true
        scope.launch {
            runCatching {
                ApiClient.getStaff()
            }.onSuccess {
                staffList = it
                loading = false
            }.onFailure {
                error = it.localizedMessage
                loading = false
            }
        }
    }

    LaunchedEffect(Unit) {
        loadStaff()
    }

    Column(modifier = Modifier.fillMaxSize().padding(16.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column {
                Text("دليل الموظفين", fontWeight = FontWeight.Bold, fontSize = 20.sp, color = DeepTurquoise)
                Text("دليل أعضاء الفريق والفرق الإدارية", fontSize = 12.sp, color = TextSecondary)
            }
            Button(
                onClick = { loadStaff() },
                colors = ButtonDefaults.buttonColors(containerColor = PrimaryTurquoise),
                shape = androidx.compose.foundation.shape.RoundedCornerShape(8.dp),
                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp)
            ) {
                Text("تحديث", fontSize = 12.sp, fontWeight = FontWeight.Bold)
            }
        }

        Spacer(modifier = Modifier.height(14.dp))

        when {
            loading -> Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = PrimaryTurquoise)
            }
            error != null -> IhsanEmptyState(
                title = "تعذّر تحميل دليل الموظفين",
                description = error ?: "حدث خطأ أثناء الاتصال بالخادم.",
                icon = Icons.Default.Face,
                actionText = "إعادة المحاولة",
                onAction = { loadStaff() }
            )
            staffList.isEmpty() -> IhsanEmptyState(
                title = "لا يوجد موظفين مسجلين",
                description = "لم يتم العثور على أعضاء مسجلين في الدليل حالياً.",
                icon = Icons.Default.Face
            )
            else -> LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(staffList) { s ->
                    IhsanCard {
                        Column(modifier = Modifier.padding(16.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(s.name, fontWeight = FontWeight.Bold, color = DeepTurquoise, fontSize = 16.sp)
                                IhsanStatusBadge(status = if (s.active) "على رأس العمل" else "غير نشط")
                            }
                            Spacer(modifier = Modifier.height(8.dp))
                            if (!s.department.isNullOrBlank()) {
                                Text("القسم: ${s.department}", fontSize = 14.sp, color = TextDark)
                            }
                            if (!s.position.isNullOrBlank()) {
                                Spacer(modifier = Modifier.height(2.dp))
                                Text("المسمى الوظيفي: ${s.position}", fontSize = 13.sp, color = TextSecondary)
                            }
                        }
                    }
                }
            }
        }
    }
}
