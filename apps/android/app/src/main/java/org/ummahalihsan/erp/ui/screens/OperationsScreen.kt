package org.ummahalihsan.erp.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Build
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import org.ummahalihsan.erp.data.ApiClient
import org.ummahalihsan.erp.data.ExpenseItem
import org.ummahalihsan.erp.ui.components.*
import org.ummahalihsan.erp.ui.theme.*

@Composable
fun OperationsScreen() {
    var expenses by remember { mutableStateOf<List<ExpenseItem>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    fun loadExpenses() {
        error = null
        loading = true
        scope.launch {
            runCatching {
                ApiClient.getExpenses()
            }.onSuccess {
                expenses = it
                loading = false
            }.onFailure {
                error = it.localizedMessage
                loading = false
            }
        }
    }

    LaunchedEffect(Unit) {
        loadExpenses()
    }

    Column(modifier = Modifier.fillMaxSize().padding(16.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column {
                Text("العمليات والمصروفات", fontWeight = FontWeight.Bold, fontSize = 20.sp, color = DeepTurquoise)
                Text("إدارة المصروفات التشغيلية", fontSize = 12.sp, color = TextSecondary)
            }
            Button(
                onClick = { loadExpenses() },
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
                title = "تعذّر تحميل المصروفات",
                description = error ?: "حدث خطأ أثناء الاتصال بالخادم.",
                icon = Icons.Default.Build,
                actionText = "إعادة المحاولة",
                onAction = { loadExpenses() }
            )
            expenses.isEmpty() -> IhsanEmptyState(
                title = "لا توجد مصروفات مسجلة",
                description = "لم يتم العثور على مصروفات تشغيلية مسجلة حالياً.",
                icon = Icons.Default.Build
            )
            else -> LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(expenses) { ex ->
                    IhsanCard {
                        Column(modifier = Modifier.padding(16.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(ex.number, fontWeight = FontWeight.Bold, color = PrimaryTurquoise, fontSize = 15.sp)
                                Text("${ex.amount} جنيه", fontWeight = FontWeight.Bold, color = DeepTurquoise, fontSize = 16.sp)
                            }
                            Spacer(modifier = Modifier.height(8.dp))
                            Text(ex.title, fontWeight = FontWeight.Bold, color = TextDark, fontSize = 15.sp)
                            Spacer(modifier = Modifier.height(6.dp))
                            IhsanStatusBadge(status = ex.status)
                        }
                    }
                }
            }
        }
    }
}
