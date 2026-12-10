package org.ummahalihsan.erp.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ShoppingCart
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import org.ummahalihsan.erp.data.ApiClient
import org.ummahalihsan.erp.data.TreasuryItem
import org.ummahalihsan.erp.ui.components.*
import org.ummahalihsan.erp.ui.theme.*

@Composable
fun FinanceScreen() {
    var treasuries by remember { mutableStateOf<List<TreasuryItem>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    fun loadTreasuries() {
        error = null
        loading = true
        scope.launch {
            runCatching {
                ApiClient.getTreasuries()
            }.onSuccess {
                treasuries = it
                loading = false
            }.onFailure {
                error = it.localizedMessage
                loading = false
            }
        }
    }

    LaunchedEffect(Unit) {
        loadTreasuries()
    }

    Column(modifier = Modifier.fillMaxSize().padding(16.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column {
                Text("المالية والخزائن", fontWeight = FontWeight.Bold, fontSize = 20.sp, color = DeepTurquoise)
                Text("إدارة الخزائن والحسابات المالية", fontSize = 12.sp, color = TextSecondary)
            }
            Button(
                onClick = { loadTreasuries() },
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
                title = "تعذّر تحميل البيانات المالية",
                description = error ?: "حدث خطأ أثناء الاتصال بالخادم.",
                icon = Icons.Default.ShoppingCart,
                actionText = "إعادة المحاولة",
                onAction = { loadTreasuries() }
            )
            treasuries.isEmpty() -> IhsanEmptyState(
                title = "لا توجد خزائن معرفة",
                description = "لم يتم العثور على خزائن مالية مسجلة حالياً.",
                icon = Icons.Default.ShoppingCart
            )
            else -> LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(treasuries) { t ->
                    IhsanCard {
                        Column(modifier = Modifier.padding(16.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(t.name, fontWeight = FontWeight.Bold, color = DeepTurquoise, fontSize = 16.sp)
                                IhsanStatusBadge(status = if (t.active) "نشط" else "متوقف")
                            }
                            Spacer(modifier = Modifier.height(8.dp))
                            Text("نوع الخزينة: ${t.kind}", fontSize = 13.sp, color = TextSecondary)
                        }
                    }
                }
            }
        }
    }
}
