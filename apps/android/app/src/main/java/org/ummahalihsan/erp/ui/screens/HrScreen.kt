package org.ummahalihsan.erp.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AccountBox
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import org.ummahalihsan.erp.data.ApiClient
import org.ummahalihsan.erp.data.LeaveItem
import org.ummahalihsan.erp.ui.components.*
import org.ummahalihsan.erp.ui.theme.*

@Composable
fun HrScreen() {
    var leaves by remember { mutableStateOf<List<LeaveItem>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    fun loadLeaves() {
        error = null
        loading = true
        scope.launch {
            runCatching {
                ApiClient.getLeaves()
            }.onSuccess {
                leaves = it
                loading = false
            }.onFailure {
                error = it.localizedMessage
                loading = false
            }
        }
    }

    LaunchedEffect(Unit) {
        loadLeaves()
    }

    Column(modifier = Modifier.fillMaxSize().padding(16.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column {
                Text("الموارد البشرية والإجازات", fontWeight = FontWeight.Bold, fontSize = 20.sp, color = DeepTurquoise)
                Text("متابعة طلبات إجازات الموظفين", fontSize = 12.sp, color = TextSecondary)
            }
            Button(
                onClick = { loadLeaves() },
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
                title = "تعذّر تحميل طلبات الإجازات",
                description = error ?: "حدث خطأ أثناء الاتصال بالخادم.",
                icon = Icons.Default.AccountBox,
                actionText = "إعادة المحاولة",
                onAction = { loadLeaves() }
            )
            leaves.isEmpty() -> IhsanEmptyState(
                title = "لا توجد طلبات إجازات مسجلة",
                description = "لم يتم العثور على طلبات إجازات مسجلة حالياً.",
                icon = Icons.Default.AccountBox
            )
            else -> LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(leaves) { l ->
                    IhsanCard {
                        Column(modifier = Modifier.padding(16.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(l.type, fontWeight = FontWeight.Bold, color = DeepTurquoise, fontSize = 15.sp)
                                IhsanStatusBadge(status = l.status)
                            }
                            Spacer(modifier = Modifier.height(8.dp))
                            Text("الفترة: من ${l.startDate} إلى ${l.endDate}", fontSize = 14.sp, color = TextDark)
                            if (!l.employeeName.isNullOrBlank()) {
                                Spacer(modifier = Modifier.height(4.dp))
                                Text("الموظف: ${l.employeeName}", fontSize = 13.sp, color = TextSecondary)
                            }
                        }
                    }
                }
            }
        }
    }
}
