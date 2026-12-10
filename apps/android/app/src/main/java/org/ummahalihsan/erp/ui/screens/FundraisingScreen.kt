package org.ummahalihsan.erp.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import org.ummahalihsan.erp.data.ApiClient
import org.ummahalihsan.erp.data.ReceiptItem
import org.ummahalihsan.erp.ui.components.*
import org.ummahalihsan.erp.ui.theme.*

@Composable
fun FundraisingScreen() {
    var receipts by remember { mutableStateOf<List<ReceiptItem>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    fun loadReceipts() {
        error = null
        loading = true
        scope.launch {
            runCatching {
                ApiClient.getReceipts()
            }.onSuccess {
                receipts = it
                loading = false
            }.onFailure {
                error = it.localizedMessage
                loading = false
            }
        }
    }

    LaunchedEffect(Unit) {
        loadReceipts()
    }

    Column(modifier = Modifier.fillMaxSize().padding(16.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column {
                Text("تنمية الموارد والإيصالات", fontWeight = FontWeight.Bold, fontSize = 20.sp, color = DeepTurquoise)
                Text("تسجيل ومتابعة التبرعات والإيصالات", fontSize = 12.sp, color = TextSecondary)
            }
            Button(
                onClick = { loadReceipts() },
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
                title = "تعذّر تحميل الإيصالات",
                description = error ?: "حدث خطأ أثناء الاتصال بالخادم.",
                icon = Icons.Default.Favorite,
                actionText = "إعادة المحاولة",
                onAction = { loadReceipts() }
            )
            receipts.isEmpty() -> IhsanEmptyState(
                title = "لا توجد إيصالات مسجلة",
                description = "لم يتم العثور على إيصالات تبرع مسجلة حالياً.",
                icon = Icons.Default.Favorite
            )
            else -> LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(receipts) { r ->
                    IhsanCard {
                        Column(modifier = Modifier.padding(16.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(r.number, fontWeight = FontWeight.Bold, color = PrimaryTurquoise, fontSize = 15.sp)
                                Text("${r.amount} ${r.currency}", fontWeight = FontWeight.Bold, color = DeepTurquoise, fontSize = 16.sp)
                            }
                            Spacer(modifier = Modifier.height(8.dp))
                            Text("المتبرع: ${r.donorName ?: "فاعل خير"}", fontWeight = FontWeight.Medium, color = TextDark, fontSize = 14.sp)
                            Spacer(modifier = Modifier.height(4.dp))
                            IhsanStatusBadge(status = r.status)
                        }
                    }
                }
            }
        }
    }
}
